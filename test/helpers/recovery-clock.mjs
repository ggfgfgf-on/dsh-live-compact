import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { dirname } from "node:path";
import { rawName } from "../../raw.js";

// A symlink walk can encounter parents on neither the lexical nor the
// canonical path. Freeze those directories as they appear, by identity.
// Keep strict clocks, symlink metadata and all identity checks real.
export function ancestorClock(sessionDir, ticks) {
  const identity = info => `${info.dev}:${info.ino}`;
  const directoryId = path => identity(fs.statSync(path, { bigint: true }));
  const root = dirname(sessionDir);
  const strict = new Set([directoryId(sessionDir), directoryId(root)]);
  const shared = directoryId(dirname(root));
  const clocks = new Map();
  return original => (path, options) => {
    const info = original(path, options);
    if (!options?.bigint || !info?.isDirectory()) return info;
    const key = identity(info);
    if (strict.has(key)) return info;
    if (!clocks.has(key)) clocks.set(key, info.ctimeNs);
    info.ctimeNs = clocks.get(key) + (key === shared ? BigInt(ticks()) : 0n);
    return info;
  };
}

export function recoveryClock(t, sessionDir, id, changes = 0) {
  const { openSync, statSync, lstatSync } = fs;
  const watch = { opens: 0 };
  const clock = ancestorClock(sessionDir, () => Math.min(watch.opens, changes));
  const stat = t.mock.method(fs, "statSync", clock(statSync));
  const lstat = t.mock.method(fs, "lstatSync", clock(lstatSync));
  const open = t.mock.method(fs, "openSync", (path, ...args) => {
    if (String(path).endsWith(rawName(id))) watch.opens++;
    return openSync(path, ...args);
  });
  syncBuiltinESMExports();
  watch.restore = () => {
    open.mock.restore();
    stat.mock.restore();
    lstat.mock.restore();
    syncBuiltinESMExports();
  };
  return watch;
}
