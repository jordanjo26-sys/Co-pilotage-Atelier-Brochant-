/**
 * Cree (ou met a jour, idempotent par nom) les deux societes du module
 * natif devis/facture/planning : "Atelier Brochant" et "France Degorgement"
 * (voir prisma/schema.prisma, modele Societe). A executer une fois apres la
 * migration Phase 0 - SIRET/adresse/mentions legales a completer ensuite
 * via l'ecran Systeme ou en reexecutant ce script avec les bonnes valeurs.
 *
 * Usage : npx tsx scripts/seed-societes.ts
 */
import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";

dotenv.config();

const prisma = new PrismaClient();

const SOCIETES = [
  { nom: "Atelier Brochant", code: "AB" },
  { nom: "France Degorgement", code: "FD" },
];

async function main(): Promise<void> {
  for (const societe of SOCIETES) {
    const resultat = await prisma.societe.upsert({
      where: { nom: societe.nom },
      create: societe,
      update: {},
    });
    console.log(`${resultat.nom} (${resultat.code}) -> id ${resultat.id}`);
  }
}

main()
  .catch((err) => {
    console.error("Echec du seed des societes :", err.message);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
