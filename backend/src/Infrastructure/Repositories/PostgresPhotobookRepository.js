import { executeFunction } from '../Database/Connection/postgres.js';

const first = (result) => result.recordset?.[0] || null;

export class PostgresPhotobookRepository {
  async createSession(values) {
    return first(await executeFunction('usp_photobook_session', [
      'create', values.actorUserId, null, values.title, values.description,
      values.eventDate, null, values.publicSlug, values.passwordHash, false, false,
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
      null, values.passwordHash, values.expiresAt, null, 900, 5,
    ]));
  }
  async lookupAccess(publicSlug) {
    return first(await executeFunction('usp_photobook_access', [
      'authenticate_lookup', null, null, null, publicSlug, null, null, null, 900, 5,
    ]));
  }

  async loginFailure(publicSlug) {
    await executeFunction('usp_photobook_access', [
      'login_failure', null, null, null, publicSlug, null, null, null, 900, 5,
    ]);
  }

  async loginSuccess(accessId) {
    await executeFunction('usp_photobook_access', [
      'login_success', null, accessId, null, null, null, null, null, 900, 5,
    ]);
  }

  async createPhoto(values) {
    return first(await executeFunction('usp_photobook_photo', [
      'create', values.actorUserId, null, values.sessionId, values.objectKey,
      values.originalFilename, values.contentType, values.sizeBytes, null, null, 0,
    ]));
  }

  async listPhotos(actorUserId, sessionId) {
    return (await executeFunction('usp_photobook_photo', [
      'list', actorUserId, null, sessionId, null, null, null, null, null, null, 0,
    ])).recordset;
  }

  async reorderPhotos({ actorUserId, sessionId, photoIds }) {
    return first(await executeFunction('usp_photobook_photo_order', [
      'reorder', actorUserId, sessionId, photoIds,
    ]));
  }

  async deletePhoto(actorUserId, photoId) {
    return first(await executeFunction('usp_photobook_photo', [
      'delete', actorUserId, photoId, null, null, null, null, null, null, null, 0,
    ]));
  }

  async setCoverPhoto({ actorUserId, sessionId, photoId }) {
    return first(await executeFunction('usp_photobook_cover', [photoId ? 'set' : 'clear', actorUserId, sessionId, photoId, null]));
  }
  async getPublicCover(publicSlug) {
    return first(await executeFunction('usp_photobook_cover', ['public_get', null, null, null, publicSlug]));
  }
  async listGallery(claims) {
    return (await executeFunction('usp_photobook_gallery', [
      'list', claims.accessId, claims.sessionId, claims.version, null,
    ])).recordset;
  }

  async getGalleryPhoto(claims) {
    return first(await executeFunction('usp_photobook_gallery', [
      'photo', claims.accessId, claims.sessionId, claims.version, claims.photoId,
    ]));
  }
}
