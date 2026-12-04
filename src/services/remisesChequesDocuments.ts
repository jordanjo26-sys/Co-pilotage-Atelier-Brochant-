import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { sha256Hex } from "./hash";

/**
 * Archivage de la photo/PDF de remise de cheques (bordereau de banque et/ou
 * les cheques eux-memes) - demande explicite de l'utilisateur (decembre
 * 2026) : conserver cette piece justificative pour le comptable, au meme
 * titre que les factures fournisseur scannees (voir documentsScannes.ts).
 * Un client regle une facture, ce n'est pas un DocumentFournisseur
 * (fournisseurs) : modele dedie (RemiseChequesDocument), meme convention de
 * stockage sur disque (hors du depot git, voir .gitignore : uploads/).
 */

const DOSSIER_REMISES_CHEQUES = path.join(process.cwd(), "uploads", "remises-cheques");

const EXTENSIONS_PAR_MIME: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export interface EnregistrerDocumentRemiseChequesParams {
  buffer: Buffer;
  mimeType: string;
  nomFichier: string;
  dateRemise: Date;
  montantTotal?: number;
  nombreCheques?: number;
  mouvementBancaireId?: string;
}

/**
 * Idempotent par contenu (meme principe que DocumentFournisseur.hashFichier,
 * voir documentsScannes.ts) : renvoyer le meme bordereau une seconde fois
 * dans la conversation (ex. apres une correction de date, voir
 * identifierClientsRemiseCheques) ne cree jamais de doublon - renvoie
 * simplement l'enregistrement existant.
 */
export async function enregistrerDocumentRemiseCheques(
  prisma: PrismaClient,
  params: EnregistrerDocumentRemiseChequesParams
): Promise<{ document: Awaited<ReturnType<PrismaClient["remiseChequesDocument"]["create"]>>; nouveau: boolean }> {
  const hashFichier = sha256Hex(params.buffer);
  const existant = await prisma.remiseChequesDocument.findUnique({ where: { hashFichier } });
  if (existant) {
    // Un nouveau rapprochement peut avoir eu lieu entre-temps (le document
    // a d'abord ete envoye avant l'import du releve) : met a jour le lien
    // si on en a desormais un et qu'il n'y en avait pas encore.
    if (params.mouvementBancaireId && !existant.mouvementBancaireId) {
      const maj = await prisma.remiseChequesDocument.update({
        where: { id: existant.id },
        data: { mouvementBancaireId: params.mouvementBancaireId },
      });
      return { document: maj, nouveau: false };
    }
    return { document: existant, nouveau: false };
  }

  await fs.mkdir(DOSSIER_REMISES_CHEQUES, { recursive: true });
  const extension = EXTENSIONS_PAR_MIME[params.mimeType] || "bin";
  const cheminFichier = path.join(DOSSIER_REMISES_CHEQUES, `${crypto.randomUUID()}.${extension}`);
  await fs.writeFile(cheminFichier, params.buffer);

  const document = await prisma.remiseChequesDocument.create({
    data: {
      dateRemise: params.dateRemise,
      montantTotal: params.montantTotal,
      nombreCheques: params.nombreCheques,
      fichierNom: params.nomFichier,
      cheminFichier,
      mimeType: params.mimeType,
      hashFichier,
      mouvementBancaireId: params.mouvementBancaireId,
    },
  });
  return { document, nouveau: true };
}

export async function listerDocumentsRemiseCheques(prisma: PrismaClient) {
  return prisma.remiseChequesDocument.findMany({ orderBy: { dateRemise: "desc" } });
}
