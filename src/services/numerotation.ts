import { Prisma, PrismaClient } from "@prisma/client";

/**
 * Numerotation legale sequentielle et sans trou, par societe et par type
 * de document (devis|facture) - obligation francaise de numerotation
 * continue par entite emettrice (voir plan du module natif
 * devis/facture/planning, section "Numerotation legale sequentielle par
 * societe").
 *
 * Toujours appele DANS LA MEME TRANSACTION que la creation du Devis/de la
 * Facture (passer le client de transaction `tx` reçu par
 * `prisma.$transaction(async (tx) => {...})`, pas le PrismaClient
 * top-niveau) : si la creation echoue, le compteur n'est pas incremente -
 * aucun trou cree par un echec applicatif.
 *
 * L'upsert sur la contrainte unique (societeId, type, annee) est serialise
 * par Postgres au niveau ligne/index : deux appels concurrents sur la
 * meme cle ne peuvent jamais produire le meme numero ni laisser de trou,
 * contrairement a un schema "lire le compteur, incrementer en memoire,
 * reecrire".
 */

type ClientOuTransaction = PrismaClient | Prisma.TransactionClient;

export class NumerotationError extends Error {}

export async function prochainNumero(
  tx: ClientOuTransaction,
  societeId: string,
  type: "devis" | "facture",
  annee: number
): Promise<string> {
  const societe = await tx.societe.findUnique({ where: { id: societeId } });
  if (!societe) throw new NumerotationError(`Societe introuvable (id ${societeId}).`);

  const compteur = await tx.compteurNumerotation.upsert({
    where: { societeId_type_annee: { societeId, type, annee } },
    create: { societeId, type, annee, dernierNumero: 1 },
    update: { dernierNumero: { increment: 1 } },
  });

  return `${societe.code}-${annee}-${String(compteur.dernierNumero).padStart(5, "0")}`;
}
