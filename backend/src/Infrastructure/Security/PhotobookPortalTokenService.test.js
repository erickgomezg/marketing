import test from 'node:test';
import assert from 'node:assert/strict';
import { PhotobookPortalTokenService } from './PhotobookPortalTokenService.js';

const accessId = 'f4c6ac52-8d4a-4b40-a621-52ac4eb2d6ad';
const sessionId = '1b3f0c89-4e8d-4d41-9a54-cd25b7c6b5ad';
const publicSlug = '1234567890123';

test('portal token validates signature, issuer, audience and claims', () => {
  process.env.AUTH_JWT_SECRET = 'test-secret-with-more-than-thirty-two-characters';
  const service = new PhotobookPortalTokenService();
  const token = service.issue({ accessId, sessionId, version: 2, publicSlug });
  assert.deepEqual(service.verify(token), { accessId, sessionId, version: 2, publicSlug });
  const [header, payload, signature] = token.split('.');
  const changedSignature = `${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`;
  const tampered = `${header}.${payload}.${changedSignature}`;
  assert.equal(service.verify(tampered), null);
});

test('portal token refuses to issue when the signing secret is unavailable', () => {
  const original = process.env.AUTH_JWT_SECRET;
  delete process.env.AUTH_JWT_SECRET;
  try {
    const service = new PhotobookPortalTokenService();
    assert.throws(() => service.issue({ accessId, sessionId, version: 1, publicSlug }), { status: 503 });
  } finally {
    if (original !== undefined) process.env.AUTH_JWT_SECRET = original;
  }
});
