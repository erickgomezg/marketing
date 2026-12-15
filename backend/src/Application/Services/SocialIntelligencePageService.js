const PLATFORM_HOSTS = {
  facebook: new Set(['facebook.com','www.facebook.com','m.facebook.com','fb.com','www.fb.com']),
  instagram: new Set(['instagram.com','www.instagram.com']),
  tiktok: new Set(['tiktok.com','www.tiktok.com','m.tiktok.com']),
};
const RESERVED = {
  facebook: new Set(['watch','groups','events','marketplace','gaming','help','business','login','share','reel','stories']),
  instagram: new Set(['p','reel','reels','stories','explore','direct','accounts','about']),
  tiktok: new Set(['discover','foryou','following','upload','live','tag','music']),
};

export function parseSocialPageUrl(value) {
  if (typeof value !== 'string' || value.trim().length < 8 || value.trim().length > 2048) {
    throw Object.assign(new Error('URL_INVALID'), { code: 'URL_INVALID' });
  }
  let url;
  try {
    const input = value.trim();
    const candidate = input.startsWith('//') ? `https:${input}` : (/^[a-z][a-z0-9+.-]*:\/\//i.test(input) ? input : `https://${input}`);
    url = new URL(candidate);
  } catch {
    throw Object.assign(new Error('URL_INVALID'), { code: 'URL_INVALID' });
  }
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password) {
    throw Object.assign(new Error('URL_INVALID'), { code: 'URL_INVALID' });
  }

  const hostname = url.hostname.toLowerCase().replace(/^www\./,'www.');
  const platform = Object.keys(PLATFORM_HOSTS).find((key) => PLATFORM_HOSTS[key].has(hostname));
  if (!platform) throw Object.assign(new Error('PLATFORM_NOT_SUPPORTED'), { code: 'PLATFORM_NOT_SUPPORTED' });

  const segments = url.pathname.split('/').filter(Boolean);
  let handle = '';
  let canonicalUrl = '';

  if (platform === 'facebook') {
    if (segments[0]?.toLowerCase() === 'profile.php') {
      const id = url.searchParams.get('id');
      if (!id || !/^[0-9]{5,30}$/.test(id)) throw Object.assign(new Error('FACEBOOK_PAGE_URL_INVALID'), { code: 'PAGE_URL_INVALID' });
      handle = id;
      canonicalUrl = `https://www.facebook.com/profile.php?id=${id}`;
    } else {
      const isNamedPagePath = segments[0]?.toLowerCase() === 'pages' && segments.length === 3;
      const first = isNamedPagePath ? segments[1] : segments[0] || '';
      if (!first || RESERVED.facebook.has(first.toLowerCase())
        || !/^[A-Za-z0-9._-]{2,100}$/.test(first)
        || (!isNamedPagePath && segments.length !== 1)) {
        throw Object.assign(new Error('FACEBOOK_PAGE_URL_INVALID'), { code: 'PAGE_URL_INVALID' });
      }
      handle = first;
      canonicalUrl = isNamedPagePath
        ? `https://www.facebook.com/pages/${encodeURIComponent(segments[1])}/${encodeURIComponent(segments[2])}`
        : `https://www.facebook.com/${encodeURIComponent(first)}`;
    }
  } else if (platform === 'instagram') {
    const first = segments[0] || '';
    if (!first || RESERVED.instagram.has(first.toLowerCase()) || !/^[A-Za-z0-9._]{1,30}$/.test(first)) {
      throw Object.assign(new Error('INSTAGRAM_PROFILE_URL_INVALID'), { code: 'PAGE_URL_INVALID' });
    }
    handle = first;
    canonicalUrl = `https://www.instagram.com/${first.toLowerCase()}/`;
  } else {
    const first = segments[0] || '';
    const match = first.match(/^@([A-Za-z0-9._]{2,24})$/);
    if (!match || RESERVED.tiktok.has(match[1].toLowerCase())) {
      throw Object.assign(new Error('TIKTOK_PROFILE_URL_INVALID'), { code: 'PAGE_URL_INVALID' });
    }
    handle = match[1];
    canonicalUrl = `https://www.tiktok.com/@${match[1].toLowerCase()}`;
  }

  return { platform, handle, canonicalUrl, submittedUrl: value.trim(), displayName: handle };
}

export class SocialIntelligencePageService {
  constructor({ repository, pageInspector }) {
    this.repository = repository;
    this.pageInspector = pageInspector;
  }

  listCommerces({ userId }) {
    return this.repository.listCommerces({ userId });
  }

