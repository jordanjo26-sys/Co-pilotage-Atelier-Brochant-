import { PrismaClient, Prisma } from "@prisma/client";
import { prochainNumero } from "./numerotation";
import { genererDocumentPdf } from "./devisFacturePdf";

/**
 * Devis natif (module natif devis/facture/planning, Phase 1 - voir le plan
 * du projet). Champs repris de ParametresDevis/LigneDevis de
 * src/services/synecDevis.ts:262-291, deja la saisie habituelle de
 * l'utilisateur dans Synec.
 *
 * Machine a etats volontairement stricte (voir TRANSITIONS_AUTORISEES) :
 * "transforme_en_facture" n'est JAMAIS atteignable via changerStatutDevis -
 * uniquement par transformerDevisEnFacture (Phase 2), qui cree la Facture
 * et bascule le statut dans la MEME transaction. Un devis "accepte" ne
 * peut donc jamais se retrouver marque "transforme_en_facture" sans
 * qu'une facture correspondante existe reellement.
 */

export class DevisValidationError extends Error {}
export class DevisTransitionError extends Error {}

export const TVA_VALIDES = ["20", "10", "5.5", "2.1", "8.5", "non_applicable", "non_defini"] as const;
export type TvaDevis = (typeof TVA_VALIDES)[number];

export interface LigneDevisEntree {
  nom: string;
  description?: string | null;
  quantite?: number;
  prixUnitaireHT: number;
  tva?: TvaDevis;
}

export interface DevisEntree {
  societeId: string;
  clientId?: string | null;
  clientNom: string;
  validiteJours?: number | null;
  acompteDemandeEuros?: number | null;
  heureArrivee?: string | null;
  signataire?: string | null;
  noteInternePrimaire?: string | null;
  noteInterneSecondaire?: string | null;
  adresseChantier?: string | null;
  lignes: LigneDevisEntree[];
}

const TRANSITIONS_AUTORISEES: Record<string, string[]> = {
  brouillon: ["envoye"],
  envoye: ["accepte", "refuse", "expire"],
  accepte: [],
  refuse: [],
  expire: [],
  transforme_en_facture: [],
};

function validerLignes(lignes: LigneDevisEntree[]): void {
  if (lignes.length === 0) throw new DevisValidationError("Un devis doit avoir au moins une ligne.");
  for (const ligne of lignes) {
    if (!ligne.nom?.trim()) throw new DevisValidationError("Chaque ligne doit avoir un nom.");
    if (!Number.isFinite(ligne.prixUnitaireHT)) throw new DevisValidationError(`Prix HT invalide pour la ligne "${ligne.nom}".`);
    if (ligne.tva && !TVA_VALIDES.includes(ligne.tva)) throw new DevisValidationError(`TVA invalide pour la ligne "${ligne.nom}".`);
  }
}

function tauxTva(tva: TvaDevis | undefined): number {
  if (!tva || tva === "non_applicable" || tva === "non_defini") return 0;
  return parseFloat(tva) / 100;
}

