import test from 'node:test';
import assert from 'node:assert/strict';
import { createPhotobookPortalRoutes } from './photobookPortalRoutes.js';

test('gallery photo route passes portal claims and photoId as separate arguments', async () => {
  const claims = {
    accessId: '11111111-1111-4111-8111-111111111111',
    sessionId: '22222222-2222-4222-8222-222222222222',
    version: 1,
  };
  const photoId = '33333333-3333-4333-8333-333333333333';
  const calls = [];
  const service = {
    async getGalleryPhoto(...args) {
      calls.push(args);
      return { photoId, filename: 'photo.jpg' };
    },
  };
  const router = createPhotobookPortalRoutes({
    service,
    tokenService: { verify: () => claims },
  });
  const layer = router.stack.find((item) =>
    item.route?.path === '/gallery/photos/:photoId' && item.route.methods.get
  );
  assert.ok(layer, 'gallery photo GET route should exist');
  const handler = layer.route.stack.find((item) => item.method === 'get').handle;
  const response = {
    headers: {},
    set(name, value) { this.headers[name] = value; return this; },
    json(value) { this.body = value; return this; },
    status(value) { this.statusCode = value; return this; },
  };
  await handler({
    params: { photoId },
    photobookClaims: claims,
  }, response);
  assert.deepEqual(calls, [[claims, photoId]]);
  assert.equal(response.headers['Cache-Control'], 'no-store');
  assert.equal(response.body.photoId, photoId);
});