  createCommerce({ userId, commerce }) {
    const name = typeof commerce?.name === 'string' ? commerce.name.trim() : '';
    const description = typeof commerce?.description === 'string' ? commerce.description.trim() : '';
    if (!name || name.length > 160 || description.length > 500) {
      throw Object.assign(new Error('COMMERCE_INVALID'), { code: '22023' });
    }
    return this.repository.createCommerce({ userId, commerce: { name, description } });
  }

  updateCommerce({ userId, commerceId, commerce }) {
    const name = typeof commerce?.name === 'string' ? commerce.name.trim() : '';
    const description = typeof commerce?.description === 'string' ? commerce.description.trim() : '';
    if (!name || name.length > 160 || description.length > 500) {
      throw Object.assign(new Error('COMMERCE_INVALID'), { code: '22023' });
    }
    return this.repository.updateCommerce({ userId, commerceId, commerce: { name, description } });
  }

  deactivateCommerce({ userId, commerceId }) {
    return this.repository.deactivateCommerce({ userId, commerceId });
  }

  listCommercePages({ userId, commerceId }) {
    return this.repository.listCommercePages({ userId, commerceId });
  }

  async inspectCommercePage({ userId, commerceId, pageId }) {
    if (!this.pageInspector) throw Object.assign(new Error('PAGE_INSPECTOR_NOT_CONFIGURED'), { code: 'INSPECTOR_NOT_CONFIGURED' });
    const pages = await this.repository.listCommercePages({ userId, commerceId });
    const page = pages.find((item) => item.pageId === pageId);
    if (!page) throw Object.assign(new Error('SOCIAL_PAGE_NOT_FOUND'), { code: 'SOCIAL_PAGE_NOT_FOUND' });
    return this.pageInspector.inspect({ url: page.url, platform: page.platform });
  }

  registerCommercePage({ userId, commerceId, page }){
    const name = typeof page?.name === 'string' ? page.name.trim() : '';
    const url = typeof page?.url === 'string' ? page.url.trim() : '';
    const platform = typeof page?.platform === 'string' ? page.platform.trim().toLowerCase() : '';
    if (!name || name.length > 160 || !url || url.length > 2048
      || !['facebook', 'instagram', 'tiktok'].includes(platform)) {
      throw Object.assign(new Error('FANPAGE_INVALID'), { code: '22023' });
    }
    // Deliberately do not parse, normalize, fetch or validate the URL in this registration phase.
    return this.repository.registerCommercePage({
      userId, commerceId, page: { name, url, platform },
    });
  }

  listPages({ userId, businessId }) {
    return this.repository.listPages({ userId, businessId });
  }

  getHistory({ userId, pageId }) {
    return this.repository.getHistory({ userId, pageId });
  }

  async registerBulk({ userId, businessId, urls, pageType, captureIntervalMinutes = 1440 }) {
    const seen = new Set();
    const results = [];
    for (const rawUrl of urls) {
      try {
        const page = parseSocialPageUrl(rawUrl);
        const duplicateKey = `${page.platform}:${page.canonicalUrl}`;
        if (seen.has(duplicateKey)) {
          results.push({ input: rawUrl, status: 'duplicate_in_batch', platform: page.platform, canonicalUrl: page.canonicalUrl });
          continue;
        }
        let stored;
        try {
          stored = await this.repository.registerPage({
            userId, businessId, page: { ...page, pageType, captureIntervalMinutes },
          });
        } catch (error) {
          const databaseCode = error.code === '42501' ? 'DATABASE_PERMISSION_DENIED'
            : ['42P01', '42883', '42703'].includes(error.code) ? 'DATABASE_SCHEMA_NOT_READY'
              : ['23503', '23505', '23514', '22023'].includes(error.code) ? 'DATABASE_CONSTRAINT'
                : 'DATABASE_ERROR';
          results.push({ input: rawUrl, status: 'rejected', code: databaseCode });
          continue;
        }
        if (['registered','duplicate'].includes(stored.status)) seen.add(duplicateKey);
        results.push({ input: rawUrl, ...stored });
      } catch (error) {
        const code = error.code === 'PLATFORM_NOT_SUPPORTED' || error.code === 'PAGE_URL_INVALID' || error.code === 'URL_INVALID'
          ? error.code
          : 'REGISTRATION_FAILED';
        results.push({ input: rawUrl, status: 'rejected', code });
      }
    }
    const registered = results.filter((item) => item.status === 'registered').length;
    const duplicates = results.filter((item) => ['duplicate','duplicate_in_batch'].includes(item.status)).length;
    return {
      total: results.length,
      registered,
      duplicates,
      rejected: results.length - registered - duplicates,
      results,
    };
  }
}
