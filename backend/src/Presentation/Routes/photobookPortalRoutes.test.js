import test from 'node:test';
import assert from 'node:assert/strict';
import { createPhotobookPortalRoutes } from './photobookPortalRoutes.js';

const publicSlug = '1234567890123';
const claims = {
  accessId: '11111111-1111-4111-8111-111111111111',
  sessionId: '22222222-2222-4222-8222-222222222222',
  version: 1,
  publicSlug,
};

test('gallery photo route passes portal claims and photoId as separate arguments', async () => {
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
    item.route?.path === '/:publicSlug/gallery/photos/:photoId' && item.route.methods.get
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
    params: { publicSlug, photoId },
    photobookClaims: claims,
  }, response);
  assert.deepEqual(calls, [[claims, photoId]]);
  assert.equal(response.headers['Cache-Control'], 'no-store');
  assert.equal(response.body.photoId, photoId);
});

test('login route accepts only the slug-scoped password and sets a path-scoped HttpOnly cookie', async () => {
  const calls = [];
  const router = createPhotobookPortalRoutes({
    service: {
      async login(...args) { calls.push(args); return { token: 'signed-token', expiresIn: 900 }; },
    },
    tokenService: { verify: () => claims },
  });
  const layer = router.stack.find((item) =>
    item.route?.path === '/:publicSlug/login' && item.route.methods.post
  );
  assert.ok(layer, 'public link login route should exist');
  const handler = layer.route.stack.find((item) => item.method === 'post').handle;
  const response = {
    headers: {},
    set(name, value) { this.headers[name] = value; return this; },
    cookie(name, value, options) { this.cookieData = { name, value, options }; return this; },
    json(value) { this.body = value; return this; },
    status(value) { this.statusCode = value; return this; },
  };
  await handler({ params: { publicSlug }, body: { password: 'abc123def4' } }, response);
  assert.deepEqual(calls, [[publicSlug, 'abc123def4']]);
  assert.equal(response.cookieData.name, 'photobook_access_v2');
  assert.equal(response.cookieData.options.httpOnly, true);
  assert.equal(response.cookieData.options.secure, true);
  assert.equal(response.cookieData.options.path, `/api/photobook/public/${publicSlug}`);
});

test('login route rejects a malformed public slug before checking a password', async () => {
  let called = false;
  const router = createPhotobookPortalRoutes({
    service: { async login() { called = true; } },
    tokenService: { verify: () => claims },
  });
  const layer = router.stack.find((item) =>
    item.route?.path === '/:publicSlug/login' && item.route.methods.post
  );
  const handler = layer.route.stack.find((item) => item.method === 'post').handle;
  const response = {
    status(value) { this.statusCode = value; return this; },
    json(value) { this.body = value; return this; },
  };
  await handler({ params: { publicSlug: 'not-a-number' }, body: { password: 'abc123def4' } }, response);
  assert.equal(response.statusCode, 404);
  assert.equal(called, false);
});

test('public cover endpoint is available before portal authentication', async () => {
  const router = createPhotobookPortalRoutes({
    service: { async getPublicCover(slug) { return { title: 'Session', coverPhoto: null, slug }; } },
    tokenService: { verify: () => null },
  });
  const layer = router.stack.find((item) => item.route?.path === '/:publicSlug/cover' && item.route.methods.get);
  assert.ok(layer, 'public cover route should exist');
  const handler = layer.route.stack.find((item) => item.method === 'get').handle;
  const response = { headers: {}, set(name, value) { this.headers[name] = value; return this; }, json(value) { this.body = value; return this; }, status(value) { this.statusCode = value; return this; } };
  await handler({ params: { publicSlug } }, response);
  assert.equal(response.statusCode, undefined);
  assert.equal(response.headers['Cache-Control'], 'no-store');
  assert.equal(response.body.title, 'Session');
});
