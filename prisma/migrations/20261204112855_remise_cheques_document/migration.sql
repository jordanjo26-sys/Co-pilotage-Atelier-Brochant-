-- CreateTable
CREATE TABLE "RemiseChequesDocument" (
    "id" TEXT NOT NULL,
    "dateRemise" TIMESTAMP(3) NOT NULL,
    "montantTotal" DOUBLE PRECISION,
    "nombreCheques" INTEGER,
    "fichierNom" TEXT NOT NULL,
    "cheminFichier" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "hashFichier" TEXT NOT NULL,
    "mouvementBancaireId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RemiseChequesDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RemiseChequesDocument_hashFichier_key" ON "RemiseChequesDocument"("hashFichier");
