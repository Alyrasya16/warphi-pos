ALTER TABLE `Transaction`
MODIFY `paymentStatus` ENUM(
  'PENDING',
  'PAID',
  'FAILED',
  'EXPIRED',
  'CANCELLED',
  'VOIDED'
) NOT NULL DEFAULT 'PENDING';

ALTER TABLE `Transaction`
ADD COLUMN `isPayLater` BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE `Expense` (
  `id` VARCHAR(191) NOT NULL,
  `outletId` VARCHAR(191) NOT NULL,
  `recordedById` VARCHAR(191) NOT NULL,
  `category` VARCHAR(100) NOT NULL,
  `description` VARCHAR(500) NOT NULL,
  `amount` DECIMAL(10, 2) NOT NULL,
  `expenseDate` DATE NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  INDEX `Expense_outletId_expenseDate_idx` (`outletId`, `expenseDate`),
  INDEX `Expense_recordedById_idx` (`recordedById`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `Expense`
ADD CONSTRAINT `Expense_outletId_fkey`
FOREIGN KEY (`outletId`) REFERENCES `Outlet`(`id`)
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `Expense`
ADD CONSTRAINT `Expense_recordedById_fkey`
FOREIGN KEY (`recordedById`) REFERENCES `User`(`id`)
ON DELETE RESTRICT ON UPDATE CASCADE;
