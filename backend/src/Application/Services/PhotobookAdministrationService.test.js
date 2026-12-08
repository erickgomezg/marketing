import test from 'node:test';
import assert from 'node:assert/strict';
import { PhotobookAdministrationService } from './PhotobookAdministrationService.js';

const sampleSession = {
  session_id: 'f4c6ac52-8d4a-4b40-a621-52ac4eb2d6ad',
  title: 'Boda Ana y Luis',
  description: null,
  event_date: null,
  status: 'Draft',
  created_at: '2026-12-07T12:00:00.000Z',
  updated_at: '2026-12-07T12:00:00.000Z',
};

function createHarness() {
  const calls = [];
  const repository = {
    async createSession(values) {
      calls.push(['createSession', values]);
      return { session: sampleSession, access_id: 'access-1', public_slug: values.publicSlug };
    },
    async listSessions() { return [sampleSession]; },
    async listAccess() {
      return [{ access_id: 'access-1', session_id: sampleSession.session_id, username: 'legacy_pb_example', public_slug: '1234567890123', password_hash: 'must-not-leak', credential_version: 1 }];
    },
    async updateSession(values) { calls.push(['updateSession', values]); return { ...sampleSession, title: values.title || sampleSession.title }; },
    async archiveSession() { return { ...sampleSession, status: 'Archived' }; },
    async regenerateAccess(values) { calls.push(['regenerateAccess', values]); return { public_slug: '1234567890123' }; },
  };
  const passwordHasher = { async hash(value) { calls.push(['hash', value]); return 'argon2id$test-hash-value-that-is-long-enough'; } };
  return { service: new PhotobookAdministrationService({ repository, passwordHasher }), calls };
}

test('create generates a one-time password and persists only its hash', async () => {
  const { service, calls } = createHarness();
  const result = await service.createSession('admin-1', { title: ' Boda Ana y Luis ' });
  assert.equal(result.session.title, sampleSession.title);
  assert.match(result.credentials.publicSlug, /^\d{13}$/);
  assert.match(result.credentials.password, /^[a-z0-9]{10}$/);
  assert.match(result.credentials.password, /[a-z]/);
  assert.match(result.credentials.password, /[0-9]/);
  assert.equal(calls.find(([name]) => name === 'createSession')[1].publicSlug, result.credentials.publicSlug);
  assert.equal(calls.find(([name]) => name === 'createSession')[1].passwordHash, 'argon2id$test-hash-value-that-is-long-enough');
  assert.notEqual(calls.find(([name]) => name === 'createSession')[1].passwordHash, result.credentials.password);
});

test('list never exposes password hashes', async () => {
  const { service } = createHarness();
  const [session] = await service.listSessions('admin-1');
  assert.equal(session.access.publicSlug, '1234567890123');
  assert.equal(Object.hasOwn(session.access, 'password_hash'), false);
});

test('create rejects invalid titles and event dates before persistence', async () => {
  const { service, calls } = createHarness();
  await assert.rejects(service.createSession('admin-1', { title: '   ' }), { code: 'INVALID_PHOTOBOOK_SESSION' });
  await assert.rejects(service.createSession('admin-1', { title: 'Valid', eventDate: '07-12-2026' }), { code: 'INVALID_PHOTOBOOK_SESSION' });
  assert.equal(calls.some(([name]) => name === 'createSession'), false);
});

test('regenerate returns the new password once and preserves public link', async () => {
  const { service, calls } = createHarness();
  const result = await service.regenerateCredentials('admin-1', sampleSession.session_id);
  assert.equal(result.publicSlug, '1234567890123');
  assert.match(result.password, /^[a-z0-9]{10}$/);
  assert.match(result.password, /[a-z]/);
  assert.match(result.password, /[0-9]/);
  assert.equal(calls.some(([name]) => name === 'regenerateAccess'), true);
});
