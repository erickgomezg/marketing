const ALLOWED_HOSTS = new Set(['facebook.com','www.facebook.com','m.facebook.com','instagram.com','www.instagram.com','tiktok.com','www.tiktok.com','m.tiktok.com']);
const MAX_BYTES = 2_000_000;

function decode(value='') {
  return value.replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>');
}
function meta(html, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const patterns = [
    new RegExp(`<meta[^>]+property=["']${escaped}["'][^>]+content=["']([^"']*)["'][^>]*>`,'i'),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+property=["']${escaped}["'][^>]*>`,'i'),
    new RegExp(`<meta[^>]+name=["']${escaped}["'][^>]+content=["']([^"']*)["'][^>]*>`,'i'),
  ];
  for (const pattern of patterns) { const match=html.match(pattern); if(match) return decode(match[1]).slice(0,2000); }
  return null;
}
function title(html) { return decode(html.match(/<title[^>]*>([\\s\\S]*?)<\\/title>/i)?.[1]?.replace(/<[^>]+>/g,'').trim() || '').slice(0,300) || null; }

export class PublicSocialPageCaptureProvider {
  async capture({ url }) {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || !ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) {
      return { availability:'unsupported', errorCode:'HOST_NOT_ALLOWED' };
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(parsed.toString(), {
        method:'GET', redirect:'manual', signal:controller.signal,
        headers:{ 'user-agent':'JLStudioSocialIntelligence/1.0 (+public-page-metadata; contact: support@jlcreativestudio.agency)', accept:'text/html,application/xhtml+xml' },
      });
      if (response.status >= 300 && response.status < 400) {
        const target = response.headers.get('location');
        if (!target) return { availability:'unavailable', errorCode:'REDIRECT_WITHOUT_LOCATION' };
        const redirected = new URL(target, parsed);
        if (redirected.protocol !== 'https:' || !ALLOWED_HOSTS.has(redirected.hostname.toLowerCase())) {
          return { availability:'unsupported', errorCode:'REDIRECT_HOST_NOT_ALLOWED' };
        }
        return { availability:'access_required', errorCode:'REDIRECT_OR_LOGIN_REQUIRED' };
      }
      if (response.status === 401 || response.status === 403 || response.status === 429) {
        return { availability:'access_required', errorCode:`HTTP_${response.status}` };
      }
      if (!response.ok) return { availability:'unavailable', errorCode:`HTTP_${response.status}` };
      const type = response.headers.get('content-type') || '';
      if (!type.includes('text/html')) return { availability:'unsupported', errorCode:'NON_HTML_RESPONSE' };
      const reader = response.body?.getReader();
      if (!reader) return { availability:'unavailable', errorCode:'EMPTY_RESPONSE' };
      let html='', size=0;
      while (true) {
        const {done,value}=await reader.read(); if(done) break;
        size += value.byteLength;
        if(size > MAX_BYTES) { await reader.cancel(); return { availability:'unsupported', errorCode:'RESPONSE_TOO_LARGE' }; }
        html += new TextDecoder().decode(value,{stream:true});
      }
      const pageTitle = meta(html,'og:title') || title(html);
      const description = meta(html,'og:description') || meta(html,'description');
      const imageUrl = meta(html,'og:image');
      const canonicalUrl = meta(html,'og:url');
      if (!pageTitle && !description) return { availability:'access_required', errorCode:'PUBLIC_METADATA_NOT_EXPOSED' };
      return {
        availability:'available', httpStatus:response.status,
        pageTitle, description, imageUrl, canonicalUrl,
        followerCount:null, posts:[], metricsAvailability:{
          followerCount:'not_exposed_in_public_metadata',
          posts:'not_exposed_in_public_metadata',
          likes:'not_exposed_in_public_metadata',
          comments:'not_exposed_in_public_metadata',
        },
      };
    } catch (error) {
      return { availability:'unavailable', errorCode:error.name === 'AbortError' ? 'CAPTURE_TIMEOUT' : 'NETWORK_ERROR' };
    } finally { clearTimeout(timeout); }
  }
}
