import Dexie from 'dexie';
import fakeIndexedDB from 'fake-indexeddb';
import fakeIDBKeyRange from 'fake-indexeddb/lib/FDBKeyRange';

let isIndexedDBAvailable = false;
try {
    if (typeof indexedDB !== 'undefined' && indexedDB !== null) {
        // Synchronously try to invoke .open which will throw a SecurityError in sandboxed iframes
        const testRequest = indexedDB.open('__sandbox_test_db__');
        if (testRequest) {
            isIndexedDBAvailable = true;
        }
    }
} catch (e) {
    console.warn("IndexedDB test failed with SecurityError, using fake-indexeddb fallback:", e);
    isIndexedDBAvailable = false;
}

let dbInstance;

if (globalThis.__dbInstance) {
    dbInstance = globalThis.__dbInstance;
} else {
    const dbOptions: { indexedDB?: any, IDBKeyRange?: any } = {};
    if (!isIndexedDBAvailable) {
        console.warn("IndexedDB is blocked or unavailable in this environment (likely due to cross-origin iframe sandboxing in AI Studio). Falling back to in-memory fake-indexeddb database!");
        dbOptions.indexedDB = fakeIndexedDB;
        dbOptions.IDBKeyRange = fakeIDBKeyRange;
    }

    dbInstance = new Dexie('CicaNyT', dbOptions);
    globalThis.__dbInstance = dbInstance;
}

try {
    if (!dbInstance.isOpen()) {
        dbInstance.version(1).stores({
          cats: 'id, sorszam, nev, ivar, szin, szuletes, created, syncStatus',
          oltások: 'id, catId, datum',
          tesztek: 'id, catId, datum',
          kezelesek: 'id, catId, datum',
          meta: 'key'
        });

        dbInstance.version(2).stores({
          cats: 'id, sorszam, nev, ivar, szin, szuletes, created, syncStatus, status, gazdisDate, gazdisPerson'
        });

        dbInstance.version(3).stores({
          settings: 'id'
        });

        dbInstance.version(4).stores({
          cats: 'id, sorszam, nev, ivar, szin, szuletes, created, syncStatus, status, gazdisDate, gazdisPerson, intakeType'
        });

        dbInstance.version(5).stores({
          cats: 'id, sorszam, nev, ivar, szin, szuletes, created, syncStatus, status, gazdisDate, gazdisPerson, intakeType, hasKiskonyv'
        });

        dbInstance.version(6).stores({}); // Dexie allows empty schema updates just to bump version

        dbInstance.version(7).stores({
          cats: 'id, sorszam, nev, ivar, szin, szuletes, created, syncStatus, status, gazdisDate, gazdisPerson, intakeType, hasKiskonyv, chipNumber, chipDate, chipLocation',
          events: '++id, catId, type, date, status, createdAt'
        }).upgrade(tx => {
          return tx.cats.toCollection().modify(cat => {
            if (cat.chipNumber === undefined) cat.chipNumber = null;
            if (cat.chipDate === undefined) cat.chipDate = null;
            if (cat.chipLocation === undefined) cat.chipLocation = null;
          });
        });

        dbInstance.version(8).stores({
          cats: 'id, sorszam, nev, ivar, szin, szuletes, created, syncStatus, status, gazdisDate, gazdisPerson, intakeType, hasKiskonyv, chipNumber, chipDate, chipLocation, isSpayed'
        }).upgrade(tx => {
          return tx.cats.toCollection().modify(cat => {
            if (cat.isSpayed === undefined) cat.isSpayed = false;
            if (cat.spayedDate === undefined) cat.spayedDate = null;
            if (cat.spayedLocation === undefined) cat.spayedLocation = null;
          });
        });

        dbInstance.version(9).stores({
          tnr: 'id, locationTrapped, dateTrapped, trappedBy, clinicLocation, surgeonName, locationReleased, status, createdAt'
        });

        dbInstance.version(10).stores({
          eventTemplates: '++id, name, type, defaultTitle, category, isBuiltIn'
        });

        dbInstance.version(11).stores({
          cats: 'id, sorszam, nev, ivar, szin, szuletes, created, syncStatus, status, gazdisDate, gazdisPerson, intakeType, hasKiskonyv, chipNumber, chipDate, chipLocation, isSpayed, fosterId',
          fosterParents: 'id, name, phone, city, status, maxCapacity, createdAt',
          fosterSupplies: '++id, fosterId, type, item, date, status',
          fosterExpenses: '++id, fosterId, catId, category, amount, date'
        });

        dbInstance.version(12).stores({
          inventory: '++id, direction, itemType, sourceType, date, sourceOrRecipient, syncStatus, createdAt'
        });

        dbInstance.version(13).stores({
          autoBackups: '++id, timestamp, format, recordCount, triggerReason'
        });

        dbInstance.version(14).stores({
          finances: '++id, type, category, amount, date, catId, fosterId, status, paymentMethod, createdAt'
        });

        dbInstance.version(15).stores({
          cat_weights: '++id, catId, weight, date, createdAt'
        });

        dbInstance.version(16).stores({
          finances: '++id, type, category, amount, date, catId, fosterId, status, paymentMethod, taxYear, createdAt'
        });

        dbInstance.version(17).stores({
          donationCampaigns: '++id, name, startDate, status, location, syncStatus, createdAt',
          donationCampaignItems: '++id, campaignId, category, createdAt'
        });

        dbInstance.version(18).stores({
          audit_events: 'id, ts, level, category, userId, action'
        });

        dbInstance.version(19).stores({
          cats: 'id, sorszam, nev, ivar, szin, szuletes, created, syncStatus, status, gazdisDate, gazdisPerson, intakeType, hasKiskonyv, chipNumber, chipDate, chipLocation, isSpayed, fosterId, deletedAt',
          finances: '++id, type, category, amount, date, catId, fosterId, status, paymentMethod, taxYear, createdAt, syncStatus, deletedAt',
          inventory: '++id, direction, itemType, sourceType, date, sourceOrRecipient, syncStatus, createdAt, deletedAt',
          fosterParents: 'id, name, phone, city, status, maxCapacity, createdAt, syncStatus, deletedAt',
          fosterSupplies: '++id, fosterId, type, item, date, status, syncStatus, deletedAt',
          fosterExpenses: '++id, fosterId, catId, category, amount, date, syncStatus, deletedAt',
          donationCampaigns: '++id, name, startDate, status, location, syncStatus, createdAt, deletedAt',
          donationCampaignItems: '++id, campaignId, category, createdAt, deletedAt',
          events: '++id, catId, type, date, status, createdAt, deletedAt',
          tnr: 'id, locationTrapped, dateTrapped, trappedBy, clinicLocation, surgeonName, locationReleased, status, createdAt, deletedAt'
        }).upgrade(async tx => {
          const tables = ['cats', 'finances', 'inventory', 'fosterParents', 'fosterSupplies', 'fosterExpenses', 'donationCampaigns', 'donationCampaignItems', 'events', 'tnr'];
          for (const tableName of tables) {
            if (tx.table(tableName)) {
              await tx.table(tableName).toCollection().modify((row: any) => {
                if (row.deletedAt === undefined) row.deletedAt = null;
                if (row.deletedBy === undefined) row.deletedBy = null;
              });
            }
          }
        });

    }
} catch (e) {
    console.warn("Failed to define versions because the database is already open/initialized:", e);
}

