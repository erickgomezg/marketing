import { executeFunction } from '../Database/Connection/postgres.js';

const first = (result) => result.recordset?.[0] || null;

export class PostgresPhotobookRepository {
  async createSession(values) {
    return first(await executeFunction('usp_photobook_session', [
      'create', values.actorUserId, null, values.title, values.description,
      values.eventDate, null, values.username, values.passwordHash, false, false,
    ]));
  }

  async listSessions(actorUserId) {
    return (await executeFunction('usp_photobook_session', [
      'list', actorUserId, null, null, null, null, null, null, null, false, false,
    ])).recordset;
  }

  async listAccess(actorUserId, sessionId = null) {
    return (await executeFunction('usp_photobook_access', [
      'list', actorUserId, null, sessionId, null, null, null, null, null, null,
    ])).recordset;
  }

  async updateSession(values) {
    return first(await executeFunction('usp_photobook_session', [
      'update', values.actorUserId, values.sessionId, values.title,
      values.description, values.eventDate, values.status, null, null,
      values.clearDescription, values.clearEventDate,
    ]));
  }

  async archiveSession(actorUserId, sessionId) {
    return first(await executeFunction('usp_photobook_session', [
      'archive', actorUserId, sessionId, null, null, null, null, null, null, false, false,
    ]));
  }

  async regenerateAccess(values) {
    return first(await executeFunction('usp_photobook_access', [
      'regenerate', values.actorUserId, values.accessId, values.sessionId,
      null, values.passwordHash, null, null, 900, 5,
    ]));
  }
}
