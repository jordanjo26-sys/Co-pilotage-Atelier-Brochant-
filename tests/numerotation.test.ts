import { test, before } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { execSync } from "node:child_process";
import dotenv from "dotenv";

dotenv.config({ path: path.join(__dirname, "..", ".env") });

const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ||
  (process.env.DATABASE_URL ? process.env.DATABASE_URL.replace(/(\?|$)/, "_test$1") : undefined);

if (!testDatabaseUrl) {
  throw new Error("TEST_DATABASE_URL (ou DATABASE_URL) manquante : voir .env.example.");
}
process.env.DATABASE_URL = testDatabaseUrl;

before(() => {
  execSync("npx prisma db push --force-reset --skip-generate", {
    cwd: path.join(__dirname, ".."),
    env: process.env,
    stdio: "pipe",
  });
});

test("numerotation legale sequentielle par societe", async (t) => {
  const { PrismaClient } = await import("@prisma/client");
  const { prochainNumero, NumerotationError } = await import("../src/services/numerotation");
  const prisma = new PrismaClient();

  const societeAB = await prisma.societe.create({ data: { nom: "Atelier Brochant Test", code: "ABT" } });
  const societeFD = await prisma.societe.create({ data: { nom: "France Degorgement Test", code: "FDT" } });

  await t.test("premiere facture de l'annee -> 00001", async () => {
    const numero = await prisma.$transaction((tx) => prochainNumero(tx, societeAB.id, "facture", 2027));
    assert.equal(numero, "ABT-2027-00001");
  });

  await t.test("deuxieme facture de la meme societe/annee -> 00002, continuite stricte", async () => {
    const numero = await prisma.$transaction((tx) => prochainNumero(tx, societeAB.id, "facture", 2027));
    assert.equal(numero, "ABT-2027-00002");
  });

  await t.test("devis et facture ont des suites independantes", async () => {
    const numeroDevis = await prisma.$transaction((tx) => prochainNumero(tx, societeAB.id, "devis", 2027));
    assert.equal(numeroDevis, "ABT-2027-00001");
  });

  await t.test("une autre societe a sa propre suite, independante", async () => {
    const numero = await prisma.$transaction((tx) => prochainNumero(tx, societeFD.id, "facture", 2027));
    assert.equal(numero, "FDT-2027-00001");
  });

  await t.test("une autre annee redemarre a 00001", async () => {
    const numero = await prisma.$transaction((tx) => prochainNumero(tx, societeAB.id, "facture", 2028));
    assert.equal(numero, "ABT-2028-00001");
  });

  await t.test("societe inconnue -> erreur explicite", async () => {
    await assert.rejects(
      () => prisma.$transaction((tx) => prochainNumero(tx, "inconnue", "facture", 2027)),
      NumerotationError
    );
  });

  await t.test("N creations concurrentes sur la meme societe/annee -> aucun doublon, suite strictement continue", async () => {
    const societeConcurrence = await prisma.societe.create({ data: { nom: "Societe Concurrence Test", code: "SCT" } });
    const N = 20;
    const numeros = await Promise.all(
      Array.from({ length: N }, () => prisma.$transaction((tx) => prochainNumero(tx, societeConcurrence.id, "facture", 2027)))
    );
    const attendus = Array.from({ length: N }, (_, i) => `SCT-2027-${String(i + 1).padStart(5, "0")}`);
    assert.deepEqual([...numeros].sort(), attendus.sort());
  });
});
