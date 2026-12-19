# Changelog - Cica-NYT (Macska Nyilvántartó)

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.34.2] - 2026-12-19

### Fixed & Security / Javítva és Biztonság
- **🔐 Licencgenerátor megerősítése (`license-generator/index.js`)**:
  - A salt-feloldás a klienssel egyezően a `VITE_LICENSE_SECRET`-et részesíti előnyben; eltérő `LICENSE_SECRET` esetén figyelmeztet, ütközés esetén hibával leáll.
  - Szigorú `COUNT` validáció (pozitív egész szám, max. 10000), torzításmentes rejection-sampling payload generálás.
  - A `ROOT` és `SERVICE` kulcsok generálásához kötelező a `--allow-privileged` kapcsoló.
  - Új kompatibilitási tesztcsomag (`npm run test:license-generator`, 8 teszt).
- **🏷️ Licenc szintek tényleges érvényesítése (`src/lib/licenseTiers.ts`)**:
  - `TRIAL` csak olvasási hozzáférés (állat/egészségügy/TNR), `BASIC` állat/egészségügy R/C/U + TNR R/C + pénzügy R, `FULL` szerepkör szerinti teljes hozzáférés, `ROOT` teljes hozzáférés + Root belépés, `SERVICE` csak ideiglenes Root kód és nem tárolható licencként.
  - A licenc-kapacitások csak szűkítik a szerepkör jogosultságait, sosem adnak új jogot; Root mód továbbra is megkerüli az RBAC és licenc korlátokat.
  - Zárolt/hiányzó licencnél az olvasás megmarad, az írás blokkolt; a `SERVICE` kód mentése és érvényes licencként kezelése elutasított.
- **👑 Root belépés és PIN-kezelés**:
  - A `RootAuthModal` a Root fiók tárolt PIN-jét ellenőrzi a hardcode-olt `1342` helyett, elfogadja a `ROOT` licenckulcsot és az egyszer használatos `SERVICE` kódot; 5 sikertelen próbálkozás után 5 perces zárolás.
  - Friss telepítésnél a gyári fiókok PIN nélkül jönnek létre; az SQL seed Root PIN `NULL`, a patch fallback üres. Üres PINű fiók átvétele előtt kötelező PIN-beállítás; inaktív fiók nem váltható; 5 hibás PIN után a váltás megszakad.
- **🛡️ RBAC és Root eszkaláció-védelem**:
  - Ismeretlen/inaktív felhasználó mindig beépített GUEST olvasási jogot kap (licenc-kapacitásokkal szűkítve), sosem teljes jogot.
  - Nem-Root nem oszthat ki `root` szerepkört, nem módosíthat/törölhet Root fiókot vagy szerepkört, és nem adhat `users.*` / `canManageUsers` / `canManageSettings` privilegizált felülbírálást. A Root fiók nem deaktiválható, szerepköre nem változtatható, nem törölhető.
  - Felhasználó- és szerepkör-CRUD műveletek `users.*` jogosultság-ellenőrzése; duplikált ID-k elutasítása; saját aktív fiók törlésének tiltása.
- **🚧 Modul-szintű UI és Dexie RBAC gátak**:
  - `App.tsx` olvasási jog szerinti modul-átirányítás és cat/event modál gátak; `Header`, `Footer`, `FAB`, `InventoryView`, `FosterView`, `FosterDetailModal`, `DonationCampaignsView`, `DonationCampaignDetailModal` műveletgombjainak és modáljainak jogosultság-kötése.
  - `SettingsDebugModal` Felhasználók fül csak `users.read` vagy Root mód esetén; Eseménynapló, Tombstone purge, Audit és Tuning Root-only.
  - Dexie `creating/updating/deleting` hookok táblázat→modul RBAC ellenőrzéssel; lágy törlés `*.delete` jogot követel; rendszerírások (`runAsSystem` Dexie promise-zónával) izoláltan bypassolják csak az RBAC-t, a licenc zárolást nem.
  - `UserPermissionsManager` privilegizált `users.*` checkboxok nem-Root számára letiltva; tömeges mód/canvas csak `users.update` joggal.
