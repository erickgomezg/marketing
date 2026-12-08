import { createHmac, timingSafeEqual } from 'node:crypto';

const ISSUER = 'ai-marketing-manager';
const AUDIENCE = 'photobook-portal';

function secret() {
  const value = process.env.AUTH_JWT_SECRET;
  if (!value || value.length < 32) throw Object.assign(new Error('Portal token signing is unavailable'), { status: 503 });
  return value;
}

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const sign = (value) => createHmac('sha256', secret()).update(value).digest();

export class PhotobookPortalTokenService {
  lifetimeSeconds() {
    const ttl = Number(process.env.PHOTOBOOK_PORTAL_JWT_TTL_SECONDS || 900);
    if (!Number.isInteger(ttl) || ttl < 300 || ttl > 3600) throw new Error('PHOTOBOOK_PORTAL_JWT_TTL_SECONDS must be between 300 and 3600');
    return ttl;
  }

  issue({ accessId, sessionId, version, publicSlug }) {
    if (typeof publicSlug !== 'string' || !/^\\d{13}$/.test(publicSlug)) throw new Error('Invalid Photobook public link');
    const now = Math.floor(Date.now() / 1000);
    const header = encode({ alg: 'HS256', typ: 'JWT' });
    const payload = encode({
      sub: accessId, sid: sessionId, ver: version, pbs: publicSlug,
      iat: now, exp: now + this.lifetimeSeconds(), iss: ISSUER, aud: AUDIENCE,
    });
    const input = `${header}.${payload}`;
    return `${input}.${sign(input).toString('base64url')}`;
  }

  verify(token) {
    if (typeof token !== 'string' || token.length > 4096) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const input = `${parts[0]}.${parts[1]}`;
    const expected = sign(input);
    let supplied;
    try { supplied = Buffer.from(parts[2], 'base64url'); } catch { return null; }
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
    try {
      const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
      const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      if (header.alg !== 'HS256' || claims.iss !== ISSUER || claims.aud !== AUDIENCE ||
          !Number.isFinite(claims.iat) || claims.iat > Date.now() / 1000 + 30 ||
          !Number.isFinite(claims.exp) || claims.exp <= Date.now() / 1000 ||
          claims.exp <= claims.iat || claims.exp - claims.iat > 3600 ||
          !Number.isInteger(claims.ver) || claims.ver < 1 || !/^\\d{13}$/.test(claims.pbs || '') || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(claims.sub || '') ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(claims.sid || '')) return null;
      return { accessId: claims.sub, sessionId: claims.sid, version: claims.ver, publicSlug: claims.pbs };
    } catch { return null; }
  }
}
