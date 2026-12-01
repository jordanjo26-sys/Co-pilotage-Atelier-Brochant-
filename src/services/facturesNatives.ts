import { PrismaClient, Prisma } from "@prisma/client";
import { prochainNumero } from "./numerotation";
import { genererDocumentPdf } from "./devisFacturePdf";
import { LigneDevisEntree, TVA_VALIDES, TvaDevis } from "./devis";

/**
 * Facture native (module natif devis/facture/planning, Phase 2). Reutilise
 * le meme modele `Facture` que les factures importees de Synec - seul
 * `origine` les distingue (voir prisma/schema.prisma) - pour que
 * src/services/relances.ts et la creation d'Encaissement fonctionnent SANS
 * AUCUNE modification sur une facture native, des lors que `dateEcheance`
 * est correctement posee (contrairement aux factures Synec, ou elle est
 * toujours nulle en pratique).
 */

export class FactureNativeValidationError extends Error {}
export class FactureNativeTransitionError extends Error {}

const JOURS_ECHEANCE_DEFAUT = 30;

function validerLignes(lignes: LigneDevisEntree[]): void {
  if (lignes.length === 0) throw new FactureNativeValidationError("Une facture doit avoir au moins une ligne.");
  for (const ligne of lignes) {
    if (!ligne.nom?.trim()) throw new FactureNativeValidationError("Chaque ligne doit avoir un nom.");
    if (!Number.isFinite(ligne.prixUnitaireHT)) throw new FactureNativeValidationError(`Prix HT invalide pour la ligne "${ligne.nom}".`);
    if (ligne.tva && !TVA_VALIDES.includes(ligne.tva)) throw new FactureNativeValidationError(`TVA invalide pour la ligne "${ligne.nom}".`);
  }
}

function tauxTva(tva: TvaDevis | undefined): number {
  if (!tva || tva === "non_applicable" || tva === "non_defini") return 0;
  return parseFloat(tva) / 100;
}

function calculerLignes(lignes: LigneDevisEntree[]) {
  let montantHT = 0;
  let montantTVA = 0;
  const lignesPreparees = lignes.map((ligne, index) => {
    const quantite = ligne.quantite ?? 1;
    const totalHT = quantite * ligne.prixUnitaireHT;
    montantHT += totalHT;
    montantTVA += totalHT * tauxTva(ligne.tva);
    return {
      ordre: index,
      nom: ligne.nom,
      description: ligne.description ?? null,
      quantite,
      prixUnitaireHT: ligne.prixUnitaireHT,
      tva: ligne.tva ?? "non_defini",
      totalHT,
    };
  });
  return { lignesPreparees, montantHT, montantTVA, montantTTC: montantHT + montantTVA };
}

export interface FactureNativeEntree {
  societeId: string;
  clientId?: string | null;
  clientNom: string;
  joursEcheance?: number;
  lignes: LigneDevisEntree[];
}

export async function creerFactureNative(prisma: PrismaClient, entree: FactureNativeEntree) {
  if (!entree.clientNom?.trim()) throw new FactureNativeValidationError("Le nom du client est obligatoire.");
  validerLignes(entree.lignes);

  const { lignesPreparees, montantHT, montantTVA, montantTTC } = calculerLignes(entree.lignes);
  const dateEmission = new Date();
  const dateEcheance = new Date(dateEmission);
  dateEcheance.setDate(dateEcheance.getDate() + (entree.joursEcheance ?? JOURS_ECHEANCE_DEFAUT));

  return prisma.$transaction(async (tx) => {
    const numero = await prochainNumero(tx, entree.societeId, "facture", dateEmission.getFullYear());
    return tx.facture.create({
      data: {
        reference: numero,
        societeId: entree.societeId,
        origine: "native",
        clientId: entree.clientId ?? null,
        clientNom: entree.clientNom,
        dateEmission,
        dateEcheance,
        montantHT,
        montantTTC,
        statut: "impayee",
        lignes: { create: lignesPreparees },
      },
      include: { lignes: { orderBy: { ordre: "asc" } }, societe: true, client: true, encaissements: true },
    });
  });
}

