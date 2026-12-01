import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs/promises";
import crypto from "node:crypto";
import { execSync } from "node:child_process";
import dotenv from "dotenv";

// Numerisation d'un document papier depuis l'appareil photo (demande
// explicite de l'utilisateur : "je dois les scanner, mais ça sort mal").
// Couvre le chemin serveur (mise en PDF, creation du DocumentFournisseur,
// reutilisation/creation du fournisseur) - le traitement de l'image
// (recadrage, contraste) reste cote frontend et n'est pas couvert ici.

// 1x1 PNG valide (pixel transparent), suffisant pour pdfkit (doc.image) :
// aucune bibliotheque d'image necessaire pour fabriquer un fichier de test.
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64"
);

test("enregistrerDocumentScanne", async (t) => {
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
  const { enregistrerDocumentScanne, DocumentScanneError } = await import("../src/services/documentsScannes");
  const prisma = new PrismaClient();

  await t.test("type invalide -> rejette sans rien enregistrer", async () => {
    await assert.rejects(
      enregistrerDocumentScanne(prisma, { image: PNG_1X1, mimeType: "image/png", type: "ambigu", fournisseurNom: "Cedeo" }),
      DocumentScanneError
    );
    await assert.rejects(
      enregistrerDocumentScanne(prisma, { image: PNG_1X1, mimeType: "image/png", type: "n_importe_quoi", fournisseurNom: "Cedeo" }),
      DocumentScanneError
    );
  });

  await t.test("nom de fournisseur vide -> rejette", async () => {
    await assert.rejects(
      enregistrerDocumentScanne(prisma, { image: PNG_1X1, mimeType: "image/png", type: "facture", fournisseurNom: "   " }),
      DocumentScanneError
    );
  });

  await t.test("facture, Gmail non connecte -> repli sur l'attente d'envoi manuel a Dext, PDF valide ecrit sur disque", async () => {
    // Pas de GmailConnexion active dans cette base de test : l'envoi
    // automatique (meme regle que par e-mail, voir gmailSync.ts) ne peut
    // donc jamais se declencher ici et retombe sur "a_valider" - c'est le
    // comportement attendu quand Gmail est deconnecte ou en quota depasse,
    // pas une absence de fonctionnalite. Voir documentsScannes.ts.
    const doc = await enregistrerDocumentScanne(prisma, { image: PNG_1X1, mimeType: "image/png", type: "facture", fournisseurNom: "Cedeo Scan" });

    assert.equal(doc.type, "facture");
    assert.equal(doc.statutDext, "a_valider");
    assert.equal(doc.mimeType, "application/pdf");
    assert.ok(doc.cheminFichier);
    assert.ok(doc.hashFichier);

    const octets = await fs.readFile(doc.cheminFichier!);
    assert.equal(octets.subarray(0, 5).toString("latin1"), "%PDF-");

    const fournisseur = await prisma.fournisseur.findUnique({ where: { id: doc.fournisseurId! } });
    assert.equal(fournisseur?.nom, "Cedeo Scan");
    assert.equal(fournisseur?.modeReception, "papier");
  });

  await t.test("avoir/releve/devis/bon_enlevement -> archive, jamais envoye a Dext", async () => {
    for (const type of ["avoir", "releve", "devis", "bon_enlevement"]) {
      const doc = await enregistrerDocumentScanne(prisma, { image: PNG_1X1, mimeType: "image/png", type, fournisseurNom: "Cedeo Scan" });
      assert.equal(doc.statutDext, "archive");
    }
  });

  await t.test("meme nom de fournisseur -> meme fiche reutilisee (pas de doublon)", async () => {
    const avant = await prisma.fournisseur.count({ where: { nom: "Cedeo Scan" } });
    await enregistrerDocumentScanne(prisma, { image: PNG_1X1, mimeType: "image/png", type: "facture", fournisseurNom: "Cedeo Scan" });
    const apres = await prisma.fournisseur.count({ where: { nom: "Cedeo Scan" } });
    assert.equal(apres, avant);
  });

  await t.test("numero optionnel : conserve si fourni, absent sinon", async () => {
    const avecNumero = await enregistrerDocumentScanne(prisma, {
      image: PNG_1X1, mimeType: "image/png",
      type: "facture",
      fournisseurNom: "Cedeo Scan",
      numero: "F-2026-042",
    });
    assert.equal(avecNumero.numero, "F-2026-042");

    const sansNumero = await enregistrerDocumentScanne(prisma, { image: PNG_1X1, mimeType: "image/png", type: "facture", fournisseurNom: "Cedeo Scan" });
    assert.equal(sansNumero.numero, null);
  });

  await prisma.$disconnect();
});

// PDF minimal valide (vide), suffisant pour verifier que les octets sont
// conserves tels quels (pas de rasterisation) quand la piece jointe est
// deja un PDF.
const PDF_MINIMAL = Buffer.from(
  "%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF",
  "latin1"
);

