-- SPDX-License-Identifier: MIT
-- Copyright (c) 2026 Luca Knaak
BEGIN TRY

BEGIN TRAN;

-- AlterTable: User.isSuperAdmin was never read by any permission check.
-- SQL Server refuses to drop a column that still has a default constraint.
ALTER TABLE [dbo].[User] DROP CONSTRAINT [User_isSuperAdmin_df];
ALTER TABLE [dbo].[User] DROP COLUMN [isSuperAdmin];

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
