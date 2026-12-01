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

test("devis natifs : creation, totaux, transitions de statut, suppression", async (t) => {
  const { PrismaClient } = await import("@prisma/client");
  const { creerDevis, modifierDevis, changerStatutDevis, supprimerDevis, genererPdfDevis, DevisValidationError, DevisTransitionError } = await import(
    "../src/services/devis"
  );
  const prisma = new PrismaClient();

  const societe = await prisma.societe.create({ data: { nom: "Atelier Brochant Devis Test", code: "ABD" } });
  const client = await prisma.client.create({ data: { nom: "Client Devis Test", origine: "native" } });

  await t.test("creation : numero attribue, totaux HT/TVA/TTC corrects", async () => {
    const devis = await creerDevis(prisma, {
      societeId: societe.id,
      clientId: client.id,
      clientNom: client.nom,
      lignes: [
        { nom: "Intervention plomberie", prixUnitaireHT: 100, tva: "20" },
        { nom: "Fourniture", quantite: 2, prixUnitaireHT: 25, tva: "20" },
      ],
    });
    assert.match(devis.numero, /^ABD-\d{4}-00001$/);
    assert.equal(devis.statut, "brouillon");
    assert.equal(devis.montantHT, 150);
    assert.equal(devis.montantTVA, 30);
    assert.equal(devis.montantTTC, 180);
    assert.equal(devis.lignes.length, 2);
  });

  await t.test("creation sans ligne -> erreur de validation", async () => {
    await assert.rejects(
      () => creerDevis(prisma, { societeId: societe.id, clientNom: "X", lignes: [] }),
      DevisValidationError
    );
  });

  await t.test("deuxieme devis de la meme societe -> numero suivant", async () => {
    const devis = await creerDevis(prisma, { societeId: societe.id, clientNom: "Autre client", lignes: [{ nom: "Ligne", prixUnitaireHT: 50 }] });
    assert.match(devis.numero, /00002$/);
  });

  await t.test("modification d'un devis brouillon : lignes remplacees, totaux recalcules", async () => {
    const devis = await creerDevis(prisma, { societeId: societe.id, clientNom: "Client modif", lignes: [{ nom: "Ligne initiale", prixUnitaireHT: 100 }] });
    const modifie = await modifierDevis(prisma, devis.id, { lignes: [{ nom: "Nouvelle ligne", prixUnitaireHT: 200, tva: "10" }] });
    assert.equal(modifie.lignes.length, 1);
    assert.equal(modifie.lignes[0].nom, "Nouvelle ligne");
    assert.equal(modifie.montantHT, 200);
    assert.equal(modifie.montantTVA, 20);
  });

  await t.test("transition brouillon -> envoye -> accepte autorisee", async () => {
    const devis = await creerDevis(prisma, { societeId: societe.id, clientNom: "Client transitions", lignes: [{ nom: "Ligne", prixUnitaireHT: 10 }] });
    const envoye = await changerStatutDevis(prisma, devis.id, "envoye");
    assert.equal(envoye.statut, "envoye");
    const accepte = await changerStatutDevis(prisma, devis.id, "accepte");
    assert.equal(accepte.statut, "accepte");
    assert.ok(accepte.dateAcceptation);
  });

  await t.test("transition brouillon -> accepte directe refusee", async () => {
    const devis = await creerDevis(prisma, { societeId: societe.id, clientNom: "Client transition invalide", lignes: [{ nom: "Ligne", prixUnitaireHT: 10 }] });
    await assert.rejects(() => changerStatutDevis(prisma, devis.id, "accepte"), DevisTransitionError);
  });

  await t.test("transition manuelle vers transforme_en_facture toujours refusee", async () => {
    const devis = await creerDevis(prisma, { societeId: societe.id, clientNom: "Client jamais transforme", lignes: [{ nom: "Ligne", prixUnitaireHT: 10 }] });
    await changerStatutDevis(prisma, devis.id, "envoye");
    await changerStatutDevis(prisma, devis.id, "accepte");
    await assert.rejects(() => changerStatutDevis(prisma, devis.id, "transforme_en_facture"), DevisTransitionError);
  });

  await t.test("modification refusee une fois envoye", async () => {
    const devis = await creerDevis(prisma, { societeId: societe.id, clientNom: "Client non modifiable", lignes: [{ nom: "Ligne", prixUnitaireHT: 10 }] });
    await changerStatutDevis(prisma, devis.id, "envoye");
    await assert.rejects(() => modifierDevis(prisma, devis.id, { clientNom: "Autre nom" }), DevisTransitionError);
  });

  await t.test("suppression autorisee en brouillon, refusee sinon", async () => {
    const devisBrouillon = await creerDevis(prisma, { societeId: societe.id, clientNom: "Client supprimable", lignes: [{ nom: "Ligne", prixUnitaireHT: 10 }] });
    await supprimerDevis(prisma, devisBrouillon.id);
    assert.equal(await prisma.devis.findUnique({ where: { id: devisBrouillon.id } }), null);

    const devisEnvoye = await creerDevis(prisma, { societeId: societe.id, clientNom: "Client non supprimable", lignes: [{ nom: "Ligne", prixUnitaireHT: 10 }] });
    await changerStatutDevis(prisma, devisEnvoye.id, "envoye");
    await assert.rejects(() => supprimerDevis(prisma, devisEnvoye.id), DevisTransitionError);
  });

  await t.test("generation PDF : buffer PDF non vide", async () => {
    await prisma.societe.update({ where: { id: societe.id }, data: { siret: "123 456 789 00012", adresse: "1 rue du Test", codePostal: "75000", ville: "Paris" } });
    const devis = await creerDevis(prisma, {
      societeId: societe.id,
      clientNom: "Client PDF",
      acompteDemandeEuros: 50,
      lignes: [{ nom: "Ligne PDF", description: "Une description", prixUnitaireHT: 80, tva: "20" }],
    });
    const pdf = await genererPdfDevis(prisma, devis.id);
    assert.ok(pdf.length > 100);
    assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
  });
});
