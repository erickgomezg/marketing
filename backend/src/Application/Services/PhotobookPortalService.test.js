import test from 'node:test';
import assert from 'node:assert/strict';
import { PhotobookPortalService } from './PhotobookPortalService.js';

function harness(access = null) {
  const calls = [];
  const repository = {
    async lookupAccess(username) { calls.push(['lookupAccess', username]); return access; },
    async loginFailure(username) { calls.push(['loginFailure', username]); },
    async loginSuccess(id) { calls.push(['loginSuccess', id]); },
    async listGallery() { return []; },
    async getPublicCover() { return { title: 'Sample', description: 'Celebrando la Patria', object_key: 'cover.jpg', original_filename: 'cover.jpg', content_type: 'image/jpeg' }; },
  };
  const passwordHasher = {
    async verify(hash, password) { calls.push(['verify', hash, password]); return password === 'abc123def4'; },
    async hash(password) { calls.push(['dummy-hash', password]); return 'argon2id-dummy'; },
  };
  const tokenService = {
    issue(claims) { calls.push(['issue', claims]); return 'signed-portal-token'; },
    lifetimeSeconds() { return 900; },
  };
  const storage = { async presignedGet(key) { return `https://example.test/${key}`; } };
  return { service: new PhotobookPortalService({ repository, passwordHasher, tokenService, storage }), calls };
}

test('portal login issues a short-lived token after password verification', async () => {
  const access = { access_id: 'access-1', session_id: 'session-1', public_slug: '1234567890123', credential_version: 3, password_hash: 'argon2id$hash' };
  const { service, calls } = harness(access);
  const result = await service.login('1234567890123', 'abc123def4');
  assert.equal(result.token, 'signed-portal-token');
  assert.equal(result.expiresIn, 900);
  assert.equal(calls.find(([name]) => name === 'issue')[1].publicSlug, '1234567890123');
  assert.equal(calls.some(([name]) => name === 'loginSuccess'), true);
});

test('invalid portal credentials return one generic error and record failure', async () => {
  const { service, calls } = harness(null);
  await assert.rejects(service.login('1234567890123', 'badpass0000'), { code: 'PHOTOBOOK_INVALID_CREDENTIALS' });
  assert.equal(calls.some(([name]) => name === 'dummy-hash'), true);
  assert.equal(calls.some(([name]) => name === 'loginFailure'), true);
});

test('public cover lookup returns title, description and a short-lived signed cover URL', async () => {
  const { service } = harness(null);
  const result = await service.getPublicCover('1234567890123');
  assert.equal(result.title, 'Sample');
  assert.equal(result.description, 'Celebrando la Patria');
  assert.equal(result.coverPhoto.filename, 'cover.jpg');
  assert.equal(result.coverPhoto.url, 'https://example.test/cover.jpg');
});