- **📚 Dokumentáció**: `docs/LICENSE_AUDIT.md` és `docs/RBAC_AUDIT.md` kiegészítve a v2.34.2 audit megállapításokkal és javításokkal; verziószám és PWA cache szinkronizálva.

## [2.34.1] - 2026-10-12

### Fixed & Improved / Javítva és Fejlesztve
- **🛠️ Idempotens Supabase DDL Migrációs Script & Séma Generátor Igazítás (`src/utils/supabaseFullSchema.ts`)**:
  - Bővítve a Supabase full schema generátor explicit idempotens `ALTER TABLE ... ADD COLUMN IF NOT EXISTS deleted_at / deleted_by` DDL blokkal mind a 10 tombstoned táblára.
  - Biztosítja a kényelmes, adatvesztés mentes migrációt a már létező Supabase felhő adatbázisokhoz a Supabase Dashboard SQL Editor felületén.
  - DDL és indexek igazítva a `supabase-mapper.ts` és `syncService` mezőelnevezéseihez.
  - Részletes használati útmutató hozzáadva a `docs/TOMBSTONE.md` dokumentációhoz.

## [2.34.0] - 2026-10-12

### Added / Hozzáadva
- **🪦 Pragmatikus Tombstone (Soft-Delete) Rendszer Multi-Device Szinkronizációhoz (`docs/TOMBSTONE.md`)**:
  - Dexie Schema v19 frissítés `deletedAt` és `deletedBy` indexekkel minden kritikus entitás táblán (`cats`, `finances`, `inventory`, `fosterParents`, `fosterSupplies`, `fosterExpenses`, `donationCampaigns`, `donationCampaignItems`, `events`, `tnr`).
  - Központi `softDelete(tableName, id)` API automatikus kaszkádosítással (pl. cica törlésekor az egészségügyi események és súlyadatok lágy törlése) és audit naplózással (`*.soft_delete`).
  - Supabase DDL frissítés `deleted_at` és `deleted_by` mezőkkel és távoli indexekkel.
  - Felhő szinkronizációs konfliktusfeloldó szabály: **Last non-null deletedAt wins**, megelőzve a zombi rekordok feltámadását többeszközös használat során.
  - UI szűrések frissítése: minden listanézet, kártya, statisztika, PDF, ODS, ODT és CSV export alapértelmezetten kiszűri a tombstoned rekordokat, megőrizve a pénzügyi sztornó (`status === 'storno'`) és a rendszer soft-delete éles elhatárolását.
  - **👑 Root Purge (Fizikai Törlés) Karbantartó Panel (`TombstonePurgePanel.tsx`)**: Root-only felület a lágyan törölt elemek áttekintésére, egyedi kiválasztására és végleges fizikai ürítésére helyi adatbázisból és Supabase felhőből.

## [2.33.0] - 2026-10-10

### Added / Hozzáadva
- **🛡️ Egységesített Hibakezelési Architektúra & React ErrorBoundary (`docs/ERROR_HANDLING.md`)**:
  - React `ErrorBoundary` komponens a fő alkalmazáshéjban és minden navigációs modulban a felület összeomlása ellen, magyar nyelvű fallback nézettel és audit naplózással (`system.react_error`).
  - Egységesített UI Toast értesítési rendszer (`useToastStore.ts` & `ToastContainer.tsx`), leváltva a nemkívánatos `window.alert()` felugró ablakokat.
  - Soft hálózati sáv (`OfflineBanner.tsx`) offline működés érzékelésére és jelzésére.
  - Átfogó felületi instrumentáció: Raktár, Adománygyűjtés, Ideiglenes Befogadás, Beállítások és PDF/ODS/ODT export műveletek hibakezelése és siker-visszajelzése.
  - Root Eseménynapló bővítés: "Utolsó hibák" kompakt gyorsnézet és egykattintásos "Csak hibák" szűrő gomb.

## [2.32.0] - 2026-10-08

