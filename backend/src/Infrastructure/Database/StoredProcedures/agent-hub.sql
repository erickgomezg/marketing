/* JL Studio Agent Hub - foundation: projects and project access.
   Idempotent migration. All runtime business access goes through dbo.usp_AgentProject. */
IF OBJECT_ID('dbo.AgentProject','U') IS NULL
BEGIN
  CREATE TABLE dbo.AgentProject (
    ProjectId uniqueidentifier NOT NULL CONSTRAINT PK_AgentProject PRIMARY KEY,
    ProjectKey nvarchar(80) NOT NULL CONSTRAINT UQ_AgentProject_ProjectKey UNIQUE,
    Name nvarchar(160) NOT NULL,
    Description nvarchar(1000) NULL,
    Status nvarchar(20) NOT NULL CONSTRAINT DF_AgentProject_Status DEFAULT 'Active',
    CreatedBy uniqueidentifier NOT NULL,
    CreatedAt datetime2 NOT NULL CONSTRAINT DF_AgentProject_CreatedAt DEFAULT SYSUTCDATETIME(),
    UpdatedAt datetime2 NULL,
    CONSTRAINT FK_AgentProject_CreatedBy FOREIGN KEY (CreatedBy) REFERENCES dbo.AppUser(UserId),
    CONSTRAINT CK_AgentProject_Status CHECK (Status IN ('Active','Archived'))
  );
END;
IF OBJECT_ID('dbo.AgentProjectAccess','U') IS NULL
BEGIN
  CREATE TABLE dbo.AgentProjectAccess (
    ProjectId uniqueidentifier NOT NULL,
    UserId uniqueidentifier NOT NULL,
    IsActive bit NOT NULL CONSTRAINT DF_AgentProjectAccess_IsActive DEFAULT 1,
    GrantedBy uniqueidentifier NOT NULL,
    GrantedAt datetime2 NOT NULL CONSTRAINT DF_AgentProjectAccess_GrantedAt DEFAULT SYSUTCDATETIME(),
    UpdatedAt datetime2 NULL,
    CONSTRAINT PK_AgentProjectAccess PRIMARY KEY (ProjectId,UserId),
    CONSTRAINT FK_AgentProjectAccess_Project FOREIGN KEY (ProjectId) REFERENCES dbo.AgentProject(ProjectId),
    CONSTRAINT FK_AgentProjectAccess_User FOREIGN KEY (UserId) REFERENCES dbo.AppUser(UserId),
    CONSTRAINT FK_AgentProjectAccess_GrantedBy FOREIGN KEY (GrantedBy) REFERENCES dbo.AppUser(UserId)
  );
END;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.AgentProjectAccess') AND name='IX_AgentProjectAccess_User')
  CREATE INDEX IX_AgentProjectAccess_User ON dbo.AgentProjectAccess(UserId,IsActive,ProjectId);
