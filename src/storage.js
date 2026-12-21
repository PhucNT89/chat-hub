const fs = require('node:fs/promises');
const path = require('node:path');

const CACHE_SEGMENTS = new Set([
  'cache',
  'code cache',
  'gpucache',
  'dawncache',
  'dawngraphitecache',
  'dawnwebgpucache',
  'cachestorage',
  'shadercache',
  'grshadercache',
  'blob_storage',
]);

function isCachePath(relativePath = '') {
  return relativePath
    .split(path.sep)
    .filter(Boolean)
    .some((segment) => CACHE_SEGMENTS.has(segment.toLowerCase()));
}

async function measureDirectory(root) {
  let dataBytes = 0;
  let cacheBytes = 0;

  async function walk(directory) {
    let entries;
    try {
      entries = await fs.readdir(directory, { withFileTypes: true });
    } catch {
      return;
    }
    await Promise.all(entries.map(async (entry) => {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
        return;
      }
      if (!entry.isFile()) return;
      try {
        const stat = await fs.stat(fullPath);
        if (isCachePath(path.relative(root, fullPath))) cacheBytes += stat.size;
        else dataBytes += stat.size;
      } catch {
        // File có thể bị Chromium thay đổi trong lúc đo.
      }
    }));
  }

  await walk(root);
  return {
    dataBytes,
    cacheBytes,
    totalBytes: dataBytes + cacheBytes,
  };
}

function formatBytes(bytes = 0) {
  const value = Math.max(0, Number(bytes) || 0);
  if (value < 1024) return `${Math.round(value)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let size = value / 1024;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  const decimals = size >= 100 ? 0 : 1;
  return `${size.toFixed(decimals).replace('.', ',')} ${units[unitIndex]}`;
}

module.exports = {
  isCachePath,
  measureDirectory,
  formatBytes,
};
