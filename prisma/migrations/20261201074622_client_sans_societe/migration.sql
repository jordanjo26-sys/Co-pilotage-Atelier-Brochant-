-- DropForeignKey
ALTER TABLE "Client" DROP CONSTRAINT "Client_societeId_fkey";

-- AlterTable
ALTER TABLE "Client" DROP COLUMN "societeId";

