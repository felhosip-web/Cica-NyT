import { createClient } from '@supabase/supabase-js';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../lib/db';
import {
  toSupabaseCat, fromSupabaseCat,
  toSupabaseFosterParent, fromSupabaseFosterParent,
  toSupabaseFosterSupply, fromSupabaseFosterSupply,
  toSupabaseFosterExpense, fromSupabaseFosterExpense,
  toSupabaseInventory, fromSupabaseInventory,
  toSupabaseFinance, fromSupabaseFinance,
  toSupabaseEvent, fromSupabaseEvent,
  toSupabaseTnr, fromSupabaseTnr,
  toSupabaseDonationCampaign, fromSupabaseDonationCampaign,
  toSupabaseDonationCampaignItem, fromSupabaseDonationCampaignItem
} from '../lib/mappers/supabase-mapper';
import { getLicenseStatus, LICENSE_STATUS_CHANGE_EVENT } from './licenseService';
import { runAsSystem } from '../lib/rbacContext';
import { logEvent } from '../utils/eventLog';
import { shouldApplyRemoteRecord } from '../utils/tombstoneConflict';
import { useToastStore } from '../store/useToastStore';

/**
 * Service for managing synchronization between local IndexedDB and Supabase cloud database
 */
export class SyncService {
    /**
     * Initializes the SyncService with device ID and sets up online/offline listeners
     */
    constructor() {
        this.supabase = null;
        this.deviceId = this.getOrCreateDeviceId();
        this.syncing = false;
        this.activeRequestControllers = new Set();

        this.initFromSettings();
        this.setupOnlineListener();
        this.setupLicenseListener();
    }

    /**
     * Initializes Supabase client from stored settings or environment variables
     */
    async initFromSettings() {
        let settings = await db.settings.get('main');
        if (!settings) settings = await db.settings.get('org');

        const url = settings?.supabaseUrl || import.meta.env.VITE_SUPABASE_URL;
        const key = settings?.supabaseKey || import.meta.env.VITE_SUPABASE_ANON_KEY;

        if (url && key) {
            try {
                this.supabase = createClient(url, key);
                console.log('[SyncService] Supabase client initialized');
            } catch (e) {
                console.error("[SyncService] Supabase init failed", e);
                this.supabase = null;
            }
        } else {
            this.supabase = null;
        }

        this.updateSyncUI();
    }

    /**
     * Retrieves or creates a unique device ID for tracking sync operations
     * @returns The device ID string stored in localStorage
     */
    getOrCreateDeviceId() {
        let id = localStorage.getItem('deviceId');
        if (!id) {
            id = uuidv4();
            localStorage.setItem('deviceId', id);
        }
        return id;
    }

    /**
     * Sets up event listeners for online/offline network status changes
     */
    setupOnlineListener() {
        window.addEventListener('online', () => {
            this.updateSyncUI();
            this.syncPending();
        });
        window.addEventListener('offline', () => {
            this.updateSyncUI();
        });
    }

    setupLicenseListener() {
        window.addEventListener(LICENSE_STATUS_CHANGE_EVENT, () => {
            if (this.isLicenseLocked()) {
                this.cancelInFlightRequests();
            }
        });
    }

    isLicenseLocked() {
        return getLicenseStatus().status === 'locked';
    }

    cancelInFlightRequests() {
        this.activeRequestControllers.forEach(controller => controller.abort());
        this.activeRequestControllers.clear();
    }

    async runLicenseGuardedRequest(requestFactory) {
        if (this.isLicenseLocked()) return null;

        const controller = new AbortController();
        this.activeRequestControllers.add(controller);

        try {
            if (this.isLicenseLocked()) return null;
            const result = await requestFactory(controller.signal);
            return this.isLicenseLocked() ? null : result;
        } finally {
            this.activeRequestControllers.delete(controller);
        }
    }

