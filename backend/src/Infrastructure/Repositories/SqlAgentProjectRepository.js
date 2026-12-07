import sql from 'mssql';
import { getPool } from '../Database/Connection/sqlServer.js';

export class SqlAgentProjectRepository {
  async manage(action, values = {}) {
    const pool = await getPool();
    const request = pool.request()
      .input('accion', sql.NVarChar(20), action)
      .input('ActorUserId', sql.UniqueIdentifier, values.actorUserId)
      .input('ProjectId', sql.UniqueIdentifier, values.projectId || null)
      .input('ProjectKey', sql.NVarChar(80), values.projectKey || null)
      .input('Name', sql.NVarChar(160), values.name || null)
      .input('Description', sql.NVarChar(1000), values.description ?? null)
      .input('Status', sql.NVarChar(20), values.status || null)
      .input('TargetUserId', sql.UniqueIdentifier, values.targetUserId || null);
    return request.execute('dbo.usp_AgentProject');
  }
}