import { getLicenseStatus } from '../services/licenseService';
import { useAppStore } from '../store/useAppStore';
import { useToastStore } from '../store/useToastStore';
import { isSystemWrite } from './rbacContext';

const LICENSE_EXEMPT_TABLES = new Set(['audit_events', 'meta']);

type RbacModule = 'animal' | 'health' | 'tnr' | 'finance';

const RBAC_TABLE_MODULES: Record<string, RbacModule> = {
    cats: 'animal',
    cat_weights: 'health',
    events: 'health',
    eventTemplates: 'health',
    tnr: 'tnr',
    finances: 'finance',
    fosterParents: 'animal',
    fosterSupplies: 'animal',
    fosterExpenses: 'finance',
    inventory: 'animal',
    donationCampaigns: 'finance',
    donationCampaignItems: 'finance',
};

function assertRbacAllowed(
    tableName: string,
    action: 'create' | 'update' | 'delete',
    mods?: Record<string, unknown>
) {
    if (isSystemWrite()) return;

    const moduleName = RBAC_TABLE_MODULES[tableName];
    if (!moduleName) return;

    const state = useAppStore.getState();
    if (state.isRootMode) return;

    // Sync status updates are bookkeeping, not a user data modification.
    if (action === 'update' && mods && typeof mods === 'object') {
        const keys = Object.keys(mods);
        if (keys.length > 0 && keys.every((key) => key === 'syncStatus')) {
            return;
        }
    }

    // Soft delete writes `deletedAt` via update/put; require the module's
    // delete permission instead of the weaker update permission.
    const isSoftDelete =
        action === 'update' &&
        !!mods &&
        Object.prototype.hasOwnProperty.call(mods, 'deletedAt') &&
        mods.deletedAt !== null &&
        mods.deletedAt !== undefined;
    const effectiveAction: 'create' | 'update' | 'delete' = isSoftDelete ? 'delete' : action;

    const permissions = state.getCurrentUserPermissions();
    const permissionKey = `${moduleName}.${effectiveAction}` as keyof typeof permissions;

    if (!permissions[permissionKey]) {
        const actionLabels: Record<typeof action, string> = {
            create: 'létrehozás',
            update: 'módosítás',
            delete: 'törlés',
        };
        const message = `Nincs jogosultságod ehhez a művelethez (${moduleName}.${effectiveAction} ${actionLabels[effectiveAction]}).`;
        useToastStore.getState().showWarning(message);
        throw new Error(message);
    }
}

// Add hooks to prevent writes if license is locked or RBAC denies the action
dbInstance.on('ready', () => {
    dbInstance.tables.forEach(table => {
        if (LICENSE_EXEMPT_TABLES.has(table.name)) return;

        table.hook('creating', function (primKey, obj, trans) {
            const isRootActive = useAppStore.getState().isRootMode;
            if (getLicenseStatus().status === 'locked' && !isRootActive) {
                if (typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('licenseLockedToast'));
                }
                throw new Error('Nincs érvényes licenc. Új adat mentése megtagadva.');
            }
            assertRbacAllowed(table.name, 'create');
        });
        table.hook('updating', function (mods, primKey, obj, trans) {
            const isRootActive = useAppStore.getState().isRootMode;
            if (getLicenseStatus().status === 'locked' && !isRootActive) {
                if (typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('licenseLockedToast'));
                }
                throw new Error('Nincs érvényes licenc. Módosítás megtagadva.');
            }
            assertRbacAllowed(table.name, 'update', mods as Record<string, unknown>);
        });
        table.hook('deleting', function (primKey, obj, trans) {
            const isRootActive = useAppStore.getState().isRootMode;
            if (getLicenseStatus().status === 'locked' && !isRootActive) {
                if (typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('licenseLockedToast'));
                }
                throw new Error('Nincs érvényes licenc. Törlés megtagadva.');
            }
            assertRbacAllowed(table.name, 'delete');
        });
    });
});

export const db = dbInstance;
