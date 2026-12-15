import { CheerioCrawler, MemoryStorageBackend } from 'crawlee';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { detectLoginRequired } from './detectSocialLoginWall.js';

const ALLOWED_HOSTS = new Set([
  'facebook.com','www.facebook.com','m.facebook.com','fb.com','www.fb.com',
  'instagram.com','www.instagram.com','tiktok.com','www.tiktok.com','m.tiktok.com',
]);
const MAX_HTML_BYTES = 1_000_000;
const MAX_HTML_PREVIEW = 50_000;

function isPublicAddress(address) {
  if (isIP(address) === 4) {
    const [a,b] = address.split('.').map(Number);
    return !(a===0 || a===10 || a===127 || a>=224
      || (a===100 && b>=64 && b<=127) || (a===169 && b===254)
      || (a===172 && b>=16 && b<=31) || (a===192 && b===168)
      || (a===192 && b===0) || (a===198 && (b===18 || b===19 || b===51))
      || (a===203 && b===0));
  }
  if (isIP(address) === 6) {
    const v=address.toLowerCase();
    return !(v==='::' || v==='::1' || v.startsWith('fc') || v.startsWith('fd')
      || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea')
      || v.startsWith('feb') || v.startsWith('::ffff:127.') || v.startsWith('::ffff:10.')
      || v.startsWith('::ffff:192.168.'));
  }
  return false;
}
function meta($, key) {
  return $(`meta[property="${key}"],meta[name="${key}"]`).first().attr('content')?.trim() || null;
}

export class CrawleeSocialPageInspector {
  async inspect({ url, platform }) {
    let parsed;
    try { parsed=new URL(url); } catch { return {status:'rejected',reason:'INVALID_URL'}; }
    if (parsed.protocol!=='https:' || !ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) {
      return {status:'rejected',reason:'HOST_NOT_ALLOWED'};
    }
    let addresses;
    try { addresses=await lookup(parsed.hostname,{all:true,verbatim:true}); }
    catch { return {status:'network_error',reason:'DNS_LOOKUP_FAILED'}; }
    if (!addresses.length || addresses.some(({address})=>!isPublicAddress(address))) {
      return {status:'rejected',reason:'NON_PUBLIC_DESTINATION'};
    }

    let result=null;
    const crawler=new CheerioCrawler({
      storageBackend:new MemoryStorageBackend(),
      maxRequestsPerCrawl:1,
      maxConcurrency:1,
      maxRequestRetries:0,
      requestHandlerTimeoutSecs:25,
      navigationTimeoutSecs:20,
      respectRobotsTxtFile:true,
      onSkippedRequest({ request, reason }) {
        result = {
          status: 'skipped',
          requestedUrl: request.url,
          reason: reason === 'robotsTxt' ? 'ROBOTS_TXT_DISALLOWS_OR_UNAVAILABLE' : 'CRAWLEE_SKIPPED_REQUEST',
          skipReason: reason,
        };
      },
      async requestHandler({request,response,body,contentType,$}) {
        const finalUrl=response.url || request.url;
        let final;
        try { final=new URL(finalUrl); } catch { result={status:'rejected',reason:'INVALID_FINAL_URL'}; return; }
        if (final.protocol!=='https:' || !ALLOWED_HOSTS.has(final.hostname.toLowerCase())) {
          result={status:'rejected',reason:'REDIRECT_HOST_NOT_ALLOWED'}; return;
        }
        const html=typeof body==='string'?body:String(body??'');
        const title=$('title').first().text().trim() || '';
        if (detectLoginRequired({url:finalUrl,title,html})) {
          result={status:'login_required',reason:'LOGIN_REQUIRED',requestedUrl:request.url,finalUrl,httpStatus:response.status,inspectedAt:new Date().toISOString()};
          return;
        }
        const htmlBytes=Buffer.byteLength(html,'utf8');
        if (htmlBytes>MAX_HTML_BYTES) { result={status:'rejected',reason:'HTML_TOO_LARGE',httpStatus:response.status}; return; }
        result={
          status:response.status>=200 && response.status<300?'captured':'http_error',
          requestedUrl:request.url,
          finalUrl,
          httpStatus:response.status,
          contentType:contentType?.type || response.headers?.get?.('content-type') || null,
          htmlBytes,
          htmlTruncated:html.length>MAX_HTML_PREVIEW,
          htmlPreview:html.slice(0,MAX_HTML_PREVIEW),
          metadata:{
            title:title || null,
            ogTitle:meta($,'og:title'),
            description:meta($,'og:description') || meta($,'description'),
            ogType:meta($,'og:type'),
            ogUrl:meta($,'og:url'),
            ogImage:meta($,'og:image'),
            canonical:$('link[rel="canonical"]').first().attr('href') || null,
            twitterTitle:meta($,'twitter:title'),
            twitterDescription:meta($,'twitter:description'),
            platform,
          },
          inspectedAt:new Date().toISOString(),
        };
      },
      failedRequestHandler({request},error) {
        result={status:'crawl_failed',requestedUrl:request.url,
          reason:error?.name==='TimeoutError'?'CRAWL_TIMEOUT':'CRAWL_FAILED'};
      },
    });
    try {
      await crawler.run([{url:parsed.toString(), followRedirect:false}]);
      return result || {status:'no_result',reason:'NO_HTML_RETURNED'};
    } catch (error) {
      return {status:'crawl_failed',reason:error?.name==='TimeoutError'?'CRAWL_TIMEOUT':'CRAWL_FAILED'};
    } finally {
      await crawler.teardown().catch(()=>{});
    }
  }
}