### Added / Hozzáadva
- **📜 Strukturált Eseménynapló & Audit Rendszer (`docs/EVENT_LOG.md`)**:
  - Helyi Dexie `audit_events` (Séma v18) és Supabase `public.audit_events` tábla a kritikus műveletek, biztonsági és rendszeresemények tartós naplózására.
  - Központi `logEvent()`, `logError()` és `withErrorHandling()` segédfüggvények.
  - Automatikus érzékeny adat redaktálás (jelszavak, PIN-ek, tokenek, titkos kulcsok, base64 képadatok maszkolása).
  - Globális ablak hiba- és aszinkron Promise elutasítás-figyelők (`window.onerror`, `unhandledrejection`) intelligens hibafolyatási korlátozással.
  - Instrumentált kritikus műveletek: Hitelesítés & Munkamenetek, RBAC jogosultság megtagadások (`rbac.denied`), Licencelfogadás & soft-lock események, Cica CRUD/örökbefogadás, Pénzügyi CRUD/stornó indoklással, Raktár, Adománygyűjtés, Exportálások, Felhő szinkronizáció és Rendszerindítás.
  - Kizárólag ROOT szerepkörből elérhető "Eseménynapló" fül a Beállításokban, szűrési opciókkal (szint, kategória, dátumtartomány, keresés), kiterjeszthető JSON részletekkel, karbantartási (90 nap) funkcióval és CSV exportálási lehetőséggel.
- **💾 Helyi Lemezes Tükrözés / Local Disk Mirroring (`docs/LOCAL_MIRROR.md`)**:
  - Közvetlen lemezes biztonsági másolat készítése a saját számítógép háttértárára (`Dokumentumok/Cica-NyT` mappa) a File System Access API segítségével.
  - `localMirrorService.ts` és `LocalMirrorSection.tsx` komponens a Beállításokban.
  - Automatikus napi indításkori mentési háttérfolyamat (`checkAndRunAutoMirror()`), aznapi friss `cica_nyt_latest_mirror.json` és dátumozott archivált másolatok elhelyezésével.
  - Operációs rendszer alapú útmutatás (Windows / macOS / Linux) és egykattintásos tartalék letöltési opció iOS, Android és Safari böngészők számára.

## [2.30.0] - 2026-10-08

### Added / Hozzáadva
- **📋 Dedikált Állatkimutatás Modul (`AnimalReportModal.tsx`)**:
  - Részletes mező-checkboxok csoportosítva (Azonosítás, Státusz & Elhelyezés, Bekerülés, Egészség, Örökbefogadás, Egyéb).
  - Állatállomány hatóköri szűrés (Összes állat, Gondozásban lévő aktív, Gazdisodott, Elhunyt), ivar, bekerülés típusa és dátumintervallum szerint.
  - ODS (.ods - OpenDocument Spreadsheet) letöltés 'Állatok' adatlappal és kategóriánkénti 'Összesítő' munkalappal (státusz, ivar, ivartalanítás, mikrochip megoszlás).
  - ODT (.odt - OpenDocument Text) és PDF (.pdf) letöltési opciók Hiteles vagy Munkapéldány módban.
  - Közvetlen "📋 Állatkimutatás" gomb a Gondozásban lévő állatok nézet eszköztárán (`CatList.tsx`).

## [2.29.0] - 2026-10-08

### Added / Hozzáadva
- **📊 Bővített PDF & ODF (OpenDocument Format) Export Modul (`docs/EXPORT_GUIDE.md`)**:
  - ODS (.ods) letöltés LibreOffice Calc / Microsoft Excel környezethez 'Tételek' és 'Összesítő' munkalapokkal.
  - ODT (.odt) letöltés LibreOffice Writer környezethez szerkeszthető hivatalos igazolásokhoz.
  - Átfogó export beállítási panel: Hitelesség, Tájolás (Fekvő/Álló), Időszak szűrő, Stornó tételek kezelése, egyedi oszlopválasztó és hivatalos aláírási rovat.
  - Pénzügyek nézet közvetlen "📊 ODS Export" gombbal kiegészítve.

