import test from 'node:test';
import assert from 'node:assert/strict';
import { PhotobookPhotoService } from './PhotobookPhotoService.js';

function harness({ createError } = {}) {
  const calls = [];
  const repository = {
    async createPhoto(values) {
      calls.push(['createPhoto', values]);
      if (createError) throw createError;
      return { photo_id: 'photo-1', original_filename: values.originalFilename, content_type: values.contentType, size_bytes: values.sizeBytes, sort_order: 0 };
    },
  };
  const storage = {
    async check() { calls.push(['check']); },
    async putObject(key) { calls.push(['putObject', key]); },
    async removeObject(key) { calls.push(['removeObject', key]); },
    async presignedGet(key) { return `https://example.test/photobook-media/${key}?signature=test`; },
  };
  return { service: new PhotobookPhotoService({ repository, storage }), calls };
}

const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1]);

test('upload validates image signature and stores metadata without exposing object key', async () => {
  const { service, calls } = harness();
  const result = await service.uploadPhoto('admin-1', 'session-1', {
    buffer: png, contentType: 'image/png', filename: 'recuerdo.png',
  });
  assert.equal(result.originalFilename, 'recuerdo.png');
  assert.equal(result.contentType, 'image/png');
  assert.equal(result.url.startsWith('https://example.test/'), true);
  assert.equal(Object.hasOwn(result, 'objectKey'), false);
  assert.equal(calls.some(([name]) => name === 'putObject'), true);
  assert.equal(calls.some(([name]) => name === 'createPhoto'), true);
});

test('upload rejects a mismatched MIME type before writing to MinIO', async () => {
  const { service, calls } = harness();
  await assert.rejects(service.uploadPhoto('admin-1', 'session-1', {
    buffer: png, contentType: 'image/jpeg', filename: 'recuerdo.jpg',
  }), { code: 'INVALID_PHOTO_TYPE' });
  assert.equal(calls.some(([name]) => name === 'putObject'), false);
});


test('upload rejects a truncated image signature', async () => {
  const { service, calls } = harness();
  await assert.rejects(service.uploadPhoto('admin-1', 'session-1', {
    buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    contentType: 'image/png', filename: 'truncated.png',
  }), { code: 'INVALID_PHOTO_TYPE' });
  assert.equal(calls.some(([name]) => name === 'putObject'), false);
});

test('upload removes the stored object when database metadata creation fails', async () => {
  const { service, calls } = harness({ createError: new Error('database failure') });
  await assert.rejects(service.uploadPhoto('admin-1', 'session-1', {
    buffer: png, contentType: 'image/png', filename: 'recuerdo.png',
  }), /database failure/);
  assert.equal(calls.some(([name]) => name === 'removeObject'), true);
});
