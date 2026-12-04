import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs/promises";
import { execSync } from "node:child_process";
import dotenv from "dotenv";

// Archivage de la photo/PDF de remise de cheques (demande explicite de
// l'utilisateur, decembre 2026) : piece justificative pour le comptable,
// conservee meme quand l'identification des clients echoue ou est
// incomplete - archivage et identification sont deux choses distinctes
// (voir identifier_clients_remise_cheques dans morgane.ts).

const PDF_FACTICE_1 = Buffer.from("un faux bordereau de remise de cheques - version 1");
const PDF_FACTICE_2 = Buffer.from("un faux bordereau de remise de cheques - version 2 (different contenu)");

test("enregistrerDocumentRemiseCheques", async (t) => {
  dotenv.config({ path: path.join(__dirname, "..", ".env") });
  const testDatabaseUrl =
    process.env.TEST_DATABASE_URL ||
    (process.env.DATABASE_URL ? process.env.DATABASE_URL.replace(/(\?|$)/, "_test$1") : undefined);
  if (!testDatabaseUrl) {
    throw new Error("TEST_DATABASE_URL (ou DATABASE_URL) manquante : voir .env.example.");
  }
  process.env.DATABASE_URL = testDatabaseUrl;
  execSync("npx prisma db push --force-reset --skip-generate", {
    cwd: path.join(__dirname, ".."),
    env: process.env,
    stdio: "pipe",
  });

  const { PrismaClient } = await import("@prisma/client");
  const { enregistrerDocumentRemiseCheques, listerDocumentsRemiseCheques } = await import("../src/services/remisesChequesDocuments");
  const prisma = new PrismaClient();
  const fichiersEcrits: string[] = [];

  await t.test("premier envoi : fichier ecrit sur disque, document cree", async () => {
    const { document, nouveau } = await enregistrerDocumentRemiseCheques(prisma, {
      buffer: PDF_FACTICE_1,
      mimeType: "application/pdf",
      nomFichier: "bordereau-remise-1.pdf",
      dateRemise: new Date("2026-12-04"),
      montantTotal: 4389.3,
      nombreCheques: 6,
    });
    fichiersEcrits.push(document.cheminFichier);

    assert.equal(nouveau, true);
    assert.equal(document.montantTotal, 4389.3);
    assert.equal(document.nombreCheques, 6);
    assert.equal(document.mouvementBancaireId, null);
    const contenu = await fs.readFile(document.cheminFichier);
    assert.ok(contenu.equals(PDF_FACTICE_1), "le fichier écrit sur disque doit correspondre exactement à la pièce jointe");
  });

  await t.test("meme fichier renvoye une seconde fois -> pas de doublon, meme document renvoye", async () => {
    const avant = await listerDocumentsRemiseCheques(prisma);
    const { document, nouveau } = await enregistrerDocumentRemiseCheques(prisma, {
      buffer: PDF_FACTICE_1,
      mimeType: "application/pdf",
      nomFichier: "bordereau-remise-1-renvoye.pdf",
      dateRemise: new Date("2026-12-04"),
      montantTotal: 4389.3,
      nombreCheques: 6,
    });
    const apres = await listerDocumentsRemiseCheques(prisma);

    assert.equal(nouveau, false);
    assert.equal(apres.length, avant.length, "aucun nouveau document créé pour un contenu identique");
    assert.equal(document.fichierNom, "bordereau-remise-1.pdf", "garde le nom du premier envoi, pas du second");
  });

  await t.test("meme fichier, mouvementBancaireId desormais connu -> met a jour le document existant sans le dupliquer", async () => {
    const { document, nouveau } = await enregistrerDocumentRemiseCheques(prisma, {
      buffer: PDF_FACTICE_1,
      mimeType: "application/pdf",
      nomFichier: "bordereau-remise-1.pdf",
      dateRemise: new Date("2026-12-04"),
      mouvementBancaireId: "mouvement-test-123",
    });
    assert.equal(nouveau, false);
    assert.equal(document.mouvementBancaireId, "mouvement-test-123");
  });

  await t.test("fichier different -> nouveau document distinct", async () => {
    const { document, nouveau } = await enregistrerDocumentRemiseCheques(prisma, {
      buffer: PDF_FACTICE_2,
      mimeType: "application/pdf",
      nomFichier: "bordereau-remise-2.pdf",
      dateRemise: new Date("2026-12-05"),
      montantTotal: 1000,
      nombreCheques: 2,
    });
    fichiersEcrits.push(document.cheminFichier);
    assert.equal(nouveau, true);

    const liste = await listerDocumentsRemiseCheques(prisma);
    assert.equal(liste.length, 2);
  });

  await prisma.$disconnect();
  await Promise.all(fichiersEcrits.map((f) => fs.unlink(f).catch(() => {})));
});
