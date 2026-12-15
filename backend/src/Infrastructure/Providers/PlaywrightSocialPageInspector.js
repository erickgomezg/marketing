import { PlaywrightCrawler, MemoryStorageBackend } from 'crawlee';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { detectLoginRequired } from './detectSocialLoginWall.js';

const ALLOWED_HOSTS = new Set([
  'facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.com', 'www.fb.com',
  'instagram.com', 'www.instagram.com',
  'tiktok.com', 'www.tiktok.com', 'm.tiktok.com',
]);
const USER_AGENT = 'JLStudioSocialIntelligence/1.0 (+public-page-metadata; contact: support@jlcreativestudio.agency)';
const MAX_HTML_BYTES = 1_000_000;
const MAX_HTML_PREVIEW = 50_000;
const RENDER_WAIT_MS = 1200;

function isPublicAddress(address) {
  if (isIP(address) === 4) {
    const [a, b, c] = address.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224
      || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168)
      || (a === 192 && b === 0)
      || (a === 198 && (b === 18 || b === 19 || b === 51))
      || (a === 203 && b === 0)
      || (a === 255 && b === 255)
      || (a === 192 && b === 0 && c === 2)
      || (a === 198 && b === 51 && c === 100)
      || (a === 203 && b === 0 && c === 113));
  }
  if (isIP(address) === 6) {
    const value = address.toLowerCase();
    return !(value === '::' || value === '::1'
      || value.startsWith('fc') || value.startsWith('fd')
      || value.startsWith('fe8') || value.startsWith('fe9')
      || value.startsWith('fea') || value.startsWith('feb')
      || value.startsWith('::ffff:127.')
      || value.startsWith('::ffff:10.')
      || value.startsWith('::ffff:192.168.'));
  }
  return false;
}

async function resolvePublicHost(hostname, cache) {
  if (!cache.has(hostname)) {
    cache.set(hostname, lookup(hostname, { all: true, verbatim: true })
      .then((addresses) => addresses.length > 0 && addresses.every(({ address }) => isPublicAddress(address)))
      .catch(() => false));
  }
  return cache.get(hostname);
}

async function readMeta(page, selector) {
  return page.locator(selector).first().getAttribute('content').catch(() => null);
}

export class PlaywrightSocialPageInspector {
  async inspect({ url, platform }) {
    let parsed;
    try { parsed = new URL(url); } catch { return { status: 'rejected', reason: 'INVALID_URL' }; }
    if (parsed.protocol !== 'https:' || !ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())
      || parsed.username || parsed.password) {
      return { status: 'rejected', reason: 'HOST_NOT_ALLOWED' };
    }

    const dnsCache = new Map();
    if (!await resolvePublicHost(parsed.hostname, dnsCache)) {
      return { status: 'rejected', reason: 'NON_PUBLIC_DESTINATION' };
    }

    let result = null;
    const crawler = new PlaywrightCrawler({
      storageBackend: new MemoryStorageBackend(),
      maxRequestsPerCrawl: 1,
      maxConcurrency: 1,
      maxRequestRetries: 0,
      requestHandlerTimeoutSecs: 35,
      navigationTimeoutSecs: 25,
      respectRobotsTxtFile: true,
      launchContext: {
        userAgent: USER_AGENT,
        launchOptions: { headless: true },
      },
      preNavigationHooks: [async ({ page }) => {
        await page.route('**/*', async (route) => {
          let target;
          try { target = new URL(route.request().url()); } catch { await route.abort(); return; }
          const allowed = target.protocol === 'https:'
            && ALLOWED_HOSTS.has(target.hostname.toLowerCase())
            && await resolvePublicHost(target.hostname, dnsCache);
          if (!allowed) { await route.abort(); return; }
          await route.continue();
        });
      }],
      onSkippedRequest({ request, reason }) {
        result = {
          status: 'skipped',
          requestedUrl: request.url,
          reason: reason === 'robotsTxt' ? 'ROBOTS_TXT_DISALLOWS_OR_UNAVAILABLE' : 'CRAWLEE_SKIPPED_REQUEST',
          skipReason: reason,
        };
      },
      async requestHandler({ request, page, response }) {
        const finalUrl = page.url() || request.url;
        let final;
        try { final = new URL(finalUrl); } catch { result = { status: 'rejected', reason: 'INVALID_FINAL_URL' }; return; }
        if (final.protocol !== 'https:' || !ALLOWED_HOSTS.has(final.hostname.toLowerCase())
          || !await resolvePublicHost(final.hostname, dnsCache)) {
          result = { status: 'rejected', reason: 'REDIRECT_HOST_NOT_ALLOWED' };
          return;
        }

        await page.waitForTimeout(RENDER_WAIT_MS);
        const html = await page.content();
        const title = await page.title().catch(() => '');
        if (detectLoginRequired({ url: finalUrl, title, html })) {
          result = {
            status: 'login_required',
            reason: 'LOGIN_REQUIRED',
            requestedUrl: request.url,
            finalUrl,
            httpStatus: response?.status() ?? null,
            inspectedAt: new Date().toISOString(),
          };
          return;
        }
        const htmlBytes = Buffer.byteLength(html, 'utf8');
        if (htmlBytes > MAX_HTML_BYTES) {
          result = { status: 'rejected', reason: 'HTML_TOO_LARGE', httpStatus: response?.status() ?? null };
          return;
        }

        const metadata = {
          title: title || null,
          ogTitle: await readMeta(page, 'meta[property="og:title"]'),
          description: await readMeta(page, 'meta[property="og:description"],meta[name="description"]'),
          ogType: await readMeta(page, 'meta[property="og:type"]'),
          ogUrl: await readMeta(page, 'meta[property="og:url"]'),
          ogImage: await readMeta(page, 'meta[property="og:image"]'),
          canonical: await page.locator('link[rel="canonical"]').first().getAttribute('href').catch(() => null),
          twitterTitle: await readMeta(page, 'meta[name="twitter:title"]'),
          twitterDescription: await readMeta(page, 'meta[name="twitter:description"]'),
          platform,
        };

        result = {
          status: response?.ok() ? 'captured' : 'http_error',
          requestedUrl: request.url,
          finalUrl,
          httpStatus: response?.status() ?? null,
          htmlBytes,
          htmlTruncated: html.length > MAX_HTML_PREVIEW,
          htmlPreview: html.slice(0, MAX_HTML_PREVIEW),
          metadata,
          inspectedAt: new Date().toISOString(),
        };
      },
      failedRequestHandler({ request }, error) {
        result = {
          status: 'crawl_failed',
          requestedUrl: request.url,
          reason: error?.name === 'TimeoutError' ? 'CRAWL_TIMEOUT' : 'CRAWL_FAILED',
        };
      },
    });

    try {
      await crawler.run([{ url: parsed.toString(), followRedirect: false }]);
      return result || { status: 'no_result', reason: 'NO_HTML_RETURNED' };
    } catch (error) {
      return { status: 'crawl_failed', reason: error?.name === 'TimeoutError' ? 'CRAWL_TIMEOUT' : 'CRAWL_FAILED' };
    } finally {
      await crawler.teardown().catch(() => {});
    }
  }
}
