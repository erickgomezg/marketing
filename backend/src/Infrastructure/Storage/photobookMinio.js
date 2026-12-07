import { Client } from 'minio';

let client;
function configuration() {
  const accessKey = process.env.PHOTOBOOK_MINIO_ACCESS_KEY;
  const secretKey = process.env.PHOTOBOOK_MINIO_SECRET_KEY;
  const bucket = process.env.PHOTOBOOK_MINIO_BUCKET || 'photobook-private';
  if (!accessKey || !secretKey || accessKey.length < 8 || secretKey.length < 16) {
    throw Object.assign(new Error('Photobook storage credentials are not configured'), { status: 503, code: 'PHOTOBOOK_STORAGE_NOT_CONFIGURED' });
  }
  return {
    bucket,
    client: new Client({
      endPoint: process.env.MINIO_ENDPOINT || 'minio',
      port: Number(process.env.MINIO_PORT || 9000),
      useSSL: process.env.MINIO_USE_SSL === 'true',
      accessKey,
      secretKey,
    }),
  };
}

function storage() {
  if (!client) client = configuration();
  return client;
}

export class PhotobookMinioStorage {
  async check() {
    const { client: minio, bucket } = storage();
    this.publicMediaBase();
    if (!(await minio.bucketExists(bucket))) {
      throw Object.assign(new Error('Photobook private bucket does not exist'), { status: 503, code: 'PHOTOBOOK_BUCKET_MISSING' });
    }
  }

  async putObject(objectKey, buffer, contentType) {
    const { client: minio, bucket } = storage();
    await minio.putObject(bucket, objectKey, buffer, buffer.length, { 'Content-Type': contentType });
  }

  async removeObject(objectKey) {
    const { client: minio, bucket } = storage();
    await minio.removeObject(bucket, objectKey);
  }

  publicMediaBase() {
    const value = process.env.PHOTOBOOK_PUBLIC_MEDIA_BASE_URL;
    if (!value) throw Object.assign(new Error('Photobook public media URL is not configured'), { status: 503, code: 'PHOTOBOOK_STORAGE_NOT_CONFIGURED' });
    let url;
    try { url = new URL(value); } catch { throw Object.assign(new Error('Invalid Photobook public media URL'), { status: 503, code: 'PHOTOBOOK_STORAGE_NOT_CONFIGURED' }); }
    if (!['http:', 'https:'].includes(url.protocol) || url.pathname !== '/' || url.search || url.hash) {
      throw Object.assign(new Error('Invalid Photobook public media URL'), { status: 503, code: 'PHOTOBOOK_STORAGE_NOT_CONFIGURED' });
    }
    return url.origin;
  }

  async presignedGet(objectKey, expiresSeconds = 300) {
    const { client: minio, bucket } = storage();
    const signedUrl = await minio.presignedGetObject(bucket, objectKey, expiresSeconds);
    const signed = new URL(signedUrl);
    return `${this.publicMediaBase()}/photobook-media${signed.pathname}${signed.search}`;
  }
}