function calculerLignes(lignes: LigneDevisEntree[]): {
  lignesPreparees: { ordre: number; nom: string; description: string | null; quantite: number; prixUnitaireHT: number; tva: string; totalHT: number }[];
  montantHT: number;
  montantTVA: number;
  montantTTC: number;
} {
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

export async function creerDevis(prisma: PrismaClient, entree: DevisEntree) {
  if (!entree.clientNom?.trim()) throw new DevisValidationError("Le nom du client est obligatoire.");
  validerLignes(entree.lignes);

  const { lignesPreparees, montantHT, montantTVA, montantTTC } = calculerLignes(entree.lignes);
  const validiteJours = entree.validiteJours ?? 30;
  const dateEmission = new Date();
  const dateValiditeLimite = new Date(dateEmission);
  dateValiditeLimite.setDate(dateValiditeLimite.getDate() + validiteJours);

  return prisma.$transaction(async (tx) => {
    const numero = await prochainNumero(tx, entree.societeId, "devis", dateEmission.getFullYear());
    return tx.devis.create({
      data: {
        numero,
        societeId: entree.societeId,
        clientId: entree.clientId ?? null,
        clientNom: entree.clientNom,
        dateEmission,
        validiteJours,
        dateValiditeLimite,
        acompteDemandeEuros: entree.acompteDemandeEuros ?? null,
        heureArrivee: entree.heureArrivee ?? null,
        signataire: entree.signataire ?? null,
        noteInternePrimaire: entree.noteInternePrimaire ?? null,
        noteInterneSecondaire: entree.noteInterneSecondaire ?? null,
        adresseChantier: entree.adresseChantier ?? null,
        montantHT,
        montantTVA,
        montantTTC,
        lignes: { create: lignesPreparees },
      },
      include: { lignes: { orderBy: { ordre: "asc" } }, societe: true, client: true },
    });
  });
}

export interface DevisModification {
  clientId?: string | null;
  clientNom?: string;
  validiteJours?: number | null;
  acompteDemandeEuros?: number | null;
  heureArrivee?: string | null;
  signataire?: string | null;
  noteInternePrimaire?: string | null;
  noteInterneSecondaire?: string | null;
  adresseChantier?: string | null;
  lignes?: LigneDevisEntree[];
}

export async function modifierDevis(prisma: PrismaClient, id: string, modification: DevisModification) {
  const devis = await prisma.devis.findUnique({ where: { id } });
  if (!devis) throw new DevisValidationError("Devis introuvable.");
  if (devis.statut !== "brouillon") {
    throw new DevisTransitionError(`Impossible de modifier un devis au statut "${devis.statut}" (seul "brouillon" est modifiable).`);
  }

  const data: Prisma.DevisUpdateInput = {};
  if (modification.clientId !== undefined) data.client = modification.clientId ? { connect: { id: modification.clientId } } : { disconnect: true };
  if (modification.clientNom !== undefined) {
    if (!modification.clientNom.trim()) throw new DevisValidationError("Le nom du client est obligatoire.");
    data.clientNom = modification.clientNom;
  }
  if (modification.acompteDemandeEuros !== undefined) data.acompteDemandeEuros = modification.acompteDemandeEuros;
  if (modification.heureArrivee !== undefined) data.heureArrivee = modification.heureArrivee;
  if (modification.signataire !== undefined) data.signataire = modification.signataire;
  if (modification.noteInternePrimaire !== undefined) data.noteInternePrimaire = modification.noteInternePrimaire;
  if (modification.noteInterneSecondaire !== undefined) data.noteInterneSecondaire = modification.noteInterneSecondaire;
  if (modification.adresseChantier !== undefined) data.adresseChantier = modification.adresseChantier;

  if (modification.validiteJours !== undefined) {
    const validiteJours = modification.validiteJours ?? 30;
    data.validiteJours = validiteJours;
    const dateValiditeLimite = new Date(devis.dateEmission);
    dateValiditeLimite.setDate(dateValiditeLimite.getDate() + validiteJours);
    data.dateValiditeLimite = dateValiditeLimite;
  }

  return prisma.$transaction(async (tx) => {
    if (modification.lignes) {
      validerLignes(modification.lignes);
      const { lignesPreparees, montantHT, montantTVA, montantTTC } = calculerLignes(modification.lignes);
      await tx.ligneDevis.deleteMany({ where: { devisId: id } });
      data.montantHT = montantHT;
      data.montantTVA = montantTVA;
      data.montantTTC = montantTTC;
      data.lignes = { create: lignesPreparees };
    }
    return tx.devis.update({
      where: { id },
      data,
      include: { lignes: { orderBy: { ordre: "asc" } }, societe: true, client: true },
    });
  });
}

export async function changerStatutDevis(prisma: PrismaClient, id: string, statut: string, motifRefus?: string) {
  const devis = await prisma.devis.findUnique({ where: { id } });
  if (!devis) throw new DevisValidationError("Devis introuvable.");

  const autorises = TRANSITIONS_AUTORISEES[devis.statut] ?? [];
  if (!autorises.includes(statut)) {
    throw new DevisTransitionError(`Transition "${devis.statut}" -> "${statut}" non autorisee.`);
  }

  const data: Prisma.DevisUpdateInput = { statut };
  if (statut === "accepte") data.dateAcceptation = new Date();
  if (statut === "refuse") {
    data.dateRefus = new Date();
    data.motifRefus = motifRefus ?? null;
  }

  return prisma.devis.update({ where: { id }, data, include: { lignes: { orderBy: { ordre: "asc" } }, societe: true, client: true } });
}

export interface FiltresDevis {
  societeId?: string;
  statut?: string;
  recherche?: string;
  page?: number;
  parPage?: number;
}

export async function listerDevis(prisma: PrismaClient, filtres: FiltresDevis = {}) {
  const page = filtres.page ?? 1;
  const parPage = filtres.parPage ?? 50;
  const where: Prisma.DevisWhereInput = {
    ...(filtres.societeId ? { societeId: filtres.societeId } : {}),
    ...(filtres.statut ? { statut: filtres.statut } : {}),
    ...(filtres.recherche
      ? { OR: [{ clientNom: { contains: filtres.recherche, mode: "insensitive" } }, { numero: { contains: filtres.recherche, mode: "insensitive" } }] }
      : {}),
  };

  const [total, devis] = await Promise.all([
    prisma.devis.count({ where }),
    prisma.devis.findMany({
      where,
      orderBy: { dateEmission: "desc" },
      skip: (page - 1) * parPage,
      take: parPage,
      include: { societe: true },
    }),
  ]);

  return { total, page, parPage, devis };
}

export async function obtenirDevis(prisma: PrismaClient, id: string) {
  return prisma.devis.findUnique({
    where: { id },
    include: { lignes: { orderBy: { ordre: "asc" } }, societe: true, client: true },
  });
}

export async function genererPdfDevis(prisma: PrismaClient, id: string): Promise<Buffer> {
  const devis = await obtenirDevis(prisma, id);
  if (!devis) throw new DevisValidationError("Devis introuvable.");

  const informationsComplementaires: string[] = [];
  if (devis.acompteDemandeEuros) informationsComplementaires.push(`Acompte demande : ${devis.acompteDemandeEuros.toFixed(2).replace(".", ",")} €`);
  if (devis.heureArrivee) informationsComplementaires.push(`Heure d'arrivee prevue : ${devis.heureArrivee}`);
  if (devis.signataire) informationsComplementaires.push(`Signataire : ${devis.signataire}`);

  return genererDocumentPdf({
    typeDocument: "Devis",
    numero: devis.numero,
    dateEmission: devis.dateEmission,
    dateSecondaire: devis.dateValiditeLimite ? { label: "Valide jusqu'au", date: devis.dateValiditeLimite } : null,
    societe: devis.societe,
    client: { nom: devis.clientNom, adresse: devis.adresseChantier ?? devis.client?.adresse, codePostal: devis.client?.codePostal, ville: devis.client?.ville },
    lignes: devis.lignes,
    montantHT: devis.montantHT,
    montantTVA: devis.montantTVA,
    montantTTC: devis.montantTTC,
    informationsComplementaires,
  });
}

export async function supprimerDevis(prisma: PrismaClient, id: string) {
  const devis = await prisma.devis.findUnique({ where: { id } });
  if (!devis) throw new DevisValidationError("Devis introuvable.");
  if (devis.statut !== "brouillon") {
    throw new DevisTransitionError(`Impossible de supprimer un devis au statut "${devis.statut}" (seul "brouillon" peut etre supprime).`);
  }
  await prisma.devis.delete({ where: { id } });
}
