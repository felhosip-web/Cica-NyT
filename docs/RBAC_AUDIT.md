# RBAC, Szerepkör és SQL RLS Audit Jelentés - Cica-NyT

**Dátum:** 2025. május
**Verzió:** 2.26.0
**Alkalmazás:** Cica-NyT (Macskamenhely & Gondozó Nyilvántartó)

---

## 1. Összefoglaló (Summary)

A Cica-NyT több-felhasználós jogosultsági modelljének (RBAC), a vizuális UI összetevőknek, a futásidejű ellenőrzéseknek (runtime enforcement) és a Supabase PostgreSQL SQL/RLS generátornak (`generateFullSupabaseSchemaSql()`) átfogó auditja megtörtént.

### Általános Státusz
- **Szerepkör modell és típusok (TS Types):** ⚠️ FIGYELMEZTETÉS / 🔴 HIBA (Eltérés volt a kód szerinti role ID-k és az SQL seed adatok között)
- **Vizuális UI (Matrix & Drag-and-Drop Canvas):** 🔴 HIBA (Pénzügyek modul táblaneve hibásan `expenses`-ként szerepelt `finances` helyett, illetve új felhasználó létrehozásakor `caregiver` érvénytelen alapértelmezés volt beállítva)
- **Futásidejű érvényesítés (Runtime Enforcement):** ⚠️ FIGYELMEZTETÉS (A kliens UI alapvetően szűri a művelet gombokat, de bizonyos írási útvonalak közvetlenül IndexedDB-be írnak kliensoldali előzetes `hasPermission` ellenőrzés nélkül; a Supabase RLS és a licenc soft-lock védi az adatintegritást)
- **SQL / RLS Generátor (`supabaseFullSchema.ts`):** 🔴 HIBA (A role ID-k nagybetűsek voltak ('ROOT', 'OWNER', 'STAFF'), hiányzott 3 gyári szerepkör seed-je ('foster', 'volunteer', 'guest'), valamint 8 másodlagos tábla RLS házirend nélkül szerepelt, ami Supabase-ben letiltotta volna az ezekhez való hozzáférést)

---

## 2. Szerepkörök és Szintek (Role Model & Hierarchy)

### Rendszer Szerepkörök
A rendszer 6 fő szerepkört definiál a `src/types.ts` állományban (`DEFAULT_ROLES`):
1. **👑 ROOT (`root`):** Főadminisztrátor. Korlátlan hozzáférés minden modulhoz, adatbázishoz és beállításhoz.
2. **🏆 OWNER (`owner`):** Menhely vezető. Teljes üzleti CRUD hozzáférés minden modulra (`animal`, `health`, `tnr`, `finance`, `users`).
3. **🩺 STAFF (`staff`):** Munkatárs / Gondozó. Állatok CRUD, Egészségügy CRUD, TNR CRUD, Pénzügy olvasás (READ), Felhasználókezelés NÉLKÜL.
4. **🏡 FOSTER (`foster`):** Ideiglenes befogadó. Állatok R/U, Egészségügy R/C/U, TNR R.
5. **🤝 VOLUNTEER (`volunteer`):** Önkéntes. Állatok R/U, Egészségügy R, TNR R/C.
6. **👁️ GUEST (`guest` font):** Vendég. Kizárólag olvasási jog (R).

### Megállapítások:
- **ID vs. Code konzisztencia:** A kliens oldalon a role azonosítója csupa kisbetűs string (`id: 'root'`, `'owner'`, `'staff'`, `'foster'`, `'volunteer'`, `'guest'`), míg a `code` tulajdonság nagybetűs (`'ROOT'`, `'OWNER'`, stb.). A kliens kód megfelelően kezeli a felülbírálásokat és a gyári szerepköri visszaállításokat.
- **`getCurrentUserPermissions()` működése:** Megfelelő sorrendben értékeli ki a jogosultságokat:
  1. Ha `multiUserModeEnabled === false` VAGY `isRootMode === true` -> Korlátlan jogosultság (`DEFAULT_PERMISSIONS_FULL`).
  2. Ha a felhasználó `user_root` vagy `roleId === 'root'` -> Korlátlan jogosultság.
  3. Alapértelmezett szerepköri matrac kiolvasása (`roles.find(...)`).
  4. Egyedi felhasználói felülbírálások (`customPermissionsOverride`) összefésülése a szerepköri alapértékekkel.

---

## 3. Vizuális UI (Visual RBAC UI & Canvas)

