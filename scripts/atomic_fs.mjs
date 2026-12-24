/**
 * Atomic Flat-File Persistence Helper (`scripts/atomic_fs.mjs`)
 *
 * Live execution only (zero dry-run modes).
 * Every overwrite creates/updates a `.bak` snapshot atomically and commits the
 * new payload via a `.tmp` sibling file followed by `fs.renameSync`.
 */

import fs from 'node:fs';
import path from 'node:path';

function makeTempPath(targetPath, label) {
  const stamp = `${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}`;
  return `${targetPath}.${label}.${stamp}.tmp`;
}

/**
 * Atomically writes `data` to `targetPath`, snapshotting any existing file to
 * `${targetPath}.bak` before committing via `.tmp` rename.
 */
export function writeFileAtomicWithBak(targetPath, data, encoding = 'utf8') {
  const absTarget = path.resolve(targetPath);
  const dir = path.dirname(absTarget);
  fs.mkdirSync(dir, { recursive: true });

  const bakPath = `${absTarget}.bak`;
  let wroteBak = false;

  if (fs.existsSync(absTarget)) {
    const bakTmp = makeTempPath(absTarget, 'bak');
    try {
      const prev = fs.readFileSync(absTarget);
      fs.writeFileSync(bakTmp, prev);
      fs.renameSync(bakTmp, bakPath);
      wroteBak = true;
    } catch (err) {
      try {
        if (fs.existsSync(bakTmp)) fs.unlinkSync(bakTmp);
      } catch {
        // Best-effort temp cleanup
      }
      throw err;
    }
  }

  const tmpPath = makeTempPath(absTarget, 'write');
  try {
    if (Buffer.isBuffer(data) || data instanceof Uint8Array) {
      fs.writeFileSync(tmpPath, data);
    } else {
      fs.writeFileSync(tmpPath, String(data), encoding);
    }
    fs.renameSync(tmpPath, absTarget);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Best-effort temp cleanup
    }
    throw err;
  }

  return {
    path: absTarget,
    bakPath: wroteBak ? bakPath : null,
  };
}

/**
 * Atomically copies `srcPath` to `destPath` with `.bak` snapshot + `.tmp` rename.
 */
export function copyFileAtomicWithBak(srcPath, destPath) {
  const absSrc = path.resolve(srcPath);
  const buf = fs.readFileSync(absSrc);
  return writeFileAtomicWithBak(destPath, buf);
}