test("enregistrerDocumentDepuisPieceJointe (piece jointe Morgane)", async (t) => {
  dotenv.config({ path: path.join(__dirname, "..", ".env") });
  // process.env.DATABASE_URL peut deja pointer vers la base de test (deja
  // suffixee "_test") si ce fichier s'execute dans le MEME processus que le
  // bloc "enregistrerDocumentScanne" ci-dessus, qui mute process.env en
  // premier : reappliquer le meme ".replace(...)" la suffixerait une
  // seconde fois ("_test_test", une base jamais reinitialisee ni meme
  // alignee sur le schema actuel) - bug reel trouve en ecrivant le test de
  // doublon ci-dessous. Idempotent : ne suffixe que si ce n'est pas deja fait.
  const testDatabaseUrl =
    process.env.TEST_DATABASE_URL ||
    (process.env.DATABASE_URL
      ? process.env.DATABASE_URL.endsWith("_test")
        ? process.env.DATABASE_URL
        : process.env.DATABASE_URL.replace(/(\?|$)/, "_test$1")
      : undefined);
  if (!testDatabaseUrl) {
    throw new Error("TEST_DATABASE_URL (ou DATABASE_URL) manquante : voir .env.example.");
  }
  process.env.DATABASE_URL = testDatabaseUrl;

  const { PrismaClient } = await import("@prisma/client");
  const { enregistrerDocumentDepuisPieceJointe, DocumentScanneError } = await import("../src/services/documentsScannes");
  const prisma = new PrismaClient();

  await t.test("PDF deja pret -> conserve octet pour octet, pas rasterise", async () => {
    const doc = await enregistrerDocumentDepuisPieceJointe(prisma, {
      buffer: PDF_MINIMAL,
      mimeType: "application/pdf",
      type: "facture",
      fournisseurNom: "Piece Jointe SA",
    });
    const octets = await fs.readFile(doc.cheminFichier!);
    assert.deepEqual(octets, PDF_MINIMAL);
  });

  await t.test("image jpeg/png -> mise en page comme un scan classique", async () => {
    const doc = await enregistrerDocumentDepuisPieceJointe(prisma, {
      buffer: PNG_1X1,
      mimeType: "image/png",
      type: "devis",
      fournisseurNom: "Piece Jointe SA",
    });
    assert.equal(doc.statutDext, "archive");
    const octets = await fs.readFile(doc.cheminFichier!);
    assert.equal(octets.subarray(0, 5).toString("latin1"), "%PDF-");
  });

  await t.test("meme fichier (meme hash) resoumis -> rejette avec un message clair, aucun doublon ni re-envoi Dext", async () => {
    // Bug reel constate en production (decembre 2026) : une facture deja
    // recue par e-mail (section 7) puis re-soumise manuellement via Morgane
    // (meme fichier) faisait planter prisma.documentFournisseur.create() sur
    // la contrainte unique hashFichier - l'erreur Prisma brute remontait
    // telle quelle jusque dans le chat. Voir le controle en tete de
    // finaliserDocument (documentsScannes.ts).
    // Contenu unique genere a chaque execution (pas PDF_MINIMAL, deja
    // utilise par un autre sous-test ci-dessus - la detection de doublon se
    // fait sur le hash du FICHIER, pas sur le nom du fournisseur) : garantit
    // qu'aucune execution precedente de ce test ne peut avoir deja laisse
    // une ligne avec ce hash, quel que soit l'etat residuel de la base.
    const pdfPourCeTest = Buffer.from(
      `%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%DOUBLON-TEST-${crypto.randomUUID()}\n%%EOF`,
      "latin1"
    );
    const premier = await enregistrerDocumentDepuisPieceJointe(prisma, {
      buffer: pdfPourCeTest,
      mimeType: "application/pdf",
      type: "facture",
      fournisseurNom: "Doublon SA",
    });
    assert.ok(premier.hashFichier);

    await assert.rejects(
      enregistrerDocumentDepuisPieceJointe(prisma, {
        buffer: pdfPourCeTest,
        mimeType: "application/pdf",
        type: "facture",
        fournisseurNom: "Doublon SA",
      }),
      (err: unknown) => {
        assert.ok(err instanceof DocumentScanneError);
        assert.match((err as Error).message, /deja ete enregistre/);
        return true;
      }
    );

    const nbDocuments = await prisma.documentFournisseur.count({ where: { hashFichier: premier.hashFichier! } });
    assert.equal(nbDocuments, 1, "le second envoi ne doit creer aucune ligne supplementaire");
  });

  await t.test("type de fichier non pris en charge -> rejette", async () => {
    await assert.rejects(
      enregistrerDocumentDepuisPieceJointe(prisma, {
        buffer: PNG_1X1,
        mimeType: "image/webp",
        type: "facture",
        fournisseurNom: "Piece Jointe SA",
      }),
      DocumentScanneError
    );
  });

  await prisma.$disconnect();
});
