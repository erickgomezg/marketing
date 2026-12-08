import { randomInt } from 'node:crypto';

const PASSWORD_LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const PASSWORD_DIGITS = '0123456789';
const PASSWORD_ALPHABET = PASSWORD_LETTERS + PASSWORD_DIGITS;
const generatePublicSlug = () => String(randomInt(1, 10)) + Array.from({ length: 12 }, () => String(randomInt(0, 10))).join('');
const generatePassword = () => {
  const characters = [
    PASSWORD_LETTERS[randomInt(PASSWORD_LETTERS.length)],
    PASSWORD_DIGITS[randomInt(PASSWORD_DIGITS.length)],
    ...Array.from({ length: 8 }, () => PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)]),
  ];
  for (let index = characters.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1);
    [characters[index], characters[swapIndex]] = [characters[swapIndex], characters[index]];
  }
  return characters.join('');
};

const validDate = (value) => {
  if (value == null) return true;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

export class PhotobookAdministrationService {
  constructor({ repository, passwordHasher }) {
    this.repository = repository;
    this.passwordHasher = passwordHasher;
  }

  async createSession(actorUserId, input = {}) {
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    const descriptionText = input.description == null ? '' : String(input.description).trim();
    const description = descriptionText || null;
    if (!title || title.length > 180 || (description && description.length > 2000) || !validDate(input.eventDate)) {
      throw Object.assign(new Error('Invalid session data'), { code: 'INVALID_PHOTOBOOK_SESSION' });
    }
    const password = generatePassword();
    const passwordHash = await this.passwordHasher.hash(password);
    let created;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        created = await this.repository.createSession({
          actorUserId, title, description, eventDate: input.eventDate || null,
          publicSlug: generatePublicSlug(), passwordHash,
        });
        break;
      } catch (error) {
        if (error.code !== '23505' || attempt === 2) throw error;
      }
    }
    if (!created?.session || !created?.access_id || !/^\d{13}$/.test(created.public_slug || '')) {
      throw Object.assign(new Error('Photobook session could not be created'), { code: 'PHOTOBOOK_CREATE_FAILED' });
    }
    return {
      session: { ...this.mapSession(created.session), publicSlug: created.public_slug },
      credentials: { publicSlug: created.public_slug, password },
    };
  }

  async listSessions(actorUserId) {
    const [sessions, accessRows] = await Promise.all([
      this.repository.listSessions(actorUserId),
      this.repository.listAccess(actorUserId),
    ]);
    const accessBySession = new Map(accessRows.map((access) => [access.session_id, access]));
    return sessions.map((session) => ({
      ...this.mapSession(session),
      access: this.mapAccess(accessBySession.get(session.session_id)),
    }));
  }

  async updateSession(actorUserId, sessionId, input = {}) {
    const title = input.title === undefined ? null : String(input.title).trim();
    const description = input.description === undefined ? null : String(input.description).trim();
    const eventDate = input.eventDate === undefined ? null : input.eventDate;
    const status = input.status === undefined ? null : input.status;
    if ((title !== null && (!title || title.length > 180)) ||
        (description !== null && description.length > 2000) ||
        !validDate(eventDate) || (status !== null && !['Draft', 'Active'].includes(status))) {
      throw Object.assign(new Error('Invalid session data'), { code: 'INVALID_PHOTOBOOK_SESSION' });
    }
    const updated = await this.repository.updateSession({
      actorUserId, sessionId, title, description, eventDate, status,
      clearDescription: input.clearDescription === true,
      clearEventDate: input.clearEventDate === true,
    });
    if (!updated) throw Object.assign(new Error('Session not found'), { code: 'PHOTOBOOK_NOT_FOUND' });
    return this.mapSession(updated);
  }

  async archiveSession(actorUserId, sessionId) {
    const archived = await this.repository.archiveSession(actorUserId, sessionId);
    if (!archived) throw Object.assign(new Error('Session not found'), { code: 'PHOTOBOOK_NOT_FOUND' });
    return this.mapSession(archived);
  }

  async regenerateCredentials(actorUserId, sessionId) {
    const access = (await this.repository.listAccess(actorUserId, sessionId))[0];
    if (!access || access.revoked_at) throw Object.assign(new Error('Access not found'), { code: 'PHOTOBOOK_NOT_FOUND' });
    const password = generatePassword();
    const passwordHash = await this.passwordHasher.hash(password);
    const regenerated = await this.repository.regenerateAccess({
      actorUserId, accessId: access.access_id, sessionId, passwordHash, expiresAt: access.expires_at || null,
    });
    if (!regenerated) throw Object.assign(new Error('Access cannot be regenerated'), { code: 'PHOTOBOOK_NOT_FOUND' });
    return { publicSlug: access.public_slug, password };
  }

  mapSession(session) {
    return {
      sessionId: session.session_id,
      title: session.title,
      description: session.description,
      eventDate: session.event_date,
      status: session.status,
      coverPhotoId: session.cover_photo_id || null,
      createdAt: session.created_at,
      updatedAt: session.updated_at,
    };
  }

  mapAccess(access) {
    if (!access) return null;
    return {
      publicSlug: access.public_slug,
      credentialVersion: access.credential_version,
      expiresAt: access.expires_at,
      revokedAt: access.revoked_at,
      createdAt: access.created_at,
    };
  }
}
