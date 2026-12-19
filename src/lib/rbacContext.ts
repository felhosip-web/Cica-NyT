import Dexie from 'dexie';

/**
 * Internal system-write bypass for Dexie RBAC hooks.
 *
 * Synchronization, backup restore and patch upgrades write directly to
 * IndexedDB on behalf of the system rather than a specific user action.
 * Wrap those operations in `runAsSystem()` so the RBAC write guard does not
 * reject them while still enforcing permissions for normal UI writes.
 *
 * The bypass is scoped with Dexie's promise zone (PSD) instead of a plain
 * module-level boolean. This keeps the flag attached to the async call chain:
 * a user action triggered while a sync/restore is awaiting network I/O runs in
 * its own zone and is still checked by RBAC.
 */
const SYSTEM_WRITE_KEY = '__cicaRbacSystemWrite';

interface SystemWritePSD {
  [SYSTEM_WRITE_KEY]?: boolean;
}

interface DexieZoneApi {
  PSD?: SystemWritePSD;
  newPSD?: <T>(fn: () => T) => T;
}

interface DexieWithZone {
  Promise?: DexieZoneApi;
}

const getZoneApi = (): DexieZoneApi | undefined =>
  (Dexie as unknown as DexieWithZone).Promise;

let fallbackSystemWriteDepth = 0;

export function isSystemWrite(): boolean {
  const zone = getZoneApi();
  if (zone?.PSD) {
    return zone.PSD[SYSTEM_WRITE_KEY] === true;
  }
  return fallbackSystemWriteDepth > 0;
}

export function runAsSystem<T>(fn: () => T): T {
  const zone = getZoneApi();
  if (zone?.newPSD && zone.PSD) {
    return zone.newPSD(() => {
      const psd = zone.PSD as SystemWritePSD;
      psd[SYSTEM_WRITE_KEY] = true;
      return fn();
    });
  }

  // Fallback for unusual runtimes without Dexie's zone internals.
  fallbackSystemWriteDepth++;
  let result: T;
  try {
    result = fn();
  } catch (error) {
    fallbackSystemWriteDepth--;
    throw error;
  }

  if (result && typeof (result as unknown as PromiseLike<unknown>).then === 'function') {
    return (result as unknown as PromiseLike<T>).then(
      (value) => {
        fallbackSystemWriteDepth--;
        return value;
      },
      (error) => {
        fallbackSystemWriteDepth--;
        throw error;
      }
    ) as unknown as T;
  }

  fallbackSystemWriteDepth--;
  return result;
}
