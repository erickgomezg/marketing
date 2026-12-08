import fs from 'node:fs/promises';

function decodeMountField(value) {
  return value.replace(/\\([0-7]{3})/g, (_match, octal) => String.fromCharCode(Number.parseInt(octal, 8)));
}

export function findMount(mountInfo, mountPoint) {
  for (const line of mountInfo.split('\n')) {
    const separator = line.indexOf(' - ');
    if (separator < 0) continue;
    const mountFields = line.slice(0, separator).split(' ');
    const filesystemFields = line.slice(separator + 3).split(' ');
    if (decodeMountField(mountFields[4] || '') !== mountPoint) continue;
    return {
      mountPoint,
      filesystem: filesystemFields[0] || null,
      device: decodeMountField(filesystemFields[1] || '') || null,
    };
  }
  return null;
}

export async function readPhotobookStorage({
  storagePath = process.env.PHOTOBOOK_STORAGE_PATH || '/host/photobook-storage',
  mountPoint = process.env.PHOTOBOOK_STORAGE_MOUNTPOINT || '/mnt/photobook-storage',
  mountInfoPath = process.env.HOST_MOUNTINFO_PATH || '/host/proc/1/mountinfo',
} = {}) {
  let mountInfo;
  try {
    mountInfo = await fs.readFile(mountInfoPath, 'utf8');
  } catch {
    return { mounted: false, available: false, status: 'unavailable', mountPoint, filesystem: null, device: null, totalBytes: null, usedBytes: null, freeBytes: null, percent: null };
  }

  const mount = findMount(mountInfo, mountPoint);
  if (!mount) {
    return { mounted: false, available: false, status: 'not_mounted', mountPoint, filesystem: null, device: null, totalBytes: null, usedBytes: null, freeBytes: null, percent: null };
  }

  try {
    const stats = await fs.statfs(storagePath);
    const blockSize = Number(stats.bsize);
    const totalBytes = Number(stats.blocks) * blockSize;
    const usedBytes = Math.max(0, Number(stats.blocks - stats.bfree) * blockSize);
    const freeBytes = Number(stats.bavail) * blockSize;
    return {
      mounted: true,
      available: true,
      status: 'mounted',
      mountPoint,
      filesystem: mount.filesystem,
      device: mount.device,
      totalBytes,
      usedBytes,
      freeBytes,
      percent: totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 1000) / 10 : null,
    };
  } catch {
    return { mounted: true, available: false, status: 'unavailable', mountPoint, filesystem: mount.filesystem, device: mount.device, totalBytes: null, usedBytes: null, freeBytes: null, percent: null };
  }
}