### Modulok és Mátrix
A vizuális felület (`UserPermissionsManager`, `SupabaseRbacSection`, `VisualRbacCanvasModal`) az alábbi modulkulcsokat jeleníti meg:
- `animal` (Állatnyilvántartás) -> `cats` tábla
- `health` (Egészségügyi lapok) -> `events` tábla
- `tnr` (TNR műveletek) -> `tnr_records` tábla
- `finance` (Pénzügyek) -> `finances` tábla
- `users` (Felhasználók & Rendszer) -> `app_users` tábla

### Feltárt hibák a Vizuális UI-ban:
1. **Táblanév inkonzisztencia (P0):** A `SupabaseRbacSection.tsx` és a `VisualRbacCanvasModal.tsx` komponensekben a `finance` modulhoz tartozó táblanév hibásan `expenses` néven szerepelt a valós PostgreSQL/Dexie `finances` tábla helyett.
2. **Új felhasználó szerepkör alapértelmezése (P1):** A `UserPermissionsManager.tsx` komponensben az új felhasználó létrehozásakor a kezdeti szerepkör `caregiver` stringre volt állítva, amely nem létezik a `DEFAULT_ROLES` tömbben.

---

## 4. Futásidejű Érvényesítés (Runtime Enforcement Gaps)

### Megállapítások:
1. **Gombok és gátak:** A kártyákon, listákon és nézeteken (pl. `CatCard`, `TnrCard`, `TnrView`, `EventsListView`) a szerkesztési, rögzítési és törlési gombok megfelelően a `getCurrentUserPermissions()` által visszaadott jelzőkhöz (`canManageTnr`, `canManageMedical`, `canEditCat`, stb.) vannak kötve.
2. **Kliensoldali IndexedDB írások:** Mivel a Cica-NyT offline-first architektúrájú PWA, a helyi IndexedDB (`db.cats`, `db.events`, stb.) tranzakciók a böngészőben futnak. A licence 'soft-lock' (Dexie hook-ok) letiltja az írást érvénytelen licenc esetén, míg a több-felhasználós módban az UI védelme akadályozza meg a jogosulatlan gombok megjelenését. A Supabase felhő szinkronizáció során a PostgreSQL RLS házirendek (`check_user_permission()`) garantálják az adatbázis szintű biztonságot.

---

## 5. SQL Séma és RLS Generátor Megállapítások (`supabaseFullSchema.ts`)

A `generateFullSupabaseSchemaSql()` segédfüggvény állítja elő a Supabase Dashboard SQL Editor-jába illeszthető komplett DDL és RLS scriptet.

### Kritikus (P0) talált hibák az SQL generátorban:
1. **Szerepkör Seed ID Mismatches:**
   - Az SQL script `INSERT INTO public.app_roles (id, ...)` szakasza nagybetűs azonosítókat tárolt el (`'ROOT'`, `'OWNER'`, `'STAFF'`).
   - Ezzel szemben a kliens alkalmazásban `app_users.role_id` értékei kisbetűsek (`'root'`, `'owner'`, `'staff'`).
   - A `check_user_permission()` PL/pgSQL függvény a `LEFT JOIN public.app_roles r ON u.role_id = r.id` lekérdezéssel ellenőrzi a jogokat. A kis- és nagybetűs eltérés miatt a JOIN sikertelen volt, így minden nem-root felhasználó jogosultság-ellenőrzése megtagadást (FALSE) adott vissza.
2. **Hiányzó Gyári Szerepkörök:**
   - Az SQL seed csak 3 szerepkört szúrt be (`ROOT`, `OWNER`, `STAFF`). A `foster`, `volunteer` és `guest` szerepkörök hiányoztak az `app_roles` táblából.
3. **Hiányzó RLS Házirendek (Missing RLS Policies):**
   - A script mind a 16 táblára bekapcsolta a Row Level Security-t (`ENABLE ROW LEVEL SECURITY`), de csak 8 táblához hozott létre `CREATE POLICY` szabályokat.
   - A PostgreSQL RLS alapértelmezetten mindent tilt (DEFAULT DENY), ha az RLS be van kapcsolva, de nincs hozzá illeszkedő policy. Így a `foster_supplies`, `foster_expenses`, `cat_weights`, `donation_campaign_items`, `event_templates`, `auto_backups`, `settings` és `app_roles` táblák teljesen elérhetetlenné váltak a Supabase API-n keresztül.

---

## 6. Elvégzett Javítások (Applied Critical Fixes in v2.26.0)