    /**
     * Updates the sync status UI indicator based on current connection and sync state
     */
    async updateSyncUI() {
        const dot = document.getElementById('sync-dot');
        const text = document.getElementById('sync-text');
        const queueEl = document.getElementById('sync-queue');

        if (!dot || !text) return;

        let pendingCount = 0;
        try {
            const catPending = await db.cats.where('syncStatus').equals('pending').count();
            let fosterPending = 0;
            if (db.fosterParents) {
                fosterPending += await db.fosterParents.where('syncStatus').equals('pending').count().catch(() => 0);
            }
            if (db.fosterSupplies) {
                fosterPending += await db.fosterSupplies.where('syncStatus').equals('pending').count().catch(() => 0);
            }
            if (db.fosterExpenses) {
                fosterPending += await db.fosterExpenses.where('syncStatus').equals('pending').count().catch(() => 0);
            }
            if (db.inventory) {
                fosterPending += await db.inventory.where('syncStatus').equals('pending').count().catch(() => 0);
            }
            if (db.finances) {
                fosterPending += await db.finances.where('syncStatus').equals('pending').count().catch(() => 0);
            }
            pendingCount = catPending + fosterPending;
        } catch (e) {
            console.error("[SyncService] Failed to get pending count", e);
        }

        if (queueEl) {
            if (pendingCount > 0) {
                queueEl.textContent = '(' + pendingCount + ')';
                queueEl.classList.remove('hidden');
            } else {
                queueEl.classList.add('hidden');
                queueEl.textContent = '';
            }
        }

        let settings = await db.settings.get('main');
        if (!settings) settings = await db.settings.get('org');
        const cloudEnabled = settings?.cloudEnabled ?? false;

        if (!cloudEnabled) {
            dot.className = 'w-2.5 h-2.5 rounded-full bg-gray-400 inline-block';
            text.textContent = 'Helyi (Felhő kikapcsolva)';
            return;
        }

        if (!navigator.onLine) {
            dot.className = 'w-2.5 h-2.5 rounded-full bg-yellow-500 inline-block';
            text.textContent = 'Offline';
            return;
        }

        if (!this.supabase) {
            dot.className = 'w-2.5 h-2.5 rounded-full bg-yellow-500 inline-block';
            text.textContent = 'Hiányzó API kulcs';
            return;
        }

        if (this.syncing) {
            dot.className = 'w-2.5 h-2.5 rounded-full bg-blue-500 inline-block animate-pulse';
            text.textContent = 'Szinkron...';
        } else {
            dot.className = 'w-2.5 h-2.5 rounded-full bg-green-500 inline-block';
            text.textContent = pendingCount > 0 ? 'Feltöltésre vár (' + pendingCount + ')' : 'Szinkronizálva (Supabase)';
        }
    }

    /**
     * Tests connection to Supabase with provided credentials
     * @param url - Supabase project URL
     * @param key - Supabase anonymous API key
     * @returns Object with success status and error message if failed
     */
    async testConnection(url, key) {
        if (!url || !key) {
            return { success: false, error: 'A Supabase URL és Anon API kulcs megadása kötelező.' };
        }
        try {
            const testClient = createClient(url, key);
            // Query cats table limit 1
            const { error } = await testClient.from('cats').select('id').limit(1);
            if (error && error.code !== 'PGRST116') {
                return { success: false, error: error.message || 'Kapcsolódási hiba az adatbázishoz.' };
            }
            return { success: true };
        } catch (e) {
            return { success: false, error: e.message || 'Sikertelen kapcsolódás.' };
        }
    }

    /**
     * Queues a cat record for synchronization to Supabase
     * @param cat - The cat object to sync
     */
    async queueSync(cat) {
        cat.updated = new Date().toISOString();
        cat.deviceId = this.deviceId;
        cat.syncStatus = 'pending';

        await db.cats.put(cat);

        if (navigator.onLine && this.supabase) {
            this.syncPending();
        } else {
            this.updateSyncUI();
        }
    }

    /**
     * Queues a foster-related record for synchronization
     * @param item - The item to sync (foster parent, supply, or expense)
     * @param table - The database table name
     */
    async queueFosterSync(item, table) {
        if (!db[table]) return;
        item.updatedAt = new Date().toISOString();
        item.syncStatus = 'pending';
        await db[table].put(item);

        if (navigator.onLine && this.supabase) {
            this.syncPending();
        } else {
            this.updateSyncUI();
        }
    }

    /**
     * Queues an inventory item for synchronization
     * @param item - The inventory item to sync
     */
    async queueInventorySync(item) {
        if (!db.inventory) return;
        item.updatedAt = new Date().toISOString();
        item.syncStatus = 'pending';
        const id = await db.inventory.put(item);
        item.id = id;

        if (navigator.onLine && this.supabase) {
            this.syncPending();
        } else {
            this.updateSyncUI();
        }
    }

