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

test("factures natives : creation, transformation devis->facture, encaissements, relances", async (t) => {
  const { PrismaClient } = await import("@prisma/client");
  const { creerDevis, changerStatutDevis } = await import("../src/services/devis");
  const {
    creerFactureNative,
    transformerDevisEnFacture,
    modifierFactureNative,
    enregistrerEncaissementFacture,
    genererPdfFactureNative,
    FactureNativeValidationError,
    FactureNativeTransitionError,
  } = await import("../src/services/facturesNatives");
  const { listerFacturesARelancer } = await import("../src/services/relances");
  const prisma = new PrismaClient();

  const societe = await prisma.societe.create({ data: { nom: "Atelier Brochant Facture Test", code: "ABF" } });

  await t.test("creation directe : numero attribue, dateEcheance posee", async () => {
    const facture = await creerFactureNative(prisma, {
      societeId: societe.id,
      clientNom: "Client Facture Directe",
      lignes: [{ nom: "Prestation", prixUnitaireHT: 100, tva: "20" }],
    });
    assert.match(facture.reference, /^ABF-\d{4}-00001$/);
    assert.equal(facture.origine, "native");
    assert.equal(facture.statut, "impayee");
    assert.equal(facture.montantTTC, 120);
    assert.ok(facture.dateEcheance, "dateEcheance doit etre posee des la creation");
  });

  await t.test("transformation d'un devis accepte en facture : lignes copiees, numero facture independant du numero devis", async () => {
    const devis = await creerDevis(prisma, {
      societeId: societe.id,
      clientNom: "Client Transformation",
      lignes: [
        { nom: "Ligne A", prixUnitaireHT: 200, tva: "20" },
        { nom: "Ligne B", quantite: 2, prixUnitaireHT: 50, tva: "10" },
      ],
    });
    await changerStatutDevis(prisma, devis.id, "envoye");
    await changerStatutDevis(prisma, devis.id, "accepte");

    const facture = await transformerDevisEnFacture(prisma, devis.id);
    assert.equal(facture.devisId, devis.id);
    assert.equal(facture.lignes.length, 2);
    assert.equal(facture.montantHT, 300);
    assert.equal(facture.montantTTC, 200 * 1.2 + 100 * 1.1);
    assert.match(facture.reference, /^ABF-\d{4}-00002$/);

    const devisApres = await prisma.devis.findUnique({ where: { id: devis.id } });
    assert.equal(devisApres!.statut, "transforme_en_facture");
  });

  await t.test("transformation refusee si le devis n'est pas accepte", async () => {
    const devis = await creerDevis(prisma, { societeId: societe.id, clientNom: "Client Brouillon", lignes: [{ nom: "Ligne", prixUnitaireHT: 10 }] });
    const { FactureNativeTransitionError: ErrClass } = await import("../src/services/facturesNatives");
    await assert.rejects(() => transformerDevisEnFacture(prisma, devis.id), ErrClass);
  });

  await t.test("enregistrement d'un encaissement partiel puis total : statut recalcule", async () => {
    const facture = await creerFactureNative(prisma, {
      societeId: societe.id,
      clientNom: "Client Encaissement",
      lignes: [{ nom: "Ligne", prixUnitaireHT: 100, tva: "20" }],
    });
    assert.equal(facture.montantTTC, 120);

    const apresPremier = await enregistrerEncaissementFacture(prisma, facture.id, { montant: 50, mode: "virement" });
    assert.equal(apresPremier.statut, "partiellement_payee");
    assert.equal(apresPremier.montantRegle, 50);

    const apresSecond = await enregistrerEncaissementFacture(prisma, facture.id, { montant: 70, mode: "cheque" });
    assert.equal(apresSecond.statut, "payee");
    assert.equal(apresSecond.montantRegle, 120);
    assert.equal(apresSecond.encaissements.length, 2);
  });

  await t.test("modification refusee une fois un encaissement enregistre", async () => {
    const facture = await creerFactureNative(prisma, {
      societeId: societe.id,
      clientNom: "Client Non Modifiable",
      lignes: [{ nom: "Ligne", prixUnitaireHT: 100 }],
    });
    await enregistrerEncaissementFacture(prisma, facture.id, { montant: 10, mode: "especes" });
    await assert.rejects(() => modifierFactureNative(prisma, facture.id, { clientNom: "Autre" }), FactureNativeTransitionError);
  });

  await t.test("encaissement refuse sur une facture Synec (origine != native)", async () => {
    const factureSynec = await prisma.facture.create({
      data: { reference: "SYNEC-TEST-001", clientNom: "Client Synec", montantTTC: 100, statut: "impayee", origine: "synec" },
    });
    await assert.rejects(() => enregistrerEncaissementFacture(prisma, factureSynec.id, { montant: 10, mode: "cheque" }), FactureNativeTransitionError);
  });

  await t.test("validation : lignes vides refusees", async () => {
    await assert.rejects(
      () => creerFactureNative(prisma, { societeId: societe.id, clientNom: "Client Sans Ligne", lignes: [] }),
      FactureNativeValidationError
    );
  });

  await t.test("relances.ts fonctionne sans modification sur une facture native en retard", async () => {
    const hierMoins40Jours = new Date();
    hierMoins40Jours.setDate(hierMoins40Jours.getDate() - 40);
    const facture = await creerFactureNative(prisma, {
      societeId: societe.id,
      clientNom: "Client Relance",
      lignes: [{ nom: "Ligne", prixUnitaireHT: 100 }],
    });
    // Reecrit directement la dateEcheance en retard pour le test (la creation pose +30 jours par defaut).
    await prisma.facture.update({ where: { id: facture.id }, data: { dateEcheance: hierMoins40Jours } });
    const liste = await listerFacturesARelancer(prisma);
    const trouvee = liste.find((r) => r.factureId === facture.id);
    assert.ok(trouvee, "la facture native en retard doit apparaitre dans listerFacturesARelancer");
  });

  await t.test("generation PDF natif : buffer PDF non vide", async () => {
    await prisma.societe.update({ where: { id: societe.id }, data: { siret: "999 888 777 00011", adresse: "2 rue PDF", codePostal: "75001", ville: "Paris" } });
    const facture = await creerFactureNative(prisma, {
      societeId: societe.id,
      clientNom: "Client PDF Facture",
      lignes: [{ nom: "Ligne PDF", prixUnitaireHT: 80, tva: "20" }],
    });
    const pdf = await genererPdfFactureNative(prisma, facture.id);
    assert.ok(pdf.length > 100);
    assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
  });

  await t.test("PDF natif refuse pour une facture Synec", async () => {
    const factureSynec = await prisma.facture.create({
      data: { reference: "SYNEC-TEST-002", clientNom: "Client Synec 2", montantTTC: 50, statut: "impayee", origine: "synec" },
    });
    await assert.rejects(() => genererPdfFactureNative(prisma, factureSynec.id), FactureNativeTransitionError);
  });
});
