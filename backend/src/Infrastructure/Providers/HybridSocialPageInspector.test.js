import test from 'node:test';
import assert from 'node:assert/strict';
import { HybridSocialPageInspector } from './HybridSocialPageInspector.js';

test('uses static capture when it already exposes useful metadata', async () => {
  let dynamicCalls = 0;
  const inspector = new HybridSocialPageInspector({
    staticInspector: {
      async inspect() {
        return { status: 'captured', metadata: { title: 'Public page' } };
      },
    },
    dynamicInspector: {
      async inspect() { dynamicCalls += 1; return { status: 'captured' }; },
    },
  });

  const result = await inspector.inspect({ url: 'https://www.facebook.com/example', platform: 'facebook' });
  assert.equal(result.metadata.title, 'Public page');
  assert.equal(dynamicCalls, 0);
});

test('uses Playwright when static HTML has no useful metadata', async () => {
  const calls = [];
  const inspector = new HybridSocialPageInspector({
    staticInspector: {
      async inspect() {
        return { status: 'captured', httpStatus: 200, htmlBytes: 120, metadata: {} };
      },
    },
    dynamicInspector: {
      async inspect(input) { calls.push(input); return { status: 'captured', metadata: { title: 'Rendered title' } }; },
    },
  });

  const input = { url: 'https://www.instagram.com/example/', platform: 'instagram' };
  const result = await inspector.inspect(input);
  assert.equal(result.metadata.title, 'Rendered title');
  assert.equal(result.captureStrategy, 'playwright_fallback');
  assert.equal(result.staticAttempt.httpStatus, 200);
  assert.deepEqual(calls, [input]);
});

test('does not use Playwright after a robots or access skip', async () => {
  let dynamicCalls = 0;
  const inspector = new HybridSocialPageInspector({
    staticInspector: {
      async inspect() {
        return { status: 'skipped', reason: 'ROBOTS_TXT_DISALLOWS_OR_UNAVAILABLE' };
      },
    },
    dynamicInspector: {
      async inspect() { dynamicCalls += 1; return { status: 'captured' }; },
    },
  });

  const result = await inspector.inspect({ url: 'https://www.facebook.com/example', platform: 'facebook' });
  assert.equal(result.status, 'skipped');
  assert.equal(dynamicCalls, 0);
});

test('rejects invalid and non-social URLs before launching Crawlee', async () => {
  const { PlaywrightSocialPageInspector } = await import('./PlaywrightSocialPageInspector.js');
  const inspector = new PlaywrightSocialPageInspector();

  assert.deepEqual(await inspector.inspect({ url: 'not-a-url', platform: 'facebook' }), {
    status: 'rejected',
    reason: 'INVALID_URL',
  });
  assert.deepEqual(await inspector.inspect({ url: 'https://example.com/', platform: 'facebook' }), {
    status: 'rejected',
    reason: 'HOST_NOT_ALLOWED',
  });
});