    /**
     * Queues a finance record for synchronization
     * @param item - The finance item to sync
     */
    async queueFinanceSync(item) {
        if (!db.finances) return;
        item.updatedAt = new Date().toISOString();
        item.syncStatus = 'pending';
        const id = await db.finances.put(item);
        item.id = id;

        if (navigator.onLine && this.supabase) {
            this.syncPending();
        } else {
            this.updateSyncUI();
        }
    }

    /**
     * Synchronizes all pending records from local database to Supabase
     */
    async syncPending() {
        return runAsSystem(async () => {
        if (this.isLicenseLocked()) return;
        let settings = await db.settings.get('main');
        if (!settings) settings = await db.settings.get('org');

        if (!settings?.cloudEnabled) {
            this.updateSyncUI();
            return;
        }

        if (!this.supabase) {
            await this.initFromSettings();
        }

        if (!this.supabase || !navigator.onLine || this.syncing) return;

        this.syncing = true;
        this.updateSyncUI();

        logEvent({
            category: 'sync',
            action: 'sync.start',
            summary: 'Supabase felhő szinkronizáció elindítva',
        }).catch(() => {});

        try {
            // 1. Sync Pending Cats
            const pendingCats = await db.cats.where('syncStatus').equals('pending').toArray();
            for (const cat of pendingCats) {
                const result = await this.runLicenseGuardedRequest(signal => this.supabase
                    .from('cats')
                    .upsert(toSupabaseCat(cat))
                    .abortSignal(signal));
                if (!result) return;
                const { error } = result;

                if (!error) {
                    if (this.isLicenseLocked()) return;
                    await db.cats.update(cat.id, { syncStatus: 'synced' });
                } else {
                    console.error("[SyncService] Sync error:", error);
                }
            }

            // 2. Sync Pending Foster Parents
            if (db.fosterParents) {
                const pendingFosters = await db.fosterParents.where('syncStatus').equals('pending').toArray().catch(() => []);
                for (const foster of pendingFosters) {
                    const result = await this.runLicenseGuardedRequest(signal => this.supabase
                        .from('foster_parents')
                        .upsert(toSupabaseFosterParent(foster))
                        .abortSignal(signal));
                    if (!result) return;
                    const { error } = result;
                    if (!error) {
                        if (this.isLicenseLocked()) return;
                        await db.fosterParents.update(foster.id, { syncStatus: 'synced' });
                    } else {
                        console.error("[SyncService] Sync foster parent error:", error);
                    }
                }
            }

            // 7. Sync Pending Events
            if (db.events) {
                const pendingEvents = await db.events.where('syncStatus').equals('pending').toArray().catch(() => []);
                for (const ev of pendingEvents) {
                    const result = await this.runLicenseGuardedRequest(signal => this.supabase
                        .from('events')
                        .upsert(toSupabaseEvent(ev))
                        .abortSignal(signal));
                    if (!result) return;
                    const { error } = result;
                    if (!error) {
                        if (this.isLicenseLocked()) return;
                        await db.events.update(ev.id, { syncStatus: 'synced' });
                    } else {
                        console.error("[SyncService] Sync events error:", error);
                    }
                }
            }

            // 8. Sync Pending TNR
            if (db.tnr) {
                const pendingTnr = await db.tnr.where('syncStatus').equals('pending').toArray().catch(() => []);
                for (const tnr of pendingTnr) {
                    const result = await this.runLicenseGuardedRequest(signal => this.supabase
                        .from('tnr_records')
                        .upsert(toSupabaseTnr(tnr))
                        .abortSignal(signal));
                    if (!result) return;
                    const { error } = result;
                    if (!error) {
                        if (this.isLicenseLocked()) return;
                        await db.tnr.update(tnr.id, { syncStatus: 'synced' });
                    } else {
                        console.error("[SyncService] Sync TNR error:", error);
                    }
                }
            }

            // 9. Sync Pending Donation Campaigns
            if (db.donationCampaigns) {
                const pendingCampaigns = await db.donationCampaigns.where('syncStatus').equals('pending').toArray().catch(() => []);
                for (const camp of pendingCampaigns) {
                    const result = await this.runLicenseGuardedRequest(signal => this.supabase
                        .from('donation_campaigns')
                        .upsert(toSupabaseDonationCampaign(camp))
                        .abortSignal(signal));
                    if (!result) return;
                    const { error } = result;
                    if (!error) {
                        if (this.isLicenseLocked()) return;
                        await db.donationCampaigns.update(camp.id, { syncStatus: 'synced' });
                    } else {
                        console.error("[SyncService] Sync donation campaigns error:", error);
                    }
                }
            }

            // 10. Sync Pending Donation Campaign Items
            if (db.donationCampaignItems) {
                const pendingItems = await db.donationCampaignItems.where('syncStatus').equals('pending').toArray().catch(() => []);
                for (const item of pendingItems) {
                    const result = await this.runLicenseGuardedRequest(signal => this.supabase
                        .from('donation_campaign_items')
                        .upsert(toSupabaseDonationCampaignItem(item))
                        .abortSignal(signal));
                    if (!result) return;
                    const { error } = result;
                    if (!error) {
                        if (this.isLicenseLocked()) return;
                        await db.donationCampaignItems.update(item.id, { syncStatus: 'synced' });
                    } else {
                        console.error("[SyncService] Sync donation campaign items error:", error);
                    }
                }
            }

            // 3. Sync Pending Foster Supplies
            if (db.fosterSupplies) {
                const pendingSupplies = await db.fosterSupplies.where('syncStatus').equals('pending').toArray().catch(() => []);
                for (const supply of pendingSupplies) {
                    const result = await this.runLicenseGuardedRequest(signal => this.supabase
                        .from('foster_supplies')
                        .upsert(toSupabaseFosterSupply(supply))
                        .abortSignal(signal));
                    if (!result) return;
                    const { error } = result;
                    if (!error) {
                        if (this.isLicenseLocked()) return;
                        await db.fosterSupplies.update(supply.id, { syncStatus: 'synced' });
                    } else {
                        console.error("[SyncService] Sync foster supply error:", error);
                    }
                }
            }

            // 4. Sync Pending Foster Expenses
            if (db.fosterExpenses) {
                const pendingExpenses = await db.fosterExpenses.where('syncStatus').equals('pending').toArray().catch(() => []);
                for (const exp of pendingExpenses) {
                    const result = await this.runLicenseGuardedRequest(signal => this.supabase
                        .from('foster_expenses')
                        .upsert(toSupabaseFosterExpense(exp))
                        .abortSignal(signal));
                    if (!result) return;
                    const { error } = result;
                    if (!error) {
                        if (this.isLicenseLocked()) return;
                        await db.fosterExpenses.update(exp.id, { syncStatus: 'synced' });
                    } else {
                        console.error("[SyncService] Sync foster expense error:", error);
                    }
                }
            }

            // 5. Sync Pending Inventory Items
            if (db.inventory) {
                const pendingInv = await db.inventory.where('syncStatus').equals('pending').toArray().catch(() => []);
                for (const inv of pendingInv) {
                    const result = await this.runLicenseGuardedRequest(signal => this.supabase
                        .from('inventory')
                        .upsert(toSupabaseInventory(inv))
                        .abortSignal(signal));
                    if (!result) return;
                    const { error } = result;
                    if (!error) {
                        if (this.isLicenseLocked()) return;
                        await db.inventory.update(inv.id, { syncStatus: 'synced' });
                    } else {
                        console.error("[SyncService] Sync inventory error:", error);
                    }
                }
            }

            // 6. Sync Pending Finances Items
            if (db.finances) {
                const pendingFinances = await db.finances.where('syncStatus').equals('pending').toArray().catch(() => []);
                for (const fin of pendingFinances) {
                    const result = await this.runLicenseGuardedRequest(signal => this.supabase
                        .from('finances')
                        .upsert(toSupabaseFinance(fin))
                        .abortSignal(signal));
                    if (!result) return;
                    const { error } = result;
                    if (!error) {
                        if (this.isLicenseLocked()) return;
                        await db.finances.update(fin.id, { syncStatus: 'synced' });
                    } else {
                        console.error("[SyncService] Sync finances error:", error);
                    }
                }
            }

            logEvent({
                category: 'sync',
                action: 'sync.success',
                summary: 'Supabase felhő szinkronizáció sikeresen befejeződött',
            }).catch(() => {});

        } catch (e: any) {
            if (!this.isLicenseLocked()) {
                console.error("[SyncService] Sync process failed", e);
                logEvent({
                    category: 'sync',
                    action: 'sync.fail',
                    level: 'warn',
                    ok: false,
                    summary: `Supabase szinkronizációs hiba: ${e?.message || e}`,
                    errorMessage: e?.message,
                }).catch(() => {});
            }
        } finally {
            this.syncing = false;
            this.updateSyncUI();
        }
        });
    }

