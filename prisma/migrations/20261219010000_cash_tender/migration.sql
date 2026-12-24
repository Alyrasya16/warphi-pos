ALTER TABLE `Transaction`
    ADD COLUMN `cashReceived` DECIMAL(10, 2) NULL,
    ADD COLUMN `changeAmount` DECIMAL(10, 2) NULL;