A feltárt P0/P1 hibák hiánytalanul javításra kerültek a kódbázisban:

1. **`src/utils/supabaseFullSchema.ts` Frissítése (P0 Fix):**
   - A szerepkör seed azonosítók frissítve csupa kisbetűs értékekre (`'root'`, `'owner'`, `'staff'`, `'foster'`, `'volunteer'`, `'guest'`).
   - Mind a 6 gyári szerepkör beszúrásra kerül az `app_roles` táblába a `DEFAULT_ROLES` pontos engedély mátrixával.
   - Hiánytalan RLS házirendek hozzáadva az összes másodlagos táblához (`foster_supplies`, `foster_expenses`, `cat_weights`, `donation_campaign_items`, `event_templates`, `auto_backups`, `settings`, `app_roles`).

2. **Táblanév Igazítás RBAC UI Komponensekben (P0 Fix):**
   - `SupabaseRbacSection.tsx` és `VisualRbacCanvasModal.tsx` állományokban az `expenses` táblanév javítva `finances` névre.

3. **Új Felhasználó Alapértelmezett Szerepkör Javítása (P1 Fix):**
   - `UserPermissionsManager.tsx`-ben az új felhasználó alapértelmezett szerepköre `'staff'`-ra módosítva.

4. **Verziófrissítés:**
   - Az alkalmazás verziója 2.26.0-ra frissítve, szinkronizálva az összes kapcsolódó állományban (`package.json`, `index.html`, `public/changelog.json`, `public/version.json`, `public/service-worker.js`, `src/version.ts`).

---

## 7. Összegző Prioritási Mátrix (Priority Action Items)

| Prioritás | Terület | Probléma Leírása | Státusz |
| :--- | :--- | :--- | :--- |
| **P0** | SQL RLS | Role ID mismatch ('ROOT' vs 'root') a seed beszúrásban | ✅ JAVÍTVA (v2.26.0) |
| **P0** | SQL RLS | Hiányzó 3 gyári szerepkör (foster, volunteer, guest) a seed SQL-ben | ✅ JAVÍTVA (v2.26.0) |
| **P0** | SQL RLS | Hiányzó RLS policy-k 8 táblánál (alapértelmezett kizárás miatt) | ✅ JAVÍTVA (v2.26.0) |
| **P0** | Vizuális UI | Pénzügy modul táblanév eltérés (`expenses` vs `finances`) | ✅ JAVÍTVA (v2.26.0) |
| **P1** | User Manager | Új felhasználó felvételénél `caregiver` téves role ID fallback | ✅ JAVÍTVA (v2.26.0) |
| **P2** | Doksi & Verzió| RBAC audit jelentés és v2.26.0 verzió kiadása | ✅ JAVÍTVA (v2.26.0) |

---

## 8. 2026. decemberi RBAC Biztonsági Audit és Javítások (v2.34.2)

**Dátum:** 2026. december 19.
**Verzió:** 2.34.2

A több-felhasználós jogosultságkezelés, a Root fiók védelme, a felhasználói felület modul-gátjai és a Dexie írási hookok újbóli auditja és javítása megtörtént.

### Feltárt és javított hibák