    /**
     * Pulls remote records from Supabase and updates local database with newer versions
     */
    async pullRemote() {
        return runAsSystem(async () => {
        if (this.isLicenseLocked()) return;
        let settings = await db.settings.get('main');
        if (!settings) settings = await db.settings.get('org');

        if (!settings?.cloudEnabled || !this.supabase || !navigator.onLine) return;

        try {
            // Pull Cats
            const catResult = await this.runLicenseGuardedRequest(signal => this.supabase
                .from('cats')
                .select('*')
                .abortSignal(signal));
            if (!catResult) return;
            const { data: catData, error: catErr } = catResult;
            if (!catErr && Array.isArray(catData)) {
                for (const remoteCat of catData) {
                    const localCat = await db.cats.get(remoteCat.id);
                    const mappedCat = fromSupabaseCat(remoteCat);
                    if (shouldApplyRemoteRecord(localCat, mappedCat)) {
                        if (this.isLicenseLocked()) return;
                        await db.cats.put(mappedCat);
                    }
                }
            }

            // Pull Foster Parents
            if (db.fosterParents) {
                const fosterResult = await this.runLicenseGuardedRequest(signal => this.supabase
                    .from('foster_parents')
                    .select('*')
                    .abortSignal(signal));
                if (!fosterResult) return;
                const { data: fosterData, error: fosterErr } = fosterResult;
                if (!fosterErr && Array.isArray(fosterData)) {
                    for (const remoteFoster of fosterData) {
                        const localFoster = await db.fosterParents.get(remoteFoster.id);
                        const mappedFoster = fromSupabaseFosterParent(remoteFoster);
                        if (shouldApplyRemoteRecord(localFoster, mappedFoster)) {
                            if (this.isLicenseLocked()) return;
                            await db.fosterParents.put(mappedFoster);
                        }
                    }
                }
            }

            // Pull Inventory
            if (db.inventory) {
                const inventoryResult = await this.runLicenseGuardedRequest(signal => this.supabase
                    .from('inventory')
                    .select('*')
                    .abortSignal(signal));
                if (!inventoryResult) return;
                const { data: invData, error: invErr } = inventoryResult;
                if (!invErr && Array.isArray(invData)) {
                    for (const remoteInv of invData) {
                        const localInv = await db.inventory.get(remoteInv.id);
                        const mappedInv = fromSupabaseInventory(remoteInv);
                        if (shouldApplyRemoteRecord(localInv, mappedInv)) {
                            if (this.isLicenseLocked()) return;
                            await db.inventory.put(mappedInv);
                        }
                    }
                }
            }

            // Pull Finances
            if (db.finances) {
                const finResult = await this.runLicenseGuardedRequest(signal => this.supabase
                    .from('finances')
                    .select('*')
                    .abortSignal(signal));
                if (!finResult) return;
                const { data: finData, error: finErr } = finResult;
                if (!finErr && Array.isArray(finData)) {
                    for (const remoteFin of finData) {
                        const localFin = await db.finances.get(remoteFin.id);
                        const mappedFin = fromSupabaseFinance(remoteFin);
                        if (shouldApplyRemoteRecord(localFin, mappedFin)) {
                            if (this.isLicenseLocked()) return;
                            await db.finances.put(mappedFin);
                        }
                    }
                }
            }

            // Pull Foster Supplies
            if (db.fosterSupplies) {
                const supplyResult = await this.runLicenseGuardedRequest(signal => this.supabase
                    .from('foster_supplies')
                    .select('*')
                    .abortSignal(signal));
                if (!supplyResult) return;
                const { data: supData, error: supErr } = supplyResult;
                if (!supErr && Array.isArray(supData)) {
                    for (const remoteSup of supData) {
                        const localSup = await db.fosterSupplies.get(remoteSup.id);
                        const mappedSup = fromSupabaseFosterSupply(remoteSup);
                        if (shouldApplyRemoteRecord(localSup, mappedSup)) {
                            if (this.isLicenseLocked()) return;
                            await db.fosterSupplies.put(mappedSup);
                        }
                    }
                }
            }

            // Pull Foster Expenses
            if (db.fosterExpenses) {
                const expResult = await this.runLicenseGuardedRequest(signal => this.supabase
                    .from('foster_expenses')
                    .select('*')
                    .abortSignal(signal));
                if (!expResult) return;
                const { data: expData, error: expErr } = expResult;
                if (!expErr && Array.isArray(expData)) {
                    for (const remoteExp of expData) {
                        const localExp = await db.fosterExpenses.get(remoteExp.id);
                        const mappedExp = fromSupabaseFosterExpense(remoteExp);
                        if (shouldApplyRemoteRecord(localExp, mappedExp)) {
                            if (this.isLicenseLocked()) return;
                            await db.fosterExpenses.put(mappedExp);
                        }
                    }
                }
            }

            // Pull Events
            if (db.events) {
                const evResult = await this.runLicenseGuardedRequest(signal => this.supabase
                    .from('events')
                    .select('*')
                    .abortSignal(signal));
                if (!evResult) return;
                const { data: evData, error: evErr } = evResult;
                if (!evErr && Array.isArray(evData)) {
                    for (const remoteEv of evData) {
                        const localEv = await db.events.get(remoteEv.id);
                        const mappedEv = fromSupabaseEvent(remoteEv);
                        if (shouldApplyRemoteRecord(localEv, mappedEv)) {
                            if (this.isLicenseLocked()) return;
                            await db.events.put(mappedEv);
                        }
                    }
                }
            }

            // Pull TNR Records
            if (db.tnr) {
                const tnrResult = await this.runLicenseGuardedRequest(signal => this.supabase
                    .from('tnr_records')
                    .select('*')
                    .abortSignal(signal));
                if (!tnrResult) return;
                const { data: tnrData, error: tnrErr } = tnrResult;
                if (!tnrErr && Array.isArray(tnrData)) {
                    for (const remoteTnr of tnrData) {
                        const localTnr = await db.tnr.get(remoteTnr.id);
                        const mappedTnr = fromSupabaseTnr(remoteTnr);
                        if (shouldApplyRemoteRecord(localTnr, mappedTnr)) {
                            if (this.isLicenseLocked()) return;
                            await db.tnr.put(mappedTnr);
                        }
                    }
                }
            }

            // Pull Donation Campaigns
            if (db.donationCampaigns) {
                const campResult = await this.runLicenseGuardedRequest(signal => this.supabase
                    .from('donation_campaigns')
                    .select('*')
                    .abortSignal(signal));
                if (!campResult) return;
                const { data: campData, error: campErr } = campResult;
                if (!campErr && Array.isArray(campData)) {
                    for (const remoteCamp of campData) {
                        const localCamp = await db.donationCampaigns.get(remoteCamp.id);
                        const mappedCamp = fromSupabaseDonationCampaign(remoteCamp);
                        if (shouldApplyRemoteRecord(localCamp, mappedCamp)) {
                            if (this.isLicenseLocked()) return;
                            await db.donationCampaigns.put(mappedCamp);
                        }
                    }
                }
            }

            // Pull Donation Campaign Items
            if (db.donationCampaignItems) {
                const itemResult = await this.runLicenseGuardedRequest(signal => this.supabase
                    .from('donation_campaign_items')
                    .select('*')
                    .abortSignal(signal));
                if (!itemResult) return;
                const { data: itemData, error: itemErr } = itemResult;
                if (!itemErr && Array.isArray(itemData)) {
                    for (const remoteItem of itemData) {
                        const localItem = await db.donationCampaignItems.get(remoteItem.id);
                        const mappedItem = fromSupabaseDonationCampaignItem(remoteItem);
                        if (shouldApplyRemoteRecord(localItem, mappedItem)) {
                            if (this.isLicenseLocked()) return;
                            await db.donationCampaignItems.put(mappedItem);
                        }
                    }
                }
            }
        } catch (e) {
            if (!this.isLicenseLocked()) {
                console.error("[SyncService] Pull remote failed", e);
            }
        }
        });
    }
}

export const syncService = new SyncService();
