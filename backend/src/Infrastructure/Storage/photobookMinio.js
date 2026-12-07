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

  async presignedGet(objectKey, expiresSeconds = 300) {
    const { client: minio, bucket } = storage();
    return minio.presignedGetObject(bucket, objectKey, expiresSeconds);
  }
}