## [2.28.0] - 2026-10-08

### Fixed / Javítva
- **💳 Pénzügyi Modul & Hivatalos Nyomtatási/PDF Rendszer Átfogó Audit (`docs/FINANCE_AUDIT.md`)**:
  - Valódi `db.finances` főkönyv PDF exportálása a `PdfReportsModal`-ban cica adatok helyett.
  - Magyar ékezetes karakterek megőrzése (`á, é, í, ó, ö, ú, ü`) a PDF generálóban.
  - Nyomtatási nézet frissítése dinamikus szervezetnévvel (`orgName`), felhasználói névvel, timestamp-el és kötelező jogi disclaimerrel.
  - Granuláris pénzügyi jogosultságok (`finance.read`, `finance.create`, `finance.update`, `finance.delete`) érvényesítése a felületen.

## [2.27.0] - 2026-10-08

### Fixed / Javítva
- **📜 Licenckezelési Rendszer & Soft-Lock Architektúra Átfogó Audit (`docs/LICENSE_AUDIT.md`)**:
  - `useLicenseStore` állapotfrissítés feliratkoztatása a globális `cica-license-status-change` eseményre a reaktív felületi visszajelzéshez.
  - Soft-lock írásvédelem (Dexie hooks), First-launch licencelfogadás és Root bypass biztonságos működésének ellenőrzése és megerősítése.

## [2.26.0] - 2026-10-08

### Fixed / Javítva
- **🛡️ RBAC, Szerepkör és SQL RLS Átfogó Audit & Hibajavítások (`docs/RBAC_AUDIT.md`)**:
  - Supabase SQL RLS role ID-k kisbetűsítése (`'root'`, `'owner'`, `'staff'`, `'foster'`, `'volunteer'`, `'guest'`) és mind a 6 gyári szerepkör beszúrása az adatbázis seed-be.
  - Hiánytalan RLS házirendek (SELECT/INSERT/UPDATE/DELETE) hozzáadása mind az 16 adatbázis táblához (`foster_supplies`, `foster_expenses`, `cat_weights`, `donation_campaign_items`, `event_templates`, `auto_backups`, `settings`, `app_roles`).
  - Pénzügyi modul táblanév elnevezésének szinkronizálása: `expenses` javítása `finances` névre az RBAC Mátrix és Drag-and-Drop Canvas felületeken.
  - Új felhasználó felvételekor az alapértelmezett szerepkör javítása `caregiver`-ről `staff`-ra.

## [2.24.0] - 2026-10-06

### Added
- **🩺 Audit / Belső ellenőrzés modul (`SystemAuditPanel` & `runSystemHealthAudit`)**:
  - Egykattintásos átfogó egészségügyi teszt a Beállítások menüben.
  - Ellenőrzések: Környezet (APP_VERSION, online státusz, localStorage, IndexedDB), Adatbázis (kapcsolat, séma, táblák rekordszámai, adatintegritás, függőben lévő szinkronok), Zustand állapottár, Service Worker & PWA, Licenc státusz, Felhő beállítások (Supabase, Google Drive) és Tárhely kvóta.
  - Összegző műszerfal (OK / FIGYELMEZTETÉS / HIBA számlálók), kategória szűrők, valamint Text és JSON formátumú riport exportálási lehetőség.
  - Root módból elérhető biztonságos adatbázis javítási funkció hiányzó mezők pótlására.

## [2.23.0] - 2026-10-06

### Added
- Teljes Supabase DDL & RLS séma generáló modul (`generateFullSupabaseSchemaSql()`), amely hiánytalan, azonnal futtatható SQL scriptet ad a Supabase SQL Editor számára (minden tábla, RLS szabály, segédfüggvény, seed adatok és indexek).
- Átdolgozott "Teljes Supabase séma (SQL Editor)" szekció a Beállítások diagnosztika fülén, egykattintásos vágólapra másolási és `.sql` fájlként történő letöltési opcióval.

