import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { findMount, readPhotobookStorage } from './src/photobook-storage.js';

test('findMount matches the exact host mount point and decodes escaped fields', () => {
  const mountInfo = '36 25 8:32 / /mnt/photobook-storage rw,relatime - ext4 /dev/sdc rw\n';
  assert.deepEqual(findMount(mountInfo, '/mnt/photobook-storage'), {
    mountPoint: '/mnt/photobook-storage',
    filesystem: 'ext4',
    device: '/dev/sdc',
  });
  assert.equal(findMount(mountInfo, '/mnt/other'), null);
  assert.equal(findMount('40 25 8:32 / /mnt/photo\\040book rw - ext4 /dev/sdc rw', '/mnt/photo book')?.device, '/dev/sdc');
});

test('reports the Photobook volume capacity when the mount is present', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'photobook-storage-'));
  const mountInfoPath = path.join(directory, 'mountinfo');
  try {
    const { writeFile } = await import('node:fs/promises');
    await writeFile(mountInfoPath, '36 25 8:32 / /mnt/photobook-storage rw,relatime - ext4 /dev/sdc rw\n');
    const metrics = await readPhotobookStorage({
      storagePath: directory,
      mountPoint: '/mnt/photobook-storage',
      mountInfoPath,
    });
    assert.equal(metrics.mounted, true);
    assert.equal(metrics.available, true);
    assert.equal(metrics.filesystem, 'ext4');
    assert.equal(metrics.device, '/dev/sdc');
    assert.ok(metrics.totalBytes > 0);
    assert.ok(metrics.freeBytes >= 0);
    assert.ok(Number.isFinite(metrics.percent));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('does not report host root capacity when the Photobook mount is absent', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'photobook-storage-'));
  const mountInfoPath = path.join(directory, 'mountinfo');
  try {
    const { writeFile } = await import('node:fs/promises');
    await writeFile(mountInfoPath, '36 25 8:32 / / rw,relatime - ext4 /dev/sda rw\n');
    const metrics = await readPhotobookStorage({
      storagePath: directory,
      mountPoint: '/mnt/photobook-storage',
      mountInfoPath,
    });
    assert.equal(metrics.mounted, false);
    assert.equal(metrics.available, false);
    assert.equal(metrics.status, 'not_mounted');
    assert.equal(metrics.totalBytes, null);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