GO
CREATE OR ALTER PROCEDURE dbo.usp_AgentProject
  @accion nvarchar(20),
  @ActorUserId uniqueidentifier,
  @ProjectId uniqueidentifier=NULL,
  @ProjectKey nvarchar(80)=NULL,
  @Name nvarchar(160)=NULL,
  @Description nvarchar(1000)=NULL,
  @Status nvarchar(20)=NULL,
  @TargetUserId uniqueidentifier=NULL,
  @IsActive bit=NULL
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;
  DECLARE @ActorRole nvarchar(20);
  SELECT @ActorRole=Role FROM dbo.AppUser WHERE UserId=@ActorUserId AND IsActive=1;
  IF @ActorRole IS NULL THROW 51101,'Active actor required',1;

  IF @accion='list'
  BEGIN
    SELECT p.ProjectId,p.ProjectKey,p.Name,p.Description,p.Status,p.CreatedAt,p.UpdatedAt
    FROM dbo.AgentProject p
    WHERE (@ActorRole='Administrador' OR EXISTS (
      SELECT 1 FROM dbo.AgentProjectAccess a WHERE a.ProjectId=p.ProjectId AND a.UserId=@ActorUserId AND a.IsActive=1
    ))
    AND (@Status IS NULL OR p.Status=@Status)
    ORDER BY p.Name;
    RETURN;
  END;

  IF @accion='get'
  BEGIN
    SELECT p.ProjectId,p.ProjectKey,p.Name,p.Description,p.Status,p.CreatedAt,p.UpdatedAt
    FROM dbo.AgentProject p
    WHERE p.ProjectId=@ProjectId
      AND (@ActorRole='Administrador' OR EXISTS (
        SELECT 1 FROM dbo.AgentProjectAccess a WHERE a.ProjectId=p.ProjectId AND a.UserId=@ActorUserId AND a.IsActive=1
      ));
    RETURN;
  END;

  IF @ActorRole<>'Administrador' THROW 51102,'Administrator required',1;

  IF @accion='save'
  BEGIN
    IF NULLIF(LTRIM(RTRIM(@ProjectKey)),'') IS NULL OR NULLIF(LTRIM(RTRIM(@Name)),'') IS NULL
      THROW 51103,'Project key and name required',1;
    IF @Status IS NOT NULL AND @Status NOT IN ('Active','Archived')
      THROW 51103,'Invalid project status',1;
    IF EXISTS (SELECT 1 FROM dbo.AgentProject WHERE ProjectKey=UPPER(LTRIM(RTRIM(@ProjectKey))))
      THROW 51104,'Project key already exists',1;
    SET @ProjectId=COALESCE(@ProjectId,NEWID());
    BEGIN TRY
      BEGIN TRAN;
      INSERT dbo.AgentProject(ProjectId,ProjectKey,Name,Description,Status,CreatedBy)
      VALUES(@ProjectId,UPPER(LTRIM(RTRIM(@ProjectKey))),LTRIM(RTRIM(@Name)),@Description,COALESCE(@Status,'Active'),@ActorUserId);
      INSERT dbo.AuditLog(ActorUserId,TargetUserId,Action,Details)
      VALUES(@ActorUserId,NULL,'agent_hub.project.created',CONCAT('ProjectId=',CONVERT(nvarchar(36),@ProjectId)));
      COMMIT;
      SELECT ProjectId,ProjectKey,Name,Description,Status,CreatedAt,UpdatedAt FROM dbo.AgentProject WHERE ProjectId=@ProjectId;
    END TRY
    BEGIN CATCH
      IF XACT_STATE()<>0 ROLLBACK;
      THROW;
    END CATCH;
    RETURN;
  END;

  IF @accion='update'
  BEGIN
    IF @ProjectId IS NULL OR NULLIF(LTRIM(RTRIM(@Name)),'') IS NULL
      THROW 51103,'Project id and name required',1;
    IF @Status IS NOT NULL AND @Status NOT IN ('Active','Archived')
      THROW 51103,'Invalid project status',1;
    BEGIN TRY
      BEGIN TRAN;
      UPDATE dbo.AgentProject
      SET Name=LTRIM(RTRIM(@Name)),Description=@Description,
          Status=COALESCE(@Status,Status),UpdatedAt=SYSUTCDATETIME()
      WHERE ProjectId=@ProjectId;
      IF @@ROWCOUNT=0 THROW 51105,'Project not found',1;
      INSERT dbo.AuditLog(ActorUserId,TargetUserId,Action,Details)
      VALUES(@ActorUserId,NULL,'agent_hub.project.updated',CONCAT('ProjectId=',CONVERT(nvarchar(36),@ProjectId)));
      COMMIT;
      SELECT ProjectId,ProjectKey,Name,Description,Status,CreatedAt,UpdatedAt FROM dbo.AgentProject WHERE ProjectId=@ProjectId;
    END TRY
    BEGIN CATCH
      IF XACT_STATE()<>0 ROLLBACK;
      THROW;
    END CATCH;
    RETURN;
  END;

  IF @accion='assign_user' OR @accion='revoke_user'
  BEGIN
    IF @ProjectId IS NULL OR @TargetUserId IS NULL THROW 51103,'Project and target user required',1;
    BEGIN TRY
      BEGIN TRAN;
      IF NOT EXISTS (SELECT 1 FROM dbo.AgentProject WITH (UPDLOCK,HOLDLOCK) WHERE ProjectId=@ProjectId)
        THROW 51105,'Project not found',1;
      IF NOT EXISTS (SELECT 1 FROM dbo.AppUser WHERE UserId=@TargetUserId AND IsActive=1)
        THROW 51106,'Active target user required',1;
      IF @accion='assign_user'
      BEGIN
        UPDATE dbo.AgentProjectAccess
        SET IsActive=1,GrantedBy=@ActorUserId,GrantedAt=SYSUTCDATETIME(),UpdatedAt=SYSUTCDATETIME()
        WHERE ProjectId=@ProjectId AND UserId=@TargetUserId;
        IF @@ROWCOUNT=0
          INSERT dbo.AgentProjectAccess(ProjectId,UserId,IsActive,GrantedBy)
          VALUES(@ProjectId,@TargetUserId,1,@ActorUserId);
      END
      ELSE
      BEGIN
        UPDATE dbo.AgentProjectAccess SET IsActive=0,UpdatedAt=SYSUTCDATETIME()
        WHERE ProjectId=@ProjectId AND UserId=@TargetUserId;
      END;
      INSERT dbo.AuditLog(ActorUserId,TargetUserId,Action,Details)
      VALUES(@ActorUserId,@TargetUserId,CONCAT('agent_hub.project.',@accion),CONCAT('ProjectId=',CONVERT(nvarchar(36),@ProjectId)));
      COMMIT;
      SELECT ProjectId,UserId,IsActive,GrantedBy,GrantedAt,UpdatedAt
      FROM dbo.AgentProjectAccess WHERE ProjectId=@ProjectId AND UserId=@TargetUserId;
    END TRY
    BEGIN CATCH
      IF XACT_STATE()<>0 ROLLBACK;
      THROW;
    END CATCH;
    RETURN;
  END;

  THROW 51107,'Unknown AgentProject action',1;
END;
GO
/* Initial project registration is safe to repeat and does not overwrite user edits. */
IF NOT EXISTS (SELECT 1 FROM dbo.AgentProject WHERE ProjectKey='AI_MARKETING_MANAGER')
BEGIN
  DECLARE @BootstrapUserId uniqueidentifier;
  SELECT TOP(1) @BootstrapUserId=UserId FROM dbo.AppUser WHERE Role='Administrador' AND IsActive=1 ORDER BY CreatedAt,UserId;
  IF @BootstrapUserId IS NOT NULL
    INSERT dbo.AgentProject(ProjectId,ProjectKey,Name,Description,Status,CreatedBy)
    VALUES(NEWID(),'AI_MARKETING_MANAGER','AI Marketing Manager','Plataforma de gestión de marketing con inteligencia artificial.','Active',@BootstrapUserId);
END;
GO