/**
 * Transforme un devis "accepte" en facture native : copie les lignes 1:1
 * (jamais de reference partagee - une facture doit rester correcte meme si
 * le devis est modifie apres coup, ce qui n'arrivera de toute facon jamais
 * puisque modifierDevis refuse toute modification hors statut "brouillon").
 * Attribue le numero natif, pose dateEcheance (condition necessaire pour
 * que relances.ts fonctionne des le premier jour), et bascule le devis en
 * "transforme_en_facture" dans la MEME transaction - jamais atteignable
 * autrement (voir TRANSITIONS_AUTORISEES dans devis.ts).
 */
export async function transformerDevisEnFacture(prisma: PrismaClient, devisId: string, joursEcheance?: number) {
  const devis = await prisma.devis.findUnique({ where: { id: devisId }, include: { lignes: { orderBy: { ordre: "asc" } } } });
  if (!devis) throw new FactureNativeValidationError("Devis introuvable.");
  if (devis.statut !== "accepte") {
    throw new FactureNativeTransitionError(`Seul un devis "accepte" peut etre transforme en facture (statut actuel : "${devis.statut}").`);
  }

  const dateEmission = new Date();
  const dateEcheance = new Date(dateEmission);
  dateEcheance.setDate(dateEcheance.getDate() + (joursEcheance ?? JOURS_ECHEANCE_DEFAUT));

  return prisma.$transaction(async (tx) => {
    const numero = await prochainNumero(tx, devis.societeId, "facture", dateEmission.getFullYear());
    const facture = await tx.facture.create({
      data: {
        reference: numero,
        societeId: devis.societeId,
        origine: "native",
        devisId: devis.id,
        clientId: devis.clientId,
        clientNom: devis.clientNom,
        dateEmission,
        dateEcheance,
        montantHT: devis.montantHT,
        montantTTC: devis.montantTTC,
        statut: "impayee",
        lignes: {
          create: devis.lignes.map((l) => ({
            ordre: l.ordre,
            nom: l.nom,
            description: l.description,
            quantite: l.quantite,
            prixUnitaireHT: l.prixUnitaireHT,
            tva: l.tva,
            totalHT: l.totalHT,
          })),
        },
      },
      include: { lignes: { orderBy: { ordre: "asc" } }, societe: true, client: true, encaissements: true },
    });
    await tx.devis.update({ where: { id: devis.id }, data: { statut: "transforme_en_facture" } });
    return facture;
  });
}

export interface FactureNativeModification {
  clientId?: string | null;
  clientNom?: string;
  dateEcheance?: string;
  lignes?: LigneDevisEntree[];
}

/** Refuse toute modification une fois le premier encaissement enregistre (les lignes ne doivent plus bouger sous un montant deja regle en partie). */
export async function modifierFactureNative(prisma: PrismaClient, id: string, modification: FactureNativeModification) {
  const facture = await prisma.facture.findUnique({ where: { id }, include: { encaissements: true } });
  if (!facture) throw new FactureNativeValidationError("Facture introuvable.");
  if (facture.origine !== "native") throw new FactureNativeTransitionError("Seule une facture native peut etre modifiee ici.");
  if (facture.encaissements.length > 0) {
    throw new FactureNativeTransitionError("Impossible de modifier une facture ayant deja un encaissement enregistre.");
  }

  const data: Prisma.FactureUpdateInput = {};
  if (modification.clientId !== undefined) data.client = modification.clientId ? { connect: { id: modification.clientId } } : { disconnect: true };
  if (modification.clientNom !== undefined) {
    if (!modification.clientNom.trim()) throw new FactureNativeValidationError("Le nom du client est obligatoire.");
    data.clientNom = modification.clientNom;
  }
  if (modification.dateEcheance !== undefined) data.dateEcheance = new Date(modification.dateEcheance);

  return prisma.$transaction(async (tx) => {
    if (modification.lignes) {
      validerLignes(modification.lignes);
      // La Facture n'a pas de colonne montantTVA dediee (montantHT/montantTTC
      // suffisent, comme pour les factures Synec).
      const { lignesPreparees, montantHT, montantTTC } = calculerLignes(modification.lignes);
      await tx.ligneFacture.deleteMany({ where: { factureId: id } });
      data.montantHT = montantHT;
      data.montantTTC = montantTTC;
      data.lignes = { create: lignesPreparees };
    }
    return tx.facture.update({
      where: { id },
      data,
      include: { lignes: { orderBy: { ordre: "asc" } }, societe: true, client: true, encaissements: true },
    });
  });
}

export interface EncaissementEntree {
  date?: string;
  montant: number;
  mode: string;
  note?: string;
}

/**
 * Enregistre un reglement sur une facture native et recalcule statut/
 * montantRegle - jamais pour une facture Synec, dont les encaissements sont
 * reconstruits automatiquement a chaque reimport CSV (voir
 * src/importers/synecFactures.ts) : un encaissement saisi ici serait perdu
 * ou dupliqué au prochain import.
 */
export async function enregistrerEncaissementFacture(prisma: PrismaClient, factureId: string, entree: EncaissementEntree) {
  const facture = await prisma.facture.findUnique({ where: { id: factureId }, include: { encaissements: true } });
  if (!facture) throw new FactureNativeValidationError("Facture introuvable.");
  if (facture.origine !== "native") {
    throw new FactureNativeTransitionError("Les encaissements d'une facture Synec sont reconstruits automatiquement depuis l'export CSV, pas saisis ici.");
  }
  if (!Number.isFinite(entree.montant) || entree.montant <= 0) throw new FactureNativeValidationError("Montant d'encaissement invalide.");

  return prisma.$transaction(async (tx) => {
    await tx.encaissement.create({
      data: {
        factureId,
        date: entree.date ? new Date(entree.date) : new Date(),
        montant: entree.montant,
        mode: entree.mode,
        note: entree.note ?? null,
      },
    });
    const montantRegle = facture.encaissements.reduce((s, e) => s + e.montant, 0) + entree.montant;
    const statut = montantRegle >= facture.montantTTC ? "payee" : "partiellement_payee";
    return tx.facture.update({
      where: { id: factureId },
      data: { montantRegle, statut },
      include: { lignes: { orderBy: { ordre: "asc" } }, societe: true, client: true, encaissements: true },
    });
  });
}

export async function genererPdfFactureNative(prisma: PrismaClient, id: string): Promise<Buffer> {
  const facture = await prisma.facture.findUnique({
    where: { id },
    include: { lignes: { orderBy: { ordre: "asc" } }, societe: true, client: true },
  });
  if (!facture) throw new FactureNativeValidationError("Facture introuvable.");
  if (facture.origine !== "native" || !facture.societe) throw new FactureNativeTransitionError("PDF natif disponible uniquement pour une facture native.");

  return genererDocumentPdf({
    typeDocument: "Facture",
    numero: facture.reference,
    dateEmission: facture.dateEmission ?? facture.createdAt,
    dateSecondaire: facture.dateEcheance ? { label: "Echeance le", date: facture.dateEcheance } : null,
    societe: facture.societe,
    client: { nom: facture.clientNom, adresse: facture.client?.adresse, codePostal: facture.client?.codePostal, ville: facture.client?.ville },
    lignes: facture.lignes,
    montantHT: facture.montantHT ?? 0,
    montantTVA: facture.montantTTC - (facture.montantHT ?? 0),
    montantTTC: facture.montantTTC,
  });
}

