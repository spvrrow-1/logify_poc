-- SPDX-License-Identifier: MIT
-- Copyright (c) 2026 Luca Knaak
-- Portions Copyright (c) 2026 Deep Network GmbH
BEGIN TRY

BEGIN TRAN;

-- CreateSchema
IF NOT EXISTS (SELECT * FROM sys.schemas WHERE name = N'dbo') EXEC sp_executesql N'CREATE SCHEMA [dbo];';

-- CreateTable
CREATE TABLE [dbo].[User] (
    [id] NVARCHAR(30) NOT NULL,
    [email] NVARCHAR(320) NOT NULL,
    [firstName] NVARCHAR(1000) NOT NULL,
    [lastName] NVARCHAR(1000) NOT NULL,
    [role] NVARCHAR(1000) NOT NULL CONSTRAINT [User_role_df] DEFAULT 'developer',
    [isSuperAdmin] BIT NOT NULL CONSTRAINT [User_isSuperAdmin_df] DEFAULT 0,
    [status] NVARCHAR(1000) NOT NULL CONSTRAINT [User_status_df] DEFAULT 'pending',
    [nameConfirmed] BIT NOT NULL CONSTRAINT [User_nameConfirmed_df] DEFAULT 0,
    [signatureImagePath] NVARCHAR(1000),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [User_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [timeOffSyncEnabled] BIT NOT NULL CONSTRAINT [User_timeOffSyncEnabled_df] DEFAULT 1,
    [timeOffRevision] INT NOT NULL CONSTRAINT [User_timeOffRevision_df] DEFAULT 0,
    CONSTRAINT [User_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [User_email_key] UNIQUE NONCLUSTERED ([email])
);

-- CreateTable
CREATE TABLE [dbo].[Session] (
    [token] NVARCHAR(64) NOT NULL,
    [userId] NVARCHAR(30) NOT NULL,
    [expiresAt] DATETIME2 NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Session_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [Session_pkey] PRIMARY KEY CLUSTERED ([token])
);

-- CreateTable
CREATE TABLE [dbo].[Client] (
    [id] NVARCHAR(30) NOT NULL,
    [name] NVARCHAR(200) NOT NULL,
    [active] BIT NOT NULL CONSTRAINT [Client_active_df] DEFAULT 1,
    CONSTRAINT [Client_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [Client_name_key] UNIQUE NONCLUSTERED ([name])
);

-- CreateTable
CREATE TABLE [dbo].[Timesheet] (
    [id] NVARCHAR(30) NOT NULL,
    [userId] NVARCHAR(30) NOT NULL,
    [clientId] NVARCHAR(30) NOT NULL,
    [month] INT NOT NULL,
    [year] INT NOT NULL,
    [showProjectColumn] BIT NOT NULL CONSTRAINT [Timesheet_showProjectColumn_df] DEFAULT 0,
    [showCommentColumn] BIT NOT NULL CONSTRAINT [Timesheet_showCommentColumn_df] DEFAULT 0,
    [showProjectBreakdown] BIT NOT NULL CONSTRAINT [Timesheet_showProjectBreakdown_df] DEFAULT 0,
    [consentChecked] BIT NOT NULL CONSTRAINT [Timesheet_consentChecked_df] DEFAULT 0,
    [consentCheckedAt] DATETIME2,
    [lockedAt] DATETIME2,
    [lockedByUserId] NVARCHAR(30),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Timesheet_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [Timesheet_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [Timesheet_userId_clientId_year_month_key] UNIQUE NONCLUSTERED ([userId],[clientId],[year],[month])
);

-- CreateTable
CREATE TABLE [dbo].[DayEntry] (
    [id] NVARCHAR(30) NOT NULL,
    [timesheetId] NVARCHAR(30) NOT NULL,
    [date] NVARCHAR(10) NOT NULL,
    [hours] FLOAT(53) NOT NULL CONSTRAINT [DayEntry_hours_df] DEFAULT 0,
    [category] NVARCHAR(1000) NOT NULL CONSTRAINT [DayEntry_category_df] DEFAULT 'none',
    [projectOptionId] NVARCHAR(30),
    [comment] NVARCHAR(1000),
    CONSTRAINT [DayEntry_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [DayEntry_timesheetId_date_key] UNIQUE NONCLUSTERED ([timesheetId],[date])
);

-- CreateTable
CREATE TABLE [dbo].[ProjectOption] (
    [id] NVARCHAR(30) NOT NULL,
    [name] NVARCHAR(200) NOT NULL,
    [baNumber] NVARCHAR(20),
    [active] BIT NOT NULL CONSTRAINT [ProjectOption_active_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdByUserId] NVARCHAR(30),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ProjectOption_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ProjectOption_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[AuditLog] (
    [id] NVARCHAR(30) NOT NULL,
    [at] DATETIME2 NOT NULL CONSTRAINT [AuditLog_at_df] DEFAULT CURRENT_TIMESTAMP,
    [actorUserId] NVARCHAR(30),
    [actorName] NVARCHAR(200) NOT NULL,
    [action] NVARCHAR(60) NOT NULL,
    [summary] NVARCHAR(1000) NOT NULL,
    [subjectUserId] NVARCHAR(30),
    [timesheetId] NVARCHAR(30),
    CONSTRAINT [AuditLog_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[HolidayCache] (
    [year] INT NOT NULL,
    [json] NVARCHAR(max) NOT NULL,
    [fetchedAt] DATETIME2 NOT NULL CONSTRAINT [HolidayCache_fetchedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [HolidayCache_pkey] PRIMARY KEY CLUSTERED ([year])
);

-- CreateTable
CREATE TABLE [dbo].[TimeOffEntry] (
    [id] NVARCHAR(30) NOT NULL,
    [userId] NVARCHAR(30) NOT NULL,
    [startDate] NVARCHAR(10) NOT NULL,
    [endDate] NVARCHAR(10) NOT NULL,
    [kind] NVARCHAR(10) NOT NULL,
    [note] NVARCHAR(500),
    [version] INT NOT NULL CONSTRAINT [TimeOffEntry_version_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TimeOffEntry_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [deletedAt] DATETIME2,
    CONSTRAINT [TimeOffEntry_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[TimeOffDay] (
    [id] NVARCHAR(30) NOT NULL,
    [entryId] NVARCHAR(30) NOT NULL,
    [userId] NVARCHAR(30) NOT NULL,
    [date] NVARCHAR(10) NOT NULL,
    CONSTRAINT [TimeOffDay_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [TimeOffDay_userId_date_key] UNIQUE NONCLUSTERED ([userId],[date])
);

-- CreateTable
CREATE TABLE [dbo].[TimeOffAllowance] (
    [userId] NVARCHAR(30) NOT NULL,
    [year] INT NOT NULL,
    [days] DECIMAL(6,2) NOT NULL,
    [version] INT NOT NULL CONSTRAINT [TimeOffAllowance_version_df] DEFAULT 1,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [TimeOffAllowance_pkey] PRIMARY KEY CLUSTERED ([userId],[year])
);

-- CreateTable
CREATE TABLE [dbo].[TimeOffSync] (
    [dayEntryId] NVARCHAR(30) NOT NULL,
    [sourceEntryId] NVARCHAR(30) NOT NULL,
    [originalHours] FLOAT(53) NOT NULL,
    [originalCategory] NVARCHAR(20) NOT NULL,
    [originalProjectOptionId] NVARCHAR(30),
    [appliedCategory] NVARCHAR(20) NOT NULL,
    CONSTRAINT [TimeOffSync_pkey] PRIMARY KEY CLUSTERED ([dayEntryId])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AuditLog_at_idx] ON [dbo].[AuditLog]([at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AuditLog_subjectUserId_idx] ON [dbo].[AuditLog]([subjectUserId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AuditLog_timesheetId_idx] ON [dbo].[AuditLog]([timesheetId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TimeOffEntry_userId_startDate_idx] ON [dbo].[TimeOffEntry]([userId], [startDate]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TimeOffDay_entryId_idx] ON [dbo].[TimeOffDay]([entryId]);

-- AddForeignKey
ALTER TABLE [dbo].[Session] ADD CONSTRAINT [Session_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[Timesheet] ADD CONSTRAINT [Timesheet_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[Timesheet] ADD CONSTRAINT [Timesheet_clientId_fkey] FOREIGN KEY ([clientId]) REFERENCES [dbo].[Client]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[DayEntry] ADD CONSTRAINT [DayEntry_timesheetId_fkey] FOREIGN KEY ([timesheetId]) REFERENCES [dbo].[Timesheet]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[DayEntry] ADD CONSTRAINT [DayEntry_projectOptionId_fkey] FOREIGN KEY ([projectOptionId]) REFERENCES [dbo].[ProjectOption]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[TimeOffEntry] ADD CONSTRAINT [TimeOffEntry_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[TimeOffDay] ADD CONSTRAINT [TimeOffDay_entryId_fkey] FOREIGN KEY ([entryId]) REFERENCES [dbo].[TimeOffEntry]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[TimeOffAllowance] ADD CONSTRAINT [TimeOffAllowance_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[TimeOffSync] ADD CONSTRAINT [TimeOffSync_dayEntryId_fkey] FOREIGN KEY ([dayEntryId]) REFERENCES [dbo].[DayEntry]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH

