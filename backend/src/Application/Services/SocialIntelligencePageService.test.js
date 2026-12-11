import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSocialPageUrl, SocialIntelligencePageService } from './SocialIntelligencePageService.js';

test('detects and canonicalizes Facebook page URLs', () => {
  const page = parseSocialPageUrl('https://m.facebook.com/JLCreativeStudio/?mibextid=abc');
  assert.equal(page.platform, 'facebook');
  assert.equal(page.canonicalUrl, 'https://www.facebook.com/JLCreativeStudio');
});

test('accepts URLs without a scheme and canonicalizes Facebook named-page paths', () => {
  const page = parseSocialPageUrl('www.facebook.com/pages/Example-Page/123456789');
  assert.equal(page.handle, 'Example-Page');
  assert.equal(page.canonicalUrl, 'https://www.facebook.com/pages/Example-Page/123456789');
});

test('detects and canonicalizes Instagram profiles', () => {
  const page = parseSocialPageUrl('https://www.instagram.com/brand.name/?igsh=123');
  assert.equal(page.platform, 'instagram');
  assert.equal(page.canonicalUrl, 'https://www.instagram.com/brand.name/');
});

test('extracts TikTok profile from a video URL', () => {
  const page = parseSocialPageUrl('https://www.tiktok.com/@brand/video/123456');
  assert.equal(page.platform, 'tiktok');
  assert.equal(page.canonicalUrl, 'https://www.tiktok.com/@brand');
});

test('rejects unsupported hosts and non-profile paths', () => {
  assert.throws(() => parseSocialPageUrl('https://example.com/brand'), { code: 'PLATFORM_NOT_SUPPORTED' });
  assert.throws(() => parseSocialPageUrl('https://www.instagram.com/explore/'), { code: 'PAGE_URL_INVALID' });
});

test('bulk registration isolates invalid URLs and repeated URLs', async () => {
  const calls = [];
  const service = new SocialIntelligencePageService({
    repository: { async registerPage(input) { calls.push(input); return { status: 'registered', pageId: 'page-1' }; } },
  });
  const result = await service.registerBulk({
    userId: 'user-1', businessId: 'business-1', pageType: 'client', captureIntervalMinutes: 1440,
    urls: ['https://instagram.com/brand/', 'https://instagram.com/brand?x=1', 'https://invalid.example/x'],
  });
  assert.equal(result.registered, 1);
  assert.equal(result.duplicates, 1);
  assert.equal(result.rejected, 1);
  assert.equal(calls.length, 1);
});

test('a failed registration does not suppress a repeated URL in the same batch', async () => {
  let attempts = 0;
  const service = new SocialIntelligencePageService({
    repository: {
      async registerPage() {
        attempts += 1;
        if (attempts === 1) throw new Error('temporary database failure');
        return { status: 'registered', pageId: 'page-2' };
      },
    },
  });
  const result = await service.registerBulk({
    userId: 'user-1',
    businessId: 'business-1',
    pageType: 'competitor',
    captureIntervalMinutes: 1440,
    urls: ['https://instagram.com/brand/', 'https://instagram.com/brand/'],
  });
  assert.equal(result.rejected, 1);
  assert.equal(result.registered, 1);
  assert.equal(result.duplicates, 0);
  assert.equal(attempts, 2);
});
