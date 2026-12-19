import type { LicenseTier } from './licenseCrypto';
import type { GranularPermissions, UserPermissions } from '../types';

export type LicenseModule = 'animal' | 'health' | 'tnr' | 'finance' | 'users';
export type LicenseAction = 'read' | 'create' | 'update' | 'delete';
export type ModuleCapability = Record<LicenseAction, boolean>;

export interface LicenseCapabilities {
  tier: LicenseTier | null;
  service: boolean;
  rootMode: boolean;
  modules: Record<LicenseModule, ModuleCapability>;
}

export const LICENSE_MODULES: LicenseModule[] = ['animal', 'health', 'tnr', 'finance', 'users'];
export const LICENSE_ACTIONS: LicenseAction[] = ['read', 'create', 'update', 'delete'];

const cap = (
  read: boolean,
  create: boolean,
  update: boolean,
  del: boolean
): ModuleCapability => ({ read, create, update, delete: del });

const none = (): ModuleCapability => cap(false, false, false, false);
const readOnlyModule = (): ModuleCapability => cap(true, false, false, false);
const crud = (): ModuleCapability => cap(true, true, true, true);

const buildModules = (factory: () => ModuleCapability): Record<LicenseModule, ModuleCapability> => ({
  animal: factory(),
  health: factory(),
  tnr: factory(),
  finance: factory(),
  users: factory(),
});

export interface LicenseTierInfo {
  name: string;
  description: string;
  rootAccess: boolean;
  /** Whether the tier may be saved as a normal (persistent) license. */
  storable: boolean;
  summary: string[];
}

export const LICENSE_TIER_INFO: Record<LicenseTier, LicenseTierInfo> = {
  TRIAL: {
    name: 'TRIAL / Próba',
    description: 'Próbaidőszak: kizárólag olvasási hozzáférés az állat, egészségügy és TNR modulokhoz.',
    rootAccess: false,
    storable: true,
    summary: ['Állatok: olvasás', 'Egészségügy: olvasás', 'TNR: olvasás', 'Pénzügy: nincs', 'Felhasználók: nincs'],
  },
  BASIC: {
    name: 'BASIC / Alap',
    description: 'Alap csomag: állat- és egészségügyi rekordok kezelése, TNR rögzítés, pénzügy olvasás. Törlés és felhasználókezelés nélkül.',
    rootAccess: false,
    storable: true,
    summary: [
      'Állatok: olvasás, létrehozás, módosítás',
      'Egészségügy: olvasás, létrehozás, módosítás',
      'TNR: olvasás, létrehozás',
      'Pénzügy: olvasás',
      'Felhasználók: nincs',
    ],
  },
  FULL: {
    name: 'FULL / Teljes',
    description: 'Teljes csomag: hozzáférés minden modulhoz a szerepkör által engedett műveletek szerint.',
    rootAccess: false,
    storable: true,
    summary: ['Minden modul: a szerepkör jogosultságai szerint'],
  },
  ROOT: {
    name: 'ROOT / Rendszergazda',
    description: 'Rendszergazdai csomag: minden modul és Root mód hozzáférés.',
    rootAccess: true,
    storable: true,
    summary: ['Minden modul: korlátlan', 'Root mód: ROOT licenckulccsal aktiválható'],
  },
  SERVICE: {
    name: 'SERVICE / Szerviz',
    description: 'Ideiglenes, egyszer használatos távoli segítség kód Root mód aktiválásához. Nem menthető normál licencként.',
    rootAccess: true,
    storable: false,
    summary: ['Csak Root mód aktiválás (ideiglenes)', 'Nem tárolható normál licencként'],
  },
};

export function isUnrestrictedCapabilities(caps: LicenseCapabilities): boolean {
  return LICENSE_MODULES.every((module) =>
    LICENSE_ACTIONS.every((action) => caps.modules[module][action])
  );
}

function capabilitiesFromModules(
  tier: LicenseTier | null,
  modules: Record<LicenseModule, ModuleCapability>,
  flags?: { service?: boolean; rootMode?: boolean }
): LicenseCapabilities {
  return {
    tier,
    service: !!flags?.service,
    rootMode: !!flags?.rootMode,
    modules,
  };
}

/**
 * Resolves what the current license actually allows.
 *
 * - A locked/expired/missing license is read-only (writes are already blocked
 *   by the Dexie hooks; this also hides write actions in the UI).
 * - TRIAL and BASIC restrict modules/actions even if the user's role would
 *   otherwise grant them.
 * - SERVICE codes are never a valid stored license; if one is present in
 *   localStorage it is treated as locked.
 */
export function resolveLicenseCapabilities(
  tier: LicenseTier | null,
  status: 'valid' | 'grace' | 'locked'
): LicenseCapabilities {
  if (status === 'locked') {
    return capabilitiesFromModules(tier, buildModules(readOnlyModule));
  }

  switch (tier) {
    case 'TRIAL':
      return capabilitiesFromModules(
        tier,
        {
          animal: readOnlyModule(),
          health: readOnlyModule(),
          tnr: readOnlyModule(),
          finance: none(),
          users: none(),
        }
      );
    case 'BASIC':
      return capabilitiesFromModules(
        tier,
        {
          animal: cap(true, true, true, false),
          health: cap(true, true, true, false),
          tnr: cap(true, true, false, false),
          finance: cap(true, false, false, false),
          users: none(),
        }
      );
    case 'FULL':
      return capabilitiesFromModules(tier, buildModules(crud));
    case 'ROOT':
      return capabilitiesFromModules(tier, buildModules(crud), { rootMode: true });
    case 'SERVICE':
      return capabilitiesFromModules(tier, buildModules(none), { service: true, rootMode: true });
    default:
      return capabilitiesFromModules(null, buildModules(readOnlyModule));
  }
}

/**
 * Intersects the user's role permissions with the license capabilities.
 * Capabilities never grant new permissions, only restrict existing ones.
 */
export function applyLicenseCapabilities(
  permissions: UserPermissions,
  caps: LicenseCapabilities
): UserPermissions {
  if (isUnrestrictedCapabilities(caps)) {
    return permissions;
  }

  const result: UserPermissions = { ...permissions };

  for (const module of LICENSE_MODULES) {
    for (const action of LICENSE_ACTIONS) {
      const key = `${module}.${action}` as keyof GranularPermissions;
      result[key] = Boolean(permissions[key]) && caps.modules[module][action];
    }
  }

  const { animal, health, tnr, finance, users } = caps.modules;
  result.canAddCat = Boolean(permissions.canAddCat) && animal.create;
  result.canEditCat = Boolean(permissions.canEditCat) && animal.update;
  result.canDeleteCat = Boolean(permissions.canDeleteCat) && animal.delete;
  result.canManageMedical =
    Boolean(permissions.canManageMedical) &&
    (health.create || health.update || health.delete);
  result.canManageExpenses =
    Boolean(permissions.canManageExpenses) &&
    (finance.create || finance.update || finance.delete);
  result.canExportData =
    Boolean(permissions.canExportData) &&
    (animal.read || health.read || tnr.read || finance.read || users.read);
  result.canManageSettings = Boolean(permissions.canManageSettings) && users.update;
  result.canManageUsers =
    Boolean(permissions.canManageUsers) && (users.create || users.update || users.delete);
  result.canManageTnr =
    Boolean(permissions.canManageTnr) && (tnr.create || tnr.update || tnr.delete);

  return result;
}

export function getTierInfo(tier: LicenseTier | null): LicenseTierInfo | null {
  return tier ? LICENSE_TIER_INFO[tier] || null : null;
}
