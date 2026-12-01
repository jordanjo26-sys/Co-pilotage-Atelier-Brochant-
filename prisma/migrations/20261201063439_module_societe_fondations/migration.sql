-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "origine" TEXT,
ADD COLUMN     "societeId" TEXT;

-- AlterTable
ALTER TABLE "Facture" ADD COLUMN     "origine" TEXT,
ADD COLUMN     "societeId" TEXT;

-- CreateTable
CREATE TABLE "Societe" (
    "id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "siret" TEXT,
    "tvaIntracom" TEXT,
    "adresse" TEXT,
    "codePostal" TEXT,
    "ville" TEXT,
    "email" TEXT,
    "telephone" TEXT,
    "mentionsLegalesPdf" TEXT,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Societe_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompteurNumerotation" (
    "id" TEXT NOT NULL,
    "societeId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "annee" INTEGER NOT NULL,
    "dernierNumero" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompteurNumerotation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Technicien" (
    "id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "telephone" TEXT,
    "email" TEXT,
    "couleur" TEXT,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "googleCalendarId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Technicien_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Societe_nom_key" ON "Societe"("nom");

-- CreateIndex
CREATE UNIQUE INDEX "Societe_code_key" ON "Societe"("code");

-- CreateIndex
CREATE UNIQUE INDEX "CompteurNumerotation_societeId_type_annee_key" ON "CompteurNumerotation"("societeId", "type", "annee");

-- AddForeignKey
ALTER TABLE "Client" ADD CONSTRAINT "Client_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "Societe"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "Societe"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompteurNumerotation" ADD CONSTRAINT "CompteurNumerotation_societeId_fkey" FOREIGN KEY ("societeId") REFERENCES "Societe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill : toutes les lignes Client/Facture existantes viennent aujourd'hui
-- exclusivement de l'import CSV Synec (aucune creation native possible avant
-- cette migration) - voir plan de migration, section origine explicite.
UPDATE "Client" SET "origine" = 'synec' WHERE "origine" IS NULL;
UPDATE "Facture" SET "origine" = 'synec' WHERE "origine" IS NULL;
