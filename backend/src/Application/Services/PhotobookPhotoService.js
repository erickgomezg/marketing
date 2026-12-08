import { randomBytes } from 'node:crypto';
import { basename, extname } from 'node:path';

const MAX_PHOTO_BYTES = 20 * 1024 * 1024;
const MAX_REORDER_PHOTOS = 1000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const allowed = new Map([
  ['image/jpeg', new Set(['.jpg', '.jpeg'])],
  ['image/png', new Set(['.png'])],
  ['image/webp', new Set(['.webp'])],
]);

function sniffImage(buffer) {
  if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8 &&
      buffer[2] === 0xff && buffer[buffer.length - 2] === 0xff && buffer[buffer.length - 1] === 0xd9) {
    return 'image/jpeg';
  }
  const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (buffer.length >= 24 && buffer.subarray(0, 8).equals(pngSignature) &&
      buffer.readUInt32BE(8) === 13 && buffer.toString('ascii', 12, 16) === 'IHDR' &&
      buffer.readUInt32BE(16) > 0 && buffer.readUInt32BE(20) > 0) {
    return 'image/png';
  }
  if (buffer.length >= 16 && buffer.toString('ascii', 0, 4) === 'RIFF' &&
      buffer.toString('ascii', 8, 12) === 'WEBP' &&
      buffer.readUInt32LE(4) + 8 <= buffer.length &&
      ['VP8 ', 'VP8L', 'VP8X'].includes(buffer.toString('ascii', 12, 16))) {
    return 'image/webp';
  }
  return null;
}

function safeFilename(value, contentType) {
  const fallback = contentType === 'image/jpeg' ? 'photo.jpg' : contentType === 'image/png' ? 'photo.png' : 'photo.webp';
  const normalized = String(value || fallback).split(String.fromCharCode(92)).join('/');
  const name = basename(normalized).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return (name || fallback).slice(0, 255);
}

export class PhotobookPhotoService {
  constructor({ repository, storage }) {
    this.repository = repository;
    this.storage = storage;
  }

  async listPhotos(actorUserId, sessionId) {
    const rows = await this.repository.listPhotos(actorUserId, sessionId);
    return Promise.all(rows.map(async (photo) => ({
      photoId: photo.photo_id,
      originalFilename: photo.original_filename,
      contentType: photo.content_type,
      sizeBytes: Number(photo.size_bytes),
      sortOrder: photo.sort_order,
      createdAt: photo.created_at,
      url: await this.storage.presignedGet(photo.object_key, 300),
    })));
  }

  async reorderPhotos(actorUserId, sessionId, photoIds) {
    if (!Array.isArray(photoIds) || photoIds.length > MAX_REORDER_PHOTOS ||
        photoIds.some((id) => typeof id !== 'string' || !UUID_PATTERN.test(id)) ||
        new Set(photoIds).size !== photoIds.length) {
      throw Object.assign(new Error('Invalid photo order'), { code: 'INVALID_PHOTO_ORDER' });
    }
    if (photoIds.length === 0) {
      throw Object.assign(new Error('Photo order cannot be empty'), { code: 'INVALID_PHOTO_ORDER' });
    }
    const result = await this.repository.reorderPhotos({ actorUserId, sessionId, photoIds });
    if (!result) throw Object.assign(new Error('Photo order could not be saved'), { code: 'PHOTOBOOK_NOT_FOUND' });
    return { reordered: true, photoCount: photoIds.length };
  }

  async uploadPhoto(actorUserId, sessionId, { buffer, contentType, filename }) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0 || buffer.length > MAX_PHOTO_BYTES) {
      throw Object.assign(new Error('Invalid photo size'), { code: 'INVALID_PHOTO_SIZE' });
    }
    const detectedType = sniffImage(buffer);
    const extension = extname(String(filename || '')).toLowerCase();
    if (!detectedType || detectedType !== contentType || !allowed.get(detectedType)?.has(extension)) {
      throw Object.assign(new Error('Unsupported or mismatched image type'), { code: 'INVALID_PHOTO_TYPE' });
    }
    await this.storage.check();
    const objectKey = `photobook/${randomBytes(32).toString('hex')}${extension}`;
    const originalFilename = safeFilename(filename, detectedType);
    await this.storage.putObject(objectKey, buffer, detectedType);
    try {
      const photo = await this.repository.createPhoto({
        actorUserId, sessionId, objectKey, originalFilename,
        contentType: detectedType, sizeBytes: buffer.length,
      });
      if (!photo) throw new Error('Photo metadata could not be saved');
      return {
        photoId: photo.photo_id,
        originalFilename: photo.original_filename,
        contentType: photo.content_type,
        sizeBytes: Number(photo.size_bytes),
        sortOrder: photo.sort_order,
        createdAt: photo.created_at,
        url: await this.storage.presignedGet(objectKey, 300),
      };
    } catch (error) {
      await this.storage.removeObject(objectKey).catch(() => {});
      throw error;
    }
  }

  async setCoverPhoto(actorUserId, sessionId, photoId) {
    const result = await this.repository.setCoverPhoto({ actorUserId, sessionId, photoId });
    if (!result) throw Object.assign(new Error('Session or photo not found'), { code: 'PHOTOBOOK_NOT_FOUND' });
    return { sessionId: result.session_id, coverPhotoId: result.cover_photo_id || null };
  }
  async deletePhoto(actorUserId, photoId) {
    const photo = await this.repository.deletePhoto(actorUserId, photoId);
    if (!photo) throw Object.assign(new Error('Photo not found'), { code: 'PHOTOBOOK_NOT_FOUND' });
    await this.storage.removeObject(photo.object_key);
    return { deleted: true };
  }
}