| Prioritás | Terület | Hiba | Javítás |
| :---: | :--- | :--- | :--- |
| **P0** | `useAppStore.ts` | Több-felhasználós mód kikapcsolásakor vagy ismeretlen/inaktív felhasználónál teljes jogosultság (`DEFAULT_PERMISSIONS_FULL`) járt. | A több-felhasználós módtól függetlenül szerepkör-alapú a kiértékelés; ismeretlen vagy inaktív fiók mindig a beépített GUEST olvasási jogát kapja, licenc-kapacitásokkal szűkítve. Root mód továbbra is teljes bypass. |
| **P0** | Root eszkaláció | Nem-Root szereplő Root szerepkört oszthatott ki, módosíthatta/törölhette a `user_root` fiókot, vagy `users.*` egyedi felülbírálást adhatott. | Nem-Root nem adhat `root` szerepkört, nem módosíthat/törölhet Root fiókot vagy Root szerepkört. A `user_root` azonosító és a saját aktív fiók nem törölhető; a Root fiók nem deaktiválható és a szerepköre nem módosítható. A `users.read/create/update/delete`, `canManageUsers`, `canManageSettings` felülbírálások és szerepkör-jogok nem-Root számára nem adhatók/szűkítve vannak. |
| **P0** | Felhasználó/szerepkör CRUD | Az `addUser`, `updateUser`, `deleteUser`, `addRole`, `updateRole`, `deleteRole` műveletek nem ellenőrizték a `users.*` jogosultságokat; a szerepkör létrehozás/módosítás nem védte a rendszer szerepköröket. | Minden művelet a megfelelő `users.create/update/delete` joghoz kötött; Root szerepkör védett; duplikált felhasználó/szerepkör ID elutasítva; a beépített `user_root` és a saját fiók törlése tiltott. |
| **P0** | UI hozzáférés | A Felhasználók & Jogosultságok fül, a Root-only Eseménynapló/Tombstone/Audit/Tuning fül, valamint egyes modulnézetek és műveletgombok jogosultság nélkül is elérhetők/elindíthatók voltak. | `SettingsDebugModal`: Felhasználók fül csak `isRootMode || users.read`; Eseménynapló, Tombstone purge, Audit, Tuning, séma/inspector/zustand Root-only. `App.tsx` modul-szintű olvasási gátak és átirányítás; `Header`, `Footer`, `FAB`, `InventoryView`, `FosterView`, `FosterDetailModal`, `DonationCampaignsView`, `DonationCampaignDetailModal` gombjai és modáljai `animal.*` / `health.*` / `tnr.*` / `finance.*` jogokhoz kötve; cat/event modálok létrehozás/módosítás ellenőrzése. |
| **P0** | Dexie írási útvonalak | A közvetlen IndexedDB írások megkerülték az RBAC ellenőrzést; csak a UI rejtette a gombokat. | `src/lib/db.ts` Dexie `creating/updating/deleting` hookok táblázat→modul leképezéssel (`animal`, `health`, `tnr`, `finance`), engedély-ellenőrzéssel, toast + hiba dobással. Csak `syncStatus` frissítés kivétel; lágy törlés (`deletedAt` beírása) `*.delete` jogot követel. Root mód továbbra is bypass. |
| **P0** | Rendszerírások | Szinkronizáció, backup visszaállítás és patch futtatás rendszer-szintű írásai RBAC alá estek, vagy ehhez globális bypass kellett volna. | `runAsSystem()` Dexie promise-zónával (`PSD`) izolálja a rendszerírásokat: `SyncService.syncPending/pullRemote`, `restoreBackupToLocalDB`, `pullSupabaseAndBackupToDrive`, `runPatchPlugin`, `softDelete` kaszkád és a Foster minta-seed. A zóna nem érinti a licenc zárolást, és a felhasználói műveletek saját zónájában továbbra is RBAC ellenőrzés fut. |
| **P1** | `UserPermissionsManager.tsx` | A PIN nélküli (üres PINű) fiókok PIN nélkül átvehetők voltak, inaktív fiókok átválthatók, a PIN-próbálkozások korlátlanok voltak; a `users.*` privilegizált checkboxok nem-Root felhasználónál is aktívak. | Üres PIN esetén kötelező PIN-beállító modal (min. 4 karakter, megerősítés) nyílik; inaktív fiók nem váltható; 5 hibás PIN után a váltás megszakad; privilegizált `users.*` checkboxok nem-Root számára letiltottak; Root szerepkör/fiók rejtett és tiltott nem-Root számára; tömeges mód és canvas csak `users.update` joggal. |
| **P1** | Friss telepítés & SQL | Gyári fiókok fix PIN-jei és az SQL Root seed fix PIN-je ismert belépést tett lehetővé. | `DEFAULT_USERS` PIN-ek üresek, SQL seed `pin_code = NULL`, patch fallback üres. FOSTER/VOLUNTEER leírások a tényleges jogosultsági mátrixhoz igazítva. |
| **P2** | Licenc-változás reaktivitás | Licenc szint/állapot változásakor a `hasPermission()` alapú UI gombok nem frissültek azonnal. | `licenseRevision` store-verzió növelése a `LICENSE_STATUS_CHANGE_EVENT` hatására, így a boolean selectorok újraértékelődnek. |

### Megmaradó kockázatok
- A felhasználói fiókok, PIN-ek és a `currentUserId` kliensoldali `localStorage`-ban tárolódnak; fejlesztői eszközökkel történő manipuláció ellen a helyi, szerver nélküli mód nem nyújt kriptográfiai védelmet. A Supabase RLS házirendek biztosítják a felhőoldali jogosultság-érvényesítést.
- A Root mód és a PIN-zárolás kliensoldali soft-védelem; éles, többfelhasználós használatnál a Supabase Auth/RLS és a szerveroldali hitelesítés az illetékes.
