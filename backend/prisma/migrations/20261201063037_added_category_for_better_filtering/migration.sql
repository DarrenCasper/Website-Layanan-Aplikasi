/*
  Warnings:

  - Added the required column `categoryId` to the `Product` table without a default value. This is not possible if the table is not empty.
  - Added the required column `categoryId` to the `Service` table without a default value. This is not possible if the table is not empty.

  Hand-edited: the auto-generated version of this migration added `categoryId`
  as NOT NULL directly, which fails on any environment where Product/Service
  already have rows. Instead: create Category first, seed a fallback row,
  add the column nullable, backfill existing rows to the fallback category,
  then enforce NOT NULL.
*/
-- CreateTable
CREATE TABLE `Category` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `slug` VARCHAR(191) NOT NULL,
    `isFallback` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Category_name_key`(`name`),
    UNIQUE INDEX `Category_slug_key`(`slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Seed the fallback category so existing rows have something valid to point at.
-- prisma/seed.ts upserts on this same slug afterward, so this stays idempotent.
INSERT INTO `Category` (`id`, `name`, `slug`, `isFallback`, `createdAt`, `updatedAt`)
VALUES ('cat_fallback_default', 'Lainnya', 'lainnya', true, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));

-- AlterTable: nullable first so existing rows aren't rejected
ALTER TABLE `Product` ADD COLUMN `categoryId` VARCHAR(191) NULL;
ALTER TABLE `Service` ADD COLUMN `categoryId` VARCHAR(191) NULL;

-- Backfill existing rows to the fallback category
UPDATE `Product` SET `categoryId` = 'cat_fallback_default' WHERE `categoryId` IS NULL;
UPDATE `Service` SET `categoryId` = 'cat_fallback_default' WHERE `categoryId` IS NULL;

-- Now that every row has a value, enforce NOT NULL
ALTER TABLE `Product` MODIFY COLUMN `categoryId` VARCHAR(191) NOT NULL;
ALTER TABLE `Service` MODIFY COLUMN `categoryId` VARCHAR(191) NOT NULL;

-- CreateIndex
CREATE INDEX `Product_categoryId_idx` ON `Product`(`categoryId`);

-- CreateIndex
CREATE INDEX `Service_categoryId_idx` ON `Service`(`categoryId`);

-- AddForeignKey
ALTER TABLE `Product` ADD CONSTRAINT `Product_categoryId_fkey` FOREIGN KEY (`categoryId`) REFERENCES `Category`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Service` ADD CONSTRAINT `Service_categoryId_fkey` FOREIGN KEY (`categoryId`) REFERENCES `Category`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
