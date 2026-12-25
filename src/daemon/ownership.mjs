import fs from 'node:fs';
import path from 'node:path';
import { ThemeError } from '../shared/errors.mjs';

export const OWNER_ID = 'antigravity-vangogh-theme';

function processIsAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error?.code === 'EPERM') return true;
    if (error?.code === 'ESRCH' || error?.code === 'EINVAL' || error?.code === 'ERR_INVALID_ARG_TYPE') return false;
    return true;
  }
}

function lockFilePath(stateDir) {
  return path.join(path.resolve(stateDir), 'daemon.lock');
}

function parseLock(contents) {
  try {
    const value = JSON.parse(contents);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    return value;
  } catch {
    return null;
  }
}

export function readDaemonLock({ stateDir }) {
  let contents;
  try {
    contents = fs.readFileSync(lockFilePath(stateDir), 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return { locked: false, stale: false, pid: null, ownerId: null };
    return { locked: true, stale: false, pid: null, ownerId: null };
  }
  const lock = parseLock(contents);
  if (!lock) return { locked: true, stale: false, pid: null, ownerId: null };
  const pid = Number.isInteger(lock.pid) ? lock.pid : null;
  const ownerId = typeof lock.ownerId === 'string' ? lock.ownerId : null;
  return { locked: true, stale: !processIsAlive(pid), pid, ownerId };
}

function removeStaleLock(lockPath) {
  let before;
  try {
    before = fs.readFileSync(lockPath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return;
    throw error;
  }
  let current;
  try {
    current = fs.readFileSync(lockPath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return;
    throw error;
  }
  if (current !== before) {
    throw new ThemeError('OWNERSHIP_MISMATCH', 'Daemon lock changed during stale-lock cleanup');
  }
  fs.unlinkSync(lockPath);
}

export function acquireDaemonLock({ stateDir, pid = process.pid }) {
  if (!Number.isInteger(pid) || pid <= 0) {
    throw new ThemeError('VALIDATION_FAILED', 'Daemon lock requires a positive process id');
  }
  const directory = path.resolve(stateDir);
  const lockPath = lockFilePath(directory);
  fs.mkdirSync(directory, { recursive: true });
  const record = `${JSON.stringify({ ownerId: OWNER_ID, pid, startedAt: new Date().toISOString() })}\n`;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      fs.writeFileSync(lockPath, record, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
      let released = false;
      return {
        lockPath,
        release() {
          if (released) return;
          released = true;
          let contents;
          try {
            contents = fs.readFileSync(lockPath, 'utf8');
          } catch (error) {
            if (error?.code === 'ENOENT') return;
            return;
          }
          const current = parseLock(contents);
          if (current?.ownerId !== OWNER_ID || current?.pid !== pid) return;
          try {
            fs.unlinkSync(lockPath);
          } catch (error) {
            if (error?.code !== 'ENOENT') throw error;
          }
        },
      };
    } catch (error) {
      if (error?.code !== 'EEXIST') {
        throw new ThemeError('OWNERSHIP_MISMATCH', 'Cannot acquire daemon ownership lock', { cause: error });
      }
      const existing = readDaemonLock({ stateDir: directory });
      if (!existing.locked) continue;
      if (!existing.stale) {
        throw new ThemeError('OWNERSHIP_MISMATCH', 'Another live daemon holds the ownership lock', {
          pid: existing.pid,
          ownerId: existing.ownerId,
        });
      }
      try {
        removeStaleLock(lockPath);
      } catch (cleanupError) {
        if (cleanupError instanceof ThemeError) throw cleanupError;
        if (cleanupError?.code === 'ENOENT') continue;
        throw new ThemeError('OWNERSHIP_MISMATCH', 'Cannot safely clean a stale daemon lock', { cause: cleanupError });
      }
    }
  }
  throw new ThemeError('OWNERSHIP_MISMATCH', 'Daemon ownership lock is contended');
}