### Improved
- Egységesített SQL séma generálás a `SupabaseRbacSection` és `VisualRbacCanvasModal` komponensekben a kódduplikáció elkerülésére.

## [2.22.0] - 2026-10-06

### Improved
- Mobile UX: forms, modals, bottom nav spacing, touch targets, list/filter layouts on small screens

## [2.21.0] - 2026-10-06

### Fixed
- Fixed broken bump-version.js; package.json remains single source of truth for version

### Added
- Stronger cat form validation (chip 15 digits, date logic, required fields)
- Duplicate warning for similar name / same chip on cat save

### Changed
- Replaced default README with proper Hungarian project README

## [2.20.0] - 2026-10-06

### Fixed
- Completed Donation Campaigns data layer: types + Dexie tables for donationCampaigns and donationCampaignItems (UI already existed).

### Notes
- App version set to 2.20.0.

## [2.16.0] - 2026-10-06

### Added / Hozzáadva
- **📜 Licencfeltételek elfogadása (First-launch)**:
  - Kötelező, blokkoló License Acceptance Modal az első indításkor
  - Checkbox + „Elfogadom” gomb, elfogadás mentése localStorage-ba timestamppel
  - Teljes kétnyelvű (angol + magyar) licencszöveg megtekintése
- **⚙️ Beállítások → Licenc fül bővítése**:
  - Licencinformáció szekció (© HES Projects® by FePe – All Rights Reserved)
  - Elfogadás dátumának megjelenítése
  - Teljes licenc modal megnyitása
- **🎗️ Adó 1% Felajánlás továbbfejlesztés**:
  - Bővített rögzítés: adóév, NAV / utalási azonosító mezők
  - Dedikált 1% KPI kártya a Pénzügyek áttekintőn (idei / előző évi összeg, tranzakciószám)
  - Szűrhető 1% kategória a pénzügyi listában
- **🎁 Adománygyűjtő akciók modul**:
  - Akciók rögzítése, tételes gyűjtött termékek, kategória összesítés és raktárba vezetés
- **🛡️ Adatvalidáció & Duplikáció szűrés**:
  - Kötelező mezők, 15 jegyű magyar mikrochip formátum ellenőrzése, dátum-logika és duplikáció szűrés
- **🛠️ Verzió szinkronizáció megerősítése**:
  - `bump-version` és `sync-version` scriptek javítása, `package.json` mint egyetlen hiteles forrás
- **📄 LICENSE fájl**: Kétnyelvű All Rights Reserved licenc (HES Projects® by FePe)

## [2.15.0] - 2026-09-06

### Added / Hozzáadva
- **🔑 Ideiglenes Root jogosultság-emelés (Ideiglenes Root Timeout)**: 30 perces automatikus kilépés Root módból normál (PIN kódos) belépés esetén.
- **🛠️ Service Kód (Távoli segítség)**: Lehetőség egyszer használatos `CICA-SERVICE-<PAYLOAD>-<SIGNATURE>` formátumú kódok megadására a Root belépésnél, amivel az alap licenc megváltoztatása nélkül lehet diagnosztikát/javítást végrehajtani korlátozott ideig (60 perc).

## [2.13.0] - 2026-08-16

### Added / Hozzáadva
- **🔑 Licenc Ellenőrző Rendszer (v1)**:
  - **Helyi Licenckezelés**: Helyi (client-side) licenckezelő modul integrálása a beállításokba, ami egy 7 napos türelmi (grace) időszakot biztosít az érvényesítéshez.
  - **Soft Lock Biztonsági Rendszer**: Lejárt vagy hiányzó licenc esetén a rendszer automatikusan "olvasási módba" (soft lock) vált, amely minden írási, mentési és törlési műveletet blokkol az adatbázisban és a felhőszinkronizációban, ezzel megakadályozva a jogosulatlan adatmódosításokat.
  - **Vizuális Figyelmeztetések**: A főoldalon és egy felugró toast üzeneten keresztül is vizuálisan tájékoztatja a felhasználót a licencállapotról és a hátralévő türelmi napokról.
