# anyMD Live Plan Scratchpad

**Last Updated:** `20261214-1702` (Pacific Time)

---

## Locked-In Architectural Decisions

1. **Local-First Flat Markdown + `.yaml` Sidecars:** Pure Markdown and `.yaml` sidecars all the way down. Zero SQL/SQLite, zero Docker for app hosting (note: legacy `Dockerfile` / `docker-compose.yml` in the repo root are unused/deprecated).
2. **Strict Unknown `.yaml` Key Preservation:** Every read/write round-trip must preserve unknown `.yaml` sidecar keys (including nested objects) without loss or coercion.
3. **Non-Destructive Sync Conflict Handling:** Never silently overwrite on sync conflict. Preserve both local and remote versions, surface a diff UI, and require explicit user resolution.
4. **Static Hosting Compatibility:** Maintain relative `./` paths (`vite.config.ts` already sets `base: './'`), keep `docs/.nojekyll` present, and provide graceful offline/static fallback when local bridges (`/api/webdav-proxy`, `anymd_daemon`) are absent.
5. **Future Extensibility Boundary:** Reserve `anymd-ext.json` manifest, `init(hostApi)` / `destroy()` lifecycle hooks, and `plugin_meta.<namespace>` sidecar isolation for upcoming plugins such as `AnyZip`.
6. **Scope Update (`meow-vault` & Password Management):** `meow-vault` (`M:\meow-vault\blueprints\`) is being downsized (currently not mounted) and KeePass / `.kdbx` integration is dropped from active scope (Proton + Chrome/Android password management is used instead).

---

## Milestone 5 Audit & Baseline Verification Snapshot

### Completed Through Milestone 5
- `anymd_daemon` with `/api/status`, `/api/rclone/scan-import`, `/api/rclone/cat`, and CORS support.
- Exhaustive rclone YAML frontmatter sidecar generator.
- WebDAV CORS proxy fallback (`vite.config.ts`) and reading progress migration.
- AES-256 PIN dual backup/restore.
- Capacitor Android scaffold.
- GitHub Pages static `docs/` output with `.nojekyll`.
- Basic `anymd-ext.json` registry and `src/anymd-core/AnymdHooks.ts`.

### Baseline Verification Failures & Gaps
- **`npm test` failed (exit code 1):** `package.json` runs `node tests/test_suite.js`, which does not exist. Actual files in `tests/` are `diagnostic_logging_test.cjs`, `test_rclone_details.ts`, `test_rclone_lsf.ts`, and `test_webdav_progress.ts`.
- **`npx tsc --noEmit` failed (exit code 1):** `typescript` is not installed in `node_modules`; `package.json` lacks `typecheck` and `lint` scripts, and `build` is a placeholder `console.log` script rather than `vite build`.
- **Flat YAML Parser Limitation:** `src/utils/yamlFrontmatterParser.ts` only parses flat `key: value` lines and drops nested YAML structures, blocking `plugin_meta.<namespace>` and unknown nested sidecar keys.
- **Missing Conflict Diff UI:** `src/sync/SyncStatusIndicator.tsx` has no conflict diff UI or explicit resolution workflow.
- **Incomplete Extension Host:** `src/anymd-core/AnymdHooks.ts` lacks `init(hostApi)` / `destroy()` lifecycle hooks and `plugin_meta` namespace isolation.

---

## Code-Kun Blueprint Reconciliation (`20261214-1318`)

### Blueprints Found & Read in `M:\code-kun`
- `M:\code-kun\.handoff\MASTER-PLAN.md` (Canonical AnyMD Master Plan)
- `M:\code-kun\.handoff\worklist-agv-anymd.md` (Phased Standalone Core `C0`–`C5` & Plugin Bundles `P1`–`P9` Worklist)
- `M:\code-kun\.handoff\blueprint.md` (Phase 1 Build Instructions & Hard Guardrails)
- `M:\code-kun\docs\plan-scratchpad.md` (Meow Vault Organization Scratchpad — documents downsized `M:\` layout: `M:\Dosan-sama`, `M:\No-kun`, `M:\code-kun`, `M:\App-kun`, and `M:\code-kun\docs\rclone-sync-filters.txt`)
- *Note:* No standalone `*anyzip*.md` file was found in `M:\code-kun`; the plain-text ZIP archive container contract is specified as `.anymdz` (`anymdzContainer.ts`) across the three `.handoff` blueprints.

### New Requirements, Schemas & Contracts Captured
1. **`.anymdz` Plain-Text ZIP-Compatible Container (CBZ/CBR pattern):** Dependency-free ZIP archive storing UTF-8 `.md` and `.yaml` entries (`manifest.md`, `records/*.md`, `sidecars/*.md`, `config/*.md`, `indexes/manifest.yaml`, `indexes/index_*.yaml`, `inbox/*.md`, `receipts/*.md`, `audits/*.md`). Single FIFO promise-queue writer with `.tmp` staging, CRC32/frontmatter validation, atomic rename, and quarantine of malformed deltas under `audits/`.
2. **Canonical Pacific Time Serials (`America/Los_Angeles`):** `created_pt: "YYYYMMDD-HHMM"` with deterministic `-001`, `-002` collision suffixes on `id` without altering `created_pt`; legacy migration is opt-in only (`--fix --apply`).
3. **Pillar V Stem-Grouped Rendition Immunity:** Suffix normalization (`_thumb`, `_preview`, `_print`, `_300dpi`, `_web`, `_export`, `@2x`) -> `asset_stem`, protecting `source_master`, `vector_master`, `print_export`, `web_preview`, and `sister_rendition` (`.md` + `.epub`) from duplicate deletion sweeps.
4. **Micro-Extension & Bundle Manifests:** `MASTER-PLAN.md` specifies YAML manifests (`extensions/<id>/extension.yaml`, `bundles/<id>.bundle.yaml`) validated by JSON Schema (`schemas/micro-extension.schema.json`, `schemas/bundle.schema.json`), and restricts runtime hooks to the 5 registered names (`onFileDiscovered`, `onSidecarWrite`, `onShardCompact`, `onQueryTranslate`, `onCloudSync`) unless explicitly versioned. Reconcile `anymd-ext.json` with this YAML manifest contract in Milestone 7.
5. **Security & Naming Guardrails:** Zero credentials/tokens/PATs/cookies written to `.anymdz`, manifests, reports, or logs (recursive `[REDACTED]` scrubbing); zero banned terms (`local-first`, `KawaiiNeko`).

### Flagged Legacy / Scope Reconciliations for Milestone 6
- `M:\code-kun\.handoff\worklist-agv-anymd.md` (line 64) still references `vault_id: "meow-vault"` as a sample `.vaultr.md` default — reconcile to a neutral/configurable vault ID aligned with the downsized `M:\` layout (`No-kun` / `code-kun`) in Milestone 6.
- No KeePass / `.kdbx` references were found in `M:\code-kun\.handoff\*.md` (confirmed dropped from active scope; Proton + Chrome/Android password management is used instead).

---

## Milestone 6 Completion & Verification (`20261214-1340`)

### Files Created / Updated
- `src/types/readerPlugins.ts` — broadened `YamlMetadataValue` / `YamlMetadataMap` for nested objects, arrays, and `null`.
- `src/utils/yamlFrontmatterParser.ts` — nested-safe YAML parser/serializer preserving unknown & nested keys, plus `redactSensitiveYamlKeys` and nullish guards.
- `src/sync/conflictStore.ts` — non-destructive conflict persistence (`recordConflict`, `resolveConflict`, `listPendingConflicts`, `clearResolvedConflicts`).
- `src/sync/SyncStatusIndicator.tsx` — `aria-live="polite"` status badge, conflict counter button, and accessible side-by-side Conflict Diff & Resolution modal (`Keep Local`, `Keep Remote`, `Keep Both`).
- `src/utils/offlineBridge.ts` — `probeLocalBridge` with `static-offline` fallback, `DEFAULT_VAULT_ID = 'anymd-local'`, and `DOWNSIZED_M_ROOTS`.
- `src/utils/stickyPrefs.ts` — `loadStickyPrefs` / `saveStickyPrefs` with nullish/array guards.
- `src/components/AccessibleInfoModals.tsx` — accessible `FaqModal` and `ChangelogModal` (Esc/backdrop dismiss, `aria-label`, Kawaiian obsidian-violet styling).
- `src/index.css` — WCAG 2.2 AA `:focus-visible` ring and Kawaiian CSS variables.
- `scripts/check_guardrails.mjs` — guardrail scanner for banned terms and hardcoded secrets.
- `vite.config.ts` — added `ensure-nojekyll` plugin in `closeBundle()`.
- `package.json` — replaced placeholder scripts with `dev`, `build`, `typecheck`, and `lint`.

### Static Check Results
- `npm run typecheck`: **PASS** (exit code `0`).
- `npm run lint`: **PASS** (exit code `0`, 7 Milestone 6 files checked).
- `npm run build` (`vite build`): **FAIL (exit code 1)** — pre-existing missing `tailwindcss` dependency in `postcss.config.js` (`Cannot find module 'tailwindcss'`). Recorded here for follow-up.

---

## Milestone 7 Completion & Verification (`20261214-1356`)

### Files Created / Updated
- `schema/anymd-ext.schema.json` — formal JSON Schema for `anymd-ext.json` (capabilities, registered hooks, semver, namespace).
- `src/anymd-core/extensionManifest.ts` — `validateExtensionManifest`, `REGISTERED_LIFECYCLE_HOOKS`, `ALLOWED_CAPABILITIES`, and `NAMESPACE_PATTERN`.
- `src/anymd-core/pluginMetaStore.ts` — `readPluginMeta` / `writePluginMeta` scoped strictly under `plugin_meta.<namespace>` with automatic secret redaction and sibling/core key preservation.
- `src/anymd-core/AnymdHooks.ts` — `AnymdExtensionHost` with `mount`, `unmount`, `unmountAll`, `ScopedHostApi`, and `init(hostApi)` / `destroy()` lifecycle teardown.
- `src/anymd-core/anyzipDock.ts` — `AnyZipDock` and `AnymdzContainerAdapter` boundary with `static-offline` in-memory fallback.
- `package.json` — added `tailwindcss`, `postcss`, `autoprefixer` to `devDependencies` and extended `typecheck` to cover Milestone 7 files.
- `scripts/check_guardrails.mjs` — added Milestone 7 files to guardrail scan.

### Static Check Results
- `npm run typecheck`: **PASS** (exit code `0`).
- `npm run lint`: **PASS** (exit code `0`, 11 files checked).
- `npm run build` (`vite build`): **FAIL (exit code 1)** — PostCSS/Tailwind now resolves cleanly; Rollup progressed to 18 modules and hit pre-existing missing `canvas-confetti` import in `src/components/VaultWorkspaceLayout.tsx`.

---

## Milestone 8 Completion & Verification (`20261214-1402`)

### Files Created / Updated
- `src/utils/zettelSerial.ts` — `formatPacificSerial` (`America/Los_Angeles` `YYYYMMDD-HHMM`), `isValidSerialAnchor`, `allocateSerialId` (`-001`/`-002` collision suffixes), `normalizeAssetStem`, and `isProtectedRenditionPair` (Pillar V).
- `tests/milestone8.unit.test.ts` — 5 unit tests covering nested/unknown YAML round-trips, secret redaction, Pacific Time DST/leap-year/collision serials, Pillar V rendition immunity, manifest validation, `plugin_meta.<namespace>` isolation, and `init`/`destroy` hook teardown.
- `tests/milestone8.integration.test.ts` — 2 integration tests covering mocked GitHub/WebDAV/IndexedDB conflict preservation & resolution (`keep_both`) and `static-offline` fallback (`probeLocalBridge`, `AnyZipDock`).
- `package.json` — added `canvas-confetti` and `vitest`, updated `test` to `vitest run`, and added `src/utils/zettelSerial.ts` to `typecheck`.
- `scripts/check_guardrails.mjs` — added `src/utils/zettelSerial.ts` to guardrail scan.

### Static & Test Check Results
- `npm run typecheck`: **PASS** (exit code `0`).
- `npm run lint`: **PASS** (exit code `0`, 12 files checked).
- `npm test` (`vitest run`): **PASS** (exit code `0`, 2 test files, 7 tests passed).
- `npm run build` (`vite build`): **FAIL (exit code 1)** — `canvas-confetti` resolved; Rollup hit pre-existing unresolved `@lorik/shared-kawaii-ui` import in `src/components/VaultWorkspaceLayout.tsx`.

### Readiness
- Milestones 6–8 are complete. Ready for the **Batched Human-Only Action Gate**.

---

## Build Blocker Resolution (`20261214-1413`)
- Added local shim `src/shims/sharedKawaiiUi.tsx` (`DynamicAtmosphericBackground`, `WidgetPanel`) and aliased `@lorik/shared-kawaii-ui` in `vite.config.ts`.
- Installed `jszip` (`package.json`).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (13 files), `npm test` (2 files, 7 tests), and `npm run build` (`vite build` -> `dist/index.html` + `dist/.nojekyll`).

---

## Vault Config Button & `rclone` Detection (`20261214-1427`)
- Updated `src/settings/SettingsDrawer.tsx`:
  - Added **Open Vault Config** button (`aria-label="Open Vault Config"`) and **Detect `rclone`** button (`aria-label="Detect local rclone daemon"`) directly below the **Anymd Primary Source** selector.
  - Wired `Detect rclone` to `probeLocalBridge` (`<endpoint>/api/status`) with an `aria-live="polite"` status line that falls back cleanly to `static-offline` when the local daemon is unavailable.
  - Removed all `n8n` options and endpoint inputs from `SettingsDrawer.tsx`, replacing `n8n_cloud` with `rclone_daemon` (`Local rclone Daemon (Optional)`).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint`, `npm test` (2 files, 7 tests), and `npm run build`.

---

## Visual-Preview Onboarding & Spreadsheet Default (`20261214-1432`)
- Replaced `src/components/OnboardingModal.tsx` with a Kawaiian obsidian-violet visual-preview onboarding modal:
  - **View Mode Selector:** `Spreadsheet` (Default) and `Cards`, each with a plain-language explanation and miniature UI wireframe preview.
  - **Vault Source Selector:** `rclone Remote / Daemon`, `Direct Folder (FSA / SAF)`, and `Local Sandbox (Zero-Cloud)` (`anymd-local`), paired with **Open Vault Config** and **Detect `rclone`** (`probeLocalBridge` + `aria-live="polite"` status) buttons.
  - **Bare-Minimum Database Default (`BARE_MINIMUM_PLUGINS`):** Core file/database viewing ON; optional/lifestyle/research/ingestion modules OFF by default.
  - **Direct to Settings:** Escape hatch defaulting View Mode to `spreadsheet`, keeping optional modules OFF, persisting via `stickyPrefs.ts`, and opening Settings.
- Added **Re-open Visual Onboarding** button to `src/settings/SettingsDrawer.tsx`.
- Added unit test in `tests/milestone8.unit.test.ts` verifying `DEFAULT_ONBOARDING_PREFS.viewMode === 'spreadsheet'` and `BARE_MINIMUM_PLUGINS`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (14 files), `npm test` (2 files, 8 tests), and `npm run build`.

---

## Folder/File Choosers & `rclone` Host Chooser (`20261214-1456`)
- **Desktop & Mobile Folder/File Choosers (`src/utils/localFilePicker.ts`, `OnboardingModal.tsx`, `SettingsDrawer.tsx`, `VaultWorkspaceLayout.tsx`):**
  - Added `pickVaultFolder` (`window.showDirectoryPicker({ mode: 'readwrite' })` with automatic fallback to mounted `<input type="file" webkitdirectory multiple />` when unavailable or on `SecurityError`/`NotAllowedError`) and `readFilesFromInputList` for `<input type="file" multiple accept=".md,.markdown,.yaml,.yml,.txt" />`.
  - Wired **Pick Folder** and **Pick Files (`.md` / `.yaml`)** buttons in both `OnboardingModal.tsx` and `SettingsDrawer.tsx`, dispatching `anymd:files-loaded` to `VaultWorkspaceLayout.tsx`.
- **`rclone` Host Chooser & LAN Probe Order (`src/utils/offlineBridge.ts`):**
  - Added `RcloneHostPrefs` (`stickyPrefs.ts`), `Current Host` (`window.location.hostname`), `Localhost` (`127.0.0.1`), editable host/port (`8080`), and saved recent host chips.
  - `detectRcloneBridge` probes in order: selected/custom host -> saved recent hosts -> `window.location.hostname:8080` -> `127.0.0.1:8080` -> `localhost:8080` -> `static-offline` fallback, displaying `Connected: <origin>`.
- **Tests & Checks:** Added unit/integration tests in `tests/milestone8.unit.test.ts` and `tests/milestone8.integration.test.ts`.
  - `npm run typecheck`: **PASS** (exit code `0`)
  - `npm run lint`: **PASS** (exit code `0`, 15 files)
  - `npm test` (`vitest run`): **PASS** (exit code `0`, 2 files, 10 tests)
  - `npm run build` (`vite build`): **PASS** (exit code `0`)

---

## Conditional Local Cache Chooser, WebDAV History Checkmark & Sidecar Check (`20261214-1505`)
- **Conditional Local Cache Folder Chooser (`OnboardingModal.tsx`, `SettingsDrawer.tsx`):**
  - When no `rclone`/WebDAV link is connected, renders **Local Folder Chooser** with inline guidance above **Open Folder Chooser** and **Pick Files (`.md` / `.yaml`)** reminding Android **RoundSync (`rs`)** SAF users to wait for parsing to finish.
  - When an `rclone`/WebDAV link is active, dynamically switches to **Local Cache Folder Chooser (Keep Cloud Storage Clean)** / **Open Cache Folder Chooser** with `Write sidecars to local cache only (do not modify cloud storage)` enabled by default (`localCacheOnly: true`).
- **WebDAV History Checkmark & Automatic Sidecar Check (`offlineBridge.ts`):**
  - Persists `connectedWebdavHosts` via `stickyPrefs.ts` and displays `✓ Added to AnyMD previously` (and `✓` on matching recent host chips).
  - Runs `probeRemoteSidecars` on connect and `countAnymdSidecars` on local/cache folder load, surfacing a non-blocking `Sidecar check:` status badge.
- **Parsing Progress / Ready Lock (`localFilePicker.ts`):**
  - Added `onProgress` callback to `readFilesFromInputList` with `finally` release so the parsing lock (`Parsing vault files (X / Y)...` -> `Vault ready (N files parsed)`) always clears even if a file fails to parse.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (15 files), `npm test` (2 files, 10 tests), and `npm run build`.

---

## Modular Onboarding Checkboxes (`20261214-1508`)
- Created `src/anymd-core/moduleRegistry.ts` (`DEFAULT_ONBOARDING_MODULES`, `loadModuleStates`, `saveModuleStates`, `applyModuleSelections`) with:
  - **Pre-installed Local (`Ready (Local)`, zero network):** `Vaultr` (`plugin_meta.vaultr`) and `AnyZip` (`plugin_meta.anyzip`), both checked by default.
  - **Optional Downloadable (`Download & Enable`):** `Kittlibr` (`plugin_meta.kittlibr`), fetching & caching its manifest when online (`Downloaded & Enabled`) or queuing cleanly offline (`Offline — queued`) via `stickyPrefs.ts`.
- Wired **Modules & Extensions** checkboxes into `src/components/OnboardingModal.tsx` and mirrored them in `src/settings/SettingsDrawer.tsx`.
- Added unit tests in `tests/milestone8.unit.test.ts`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (16 files), `npm test` (2 files, 11 tests), and `npm run build`.

---

## 4-State Accessible Indexing Status Badge (`20261214-1509`)
- Created `src/components/VaultIndexingStatusBadge.tsx` (`resolveIndexingStatus`, `VaultIndexingStatusBadge`) with red-green color-blind accessible shape/motion cues:
  - `indexing`: yellow badge with **yellow checkmark centered inside a spinning circular arrow wheel** (`Parsed X / Y files — wait before running RoundSync sync...`).
  - `indexed`: green badge with **green checkmark + sparkles (`✨`)**, transitioning ONLY when 100% of files are indexed with `errorCount === 0` (or `remoteReady` with `errorCount === 0`).
  - `error`: red badge with `XCircle` (`Indexing error: N file(s) failed`).
  - `idle`: muted neutral badge.
- Updated `src/utils/localFilePicker.ts` (`readFilesFromInputList`) to track `errorCount` and wired `<VaultIndexingStatusBadge />` into `OnboardingModal.tsx` and `SettingsDrawer.tsx`.
- Added unit test in `tests/milestone8.unit.test.ts` covering all 4 badge transitions.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (17 files), `npm test` (2 files, 12 tests), and `npm run build`.

---

## WebDAV/RC Detection, Embedded Quick Start & Added Servers (`20261214-1525`)
- **Fixed `detectRcloneBridge` (`src/utils/offlineBridge.ts`):**
  - Probes WebDAV (`OPTIONS /`, `PROPFIND /` `Depth: 0`, `GET /` accepting `200`, `204`, `207`, `401`, `405`), `/api/status`, and RC (`POST :5572/rc/noop`, `/rc/noop`).
  - Queries `POST :5572/config/listremotes` via `fetchRcloneRemotes` to list configured `rclone` remotes (`davjump:`, `Koofr:`, etc.).
  - Surfaces specific CORS diagnostic (`rclone port responded or blocked by CORS on <host>:<port> — include --allow-origin=*`) on `TypeError`.
- **Embedded Quick Start, Added Servers & Card Order (`OnboardingModal.tsx`, `SettingsDrawer.tsx`):**
  - Moved **rclone Host & Added Servers** card directly **above** the **Local Folder Chooser** card.
  - Added collapsible **Quick Start: Start rclone on Desktop (Copy-Paste)** with 1-click **Copy Command** (`RCLONE_QUICKSTART_COMMAND`) and 3 inline steps.
  - Replaced recent chips with **Added Servers** (`host:port`, `✓ Previously connected`, **Connect** / **Remove**), added **Configured rclone Remotes** selector, and wired **Proceed** on the Gray badge.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (17 files), `npm test` (2 files, 13 tests), and `npm run build`.

---

## Live Vault Hydration & Mounted Vaultr/AnyZip Modules (`20261214-1545`)
- **Purged Mock Seed Data in Live Vault Mode (`src/components/LiveVaultWorkspace.tsx`, `VaultWorkspaceLayout.tsx`):**
  - Created `LiveVaultWorkspace.tsx` rendering only real live parsed files (or a clean empty state with **Open Folder Chooser**, **Pick Files**, and **Connect `rclone`**) — zero `StoryCraft Lore`, `1420 LCMD`, or `Somatic & Spatial Routines` mock data.
  - Wired `VaultWorkspaceLayout.tsx` to enter `isLiveVaultMode` on onboarding completion or `anymd:files-loaded`.
- **Live `rclone` Remote File Loading (`src/utils/offlineBridge.ts`, `OnboardingModal.tsx`):**
  - Added `listRcloneRemoteFiles` (`POST /rclone-rc/operations/list` + `GET /rclone-rc/[<remote>]/<path>`) and wired remote subfolder + **Load Remote Files** into `OnboardingModal.tsx`.
- **Mounted `Vaultr` & `AnyZip` Panels (`LiveVaultWorkspace.tsx`):**
  - Rendered **Vaultr** (`.agv-sidecar.yaml` preview under `plugin_meta.vaultr`) and **AnyZip** (YAML structural wireframe & delta inspector under `plugin_meta.anyzip`) tabs whenever enabled in `stickyPrefs.ts`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 14 tests), and `npm run build`.

---

## Interactive Button Audit ("No Lonely Buttons") (`20261214-1548`)
- Audited all `<button>` handlers across `OnboardingModal.tsx`, `SettingsDrawer.tsx`, `VaultIndexingStatusBadge.tsx`, `LiveVaultWorkspace.tsx`, and `VaultWorkspaceLayout.tsx`:
  - Wired `anymd:open-vault-config` and `onOpenVaultConfig` in `VaultWorkspaceLayout.tsx`.
  - Wired `onCancel` and `onRetry` on `<VaultIndexingStatusBadge />` in both `OnboardingModal.tsx` and `SettingsDrawer.tsx`.
- Added button-audit test in `tests/milestone8.unit.test.ts` verifying zero no-op `onClick={() => {}}` handlers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 15 tests), and `npm run build`.

---

## Backdrop-Click Lock & "Run Onboarding Again" Buttons (`20261214-1551`)
- **Backdrop-Click Lock (`OnboardingModal.tsx`):** Removed `onClick={onClose}` from the outer modal backdrop overlay and added an explicit **Skip for Now** button in the footer.
- **"Run Onboarding Again" & "Resume Onboarding" (`LiveVaultWorkspace.tsx`, `SettingsDrawer.tsx`):**
  - Added **Run Onboarding Again** in the `LiveVaultWorkspace` top bar, empty-vault state (alongside **Open Folder Chooser**, **Pick Files**, and **Open Vault Config**), and `SettingsDrawer`.
  - Added a **Resume Onboarding** pill in the `LiveVaultWorkspace` header when `files.length === 0`.
- Added unit test in `tests/milestone8.unit.test.ts` verifying the backdrop lock and **Run Onboarding Again** triggers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 16 tests), and `npm run build`.

---

## `isSettingsOpen` TDZ Crash Fix (`20261214-1556`)
- Removed the misplaced early `if (isLiveVaultMode)` return block (lines 185–272) in `src/components/VaultWorkspaceLayout.tsx` so all `useState` declarations (including `const [isSettingsOpen, setIsSettingsOpen] = useState(false)`) execute before the `if (isLiveVaultMode)` return.
- Added a `renderToStaticMarkup(<VaultWorkspaceLayout />)` smoke test in `tests/milestone8.unit.test.ts` confirming zero TDZ `ReferenceError`s.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 17 tests), and `npm run build`.

---

## Remote Root Normalization, Top-Level Folders, Kittlibr Tab & Resume Onboarding Fix (`20261214-1607`)
- **`offlineBridge.ts`:** Added `normalizeRemoteSubpath` (stripping leading/trailing `/`), `listRcloneTopLevelDirs`, and `RECENT_REMOTE_FOLDERS_KEY` (`loadRecentRemoteFolders` / `saveRecentRemoteFolder`).
- **`OnboardingModal.tsx`:** Auto-lists top-level remote folders (`📁 <dir>`) on remote selection, adds **Load Root (`/`)** + **Recent Folders** buttons, surfaces `"0 Markdown/YAML files found in <remote><subpath>"` inline, and separates `skipped: true` (**Skip for Now**) from `completed: true` (**Apply & Open Workspace** / **Direct to Settings**).
- **`LiveVaultWorkspace.tsx`:** Gates **Resume Onboarding** on `skipped && !completed` and mounts the **Kittlibr** module tab with **Browse `davjump:kittlib`**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 18 tests), and `npm run build`.

---

## `davjump:` Colon Fix, All-File-Type Vaultr Scan & `AnyMD DB: 0` Breakdown (`20261214-1616`)
- **`offlineBridge.ts`:** Added `normalizeRemoteName` (`davjump` -> `davjump:`) in `listRcloneTopLevelDirs` and `listRcloneRemoteFiles` so `davjump` + `meow-vault` always queries `{ fs: 'davjump:', remote: 'meow-vault' }` and displays `davjump:meow-vault`.
- **`localFilePicker.ts` & `offlineBridge.ts`:** Updated `readFilesFromInputList`, `readDirectoryHandleRecursive`, and `listRcloneRemoteFiles` to discover **all** non-directory file types (`.epub`, `.pdf`, `.zip`, `.md`, `.yaml`, etc.), reading full text only for `.md`/`.yaml`/`.txt` and lightweight metadata (`size`, `ext`, `isAnymdDb: false`) for binaries. Added `summarizeScannedFiles`.
- **`OnboardingModal.tsx` & `LiveVaultWorkspace.tsx`:** Rendered `Total Files · AnyMD DB · Unindexed Assets (Vaultr)` counters, extension breakdown chips, scrollable live file list, **"Open in Vaultr to Generate Sidecars →"** button when `AnyMD DB === 0`, and routed all discovered files into the **Vaultr** tab.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 19 tests), and `npm run build`.

---

## DB Editor/Viewer, SQL Import/Export (`😢`) & Sidecar Storage Mode (`20261214-1621`)
- **`src/utils/sqlBridge.ts`:** Added browser-safe `importSqlToAnymdRecords` (zero SQLite runtime dependency), `exportAnymdRecordsToSql` with `-- 😢 ${MR_SAN_SQL_EXPORT_MESSAGE}`, and `loadSidecarStorageMode` / `saveSidecarStorageMode` (`folder` | `inline` | `anymdz`, defaulting to `folder`).
- **`src/components/LiveVaultWorkspace.tsx`:** Added DB Toolbar (search, extension filter, **Import from SQL**, **Export to SQL (`😢`)**), live DB Editor/Viewer (frontmatter `title`/`status`/`tags` + body `<textarea>` + **Save Changes** + `plugin_meta.<namespace>` inspector), and **Sidecar Storage Mode** selector in the **Vaultr** tab.
- **`src/settings/SettingsDrawer.tsx`:** Mirrored **Sidecar Storage Mode** and **Export to SQL (`😢`)**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (19 files), `npm test` (2 files, 20 tests), and `npm run build`.

---

## Core `schema` Identifier, Vaultr Templates/Custom Builder & 200 MB AnyZip Gate (`20261214-1635`)
- **`src/anymd-core/schemaRegistry.ts` & `LiveVaultWorkspace.tsx`:**
  - Added `CORE_SCHEMA_ID = 'anymd/core_file'`, `buildCoreRecordMetadata`, `PREBUILT_VAULTR_SCHEMAS` (`vaultr/text`, `vaultr/audio`, `vaultr/video`, `vaultr/ebook`, `vaultr/image`, `vaultr/archive`), `extractSampleFileSchemaFields`, `saveCustomSchema`, and `applySchemaToRecord`.
  - Displayed `schema` badges on DB rows and inspector, added the dismissible **Open in Vaultr →** recommendation notice under the DB view, and wired pre-built templates + **Create Custom Schema from Sample File** in the **Vaultr** tab.
- **200 MB Massive-File AnyZip Gate (`src/anymd-core/anyzipDock.ts`, `src/utils/localFilePicker.ts`):**
  - Defined `MASSIVE_FILE_THRESHOLD_BYTES = 200 * 1024 * 1024` and `DEFAULT_ANYZIP_READY = false`; `>= 200 MB` files skip full-byte reads and defer `anyzip` record creation (`anyzipCandidate: true, anyzipRecordCreated: false`) until `isAnyZipReady === true`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (20 files), `npm test` (2 files, 21 tests), and `npm run build`.

---

## Vaultr `.zip` Virtual-Folder Guard & Three-Way SQL Routing (`20261214-1637`)
- **Vaultr `.zip` Virtual-Folder Mode (`src/utils/zipVirtualFolder.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `validateZipHeader` and `inspectZipVirtualEntries` (checking PKZIP magic & central directory via `JSZip` without extracting to disk, and surfacing `zipMalformedWarning` on corrupt archives).
  - Added **Treat ZIP as Folder** button in the **Vaultr** tab stamping `zipVirtualFolder: true, zipHeaderValid: true` under `plugin_meta.vaultr`.
- **Three-Way SQL Field Routing & `assets/` Extraction (`src/utils/sqlBridge.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `classifySqlField` (`yaml` | `file` | `md_body`), `resolveThumbnailPlaceholder` (`{{vault_root}}` resolution), and `extractedAssets` in `importSqlToAnymdRecords` (storing `./assets/<file>` links in YAML instead of raw base64).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 23 tests), and `npm run build`.

---

## Top-Bar Subfolder Chooser & Subfolder Mode (`20261214-1642`)
- **`src/utils/localFilePicker.ts`:** Added `SubfolderMode` (`'separate_vaults' | 'linked_alt_types'`), `loadSubfolderMode` / `saveSubfolderMode` (default `'separate_vaults'`), `extractSubfolders`, and `applySubfolderScope`.
- **`src/components/LiveVaultWorkspace.tsx` & `SettingsDrawer.tsx`:** Added **Subfolder Chooser** (`All Subfolders` + discovered `📁 <dir>`) and **Subfolder Handling Mode** (`separate_vaults` | `linked_alt_types`) in the top DB toolbar and mirrored in `SettingsDrawer.tsx`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Top-Bar `↻ Refresh` Button, Subfolder Chooser Fix & Recursive `.epub`/`.md` Discovery (`20261214-1648`)
- **`src/utils/localFilePicker.ts`:** Updated `extractSubfolders` to extract all nested directory prefixes (`a`, `a/b`) plus `extraDirs` (even when empty), and updated `applySubfolderScope` for nested path matching.
- **`src/utils/offlineBridge.ts`:** Added `ACTIVE_REMOTE_SOURCE_KEY` (`loadActiveRemoteSource` / `saveActiveRemoteSource`), passed `opt: { recurse: true }` in `listRcloneRemoteFiles` so `.epub`, `.md`, `.yaml`, and nested subfolder files are all discovered, and saved `IsDir: true` directories.
- **`src/components/LiveVaultWorkspace.tsx`:** Added **↻ Refresh** (`aria-label="Refresh vault files"`) in the top DB toolbar preserving active `selectedSubfolder`, `subfolderMode`, and schemas.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Clean Empty-State Default & Zero Hardcoded Paths (`20261214-1546`)
- Set `isLiveVaultMode` in `VaultWorkspaceLayout.tsx` to `true` unconditionally so `LiveVaultWorkspace.tsx` (clean empty state with zero `StoryCraft Lore`, `1420 LCMD`, or `Somatic & Spatial Routines` fixtures) is always the default.
- Removed hardcoded `M:\meow-vault` / `M:\No-kun\notes\*.md` paths from `offlineBridge.ts` (`<your-vault-folder>`) and `OnboardingModal.tsx` (`<chosen-folder>\*.md`).
- Persisted `chosenFolderLabel` in `LiveVaultWorkspace.tsx` via `stickyPrefs.ts` (`anymd_chosen_folder_label_v1`).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 14 tests), and `npm run build`.

---

## Interactive Button Audit ("No Lonely Buttons") (`20261214-1548`)
- Audited all `<button>` handlers across `OnboardingModal.tsx`, `SettingsDrawer.tsx`, `VaultIndexingStatusBadge.tsx`, `LiveVaultWorkspace.tsx`, and `VaultWorkspaceLayout.tsx`:
  - Wired `anymd:open-vault-config` and `onOpenVaultConfig` in `VaultWorkspaceLayout.tsx`.
  - Wired `onCancel` and `onRetry` on `<VaultIndexingStatusBadge />` in both `OnboardingModal.tsx` and `SettingsDrawer.tsx`.
- Added button-audit test in `tests/milestone8.unit.test.ts` verifying zero no-op `onClick={() => {}}` handlers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 15 tests), and `npm run build`.

---

## Backdrop-Click Lock & "Run Onboarding Again" Buttons (`20261214-1551`)
- **Backdrop-Click Lock (`OnboardingModal.tsx`):** Removed `onClick={onClose}` from the outer modal backdrop overlay and added an explicit **Skip for Now** button in the footer.
- **"Run Onboarding Again" & "Resume Onboarding" (`LiveVaultWorkspace.tsx`, `SettingsDrawer.tsx`):**
  - Added **Run Onboarding Again** in the `LiveVaultWorkspace` top bar, empty-vault state (alongside **Open Folder Chooser**, **Pick Files**, and **Open Vault Config**), and `SettingsDrawer`.
  - Added a **Resume Onboarding** pill in the `LiveVaultWorkspace` header when `files.length === 0`.
- Added unit test in `tests/milestone8.unit.test.ts` verifying the backdrop lock and **Run Onboarding Again** triggers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 16 tests), and `npm run build`.

---

## `isSettingsOpen` TDZ Crash Fix (`20261214-1556`)
- Removed the misplaced early `if (isLiveVaultMode)` return block (lines 185–272) in `src/components/VaultWorkspaceLayout.tsx` so all `useState` declarations (including `const [isSettingsOpen, setIsSettingsOpen] = useState(false)`) execute before the `if (isLiveVaultMode)` return.
- Added a `renderToStaticMarkup(<VaultWorkspaceLayout />)` smoke test in `tests/milestone8.unit.test.ts` confirming zero TDZ `ReferenceError`s.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 17 tests), and `npm run build`.

---

## Remote Root Normalization, Top-Level Folders, Kittlibr Tab & Resume Onboarding Fix (`20261214-1607`)
- **`offlineBridge.ts`:** Added `normalizeRemoteSubpath` (stripping leading/trailing `/`), `listRcloneTopLevelDirs`, and `RECENT_REMOTE_FOLDERS_KEY` (`loadRecentRemoteFolders` / `saveRecentRemoteFolder`).
- **`OnboardingModal.tsx`:** Auto-lists top-level remote folders (`📁 <dir>`) on remote selection, adds **Load Root (`/`)** + **Recent Folders** buttons, surfaces `"0 Markdown/YAML files found in <remote><subpath>"` inline, and separates `skipped: true` (**Skip for Now**) from `completed: true` (**Apply & Open Workspace** / **Direct to Settings**).
- **`LiveVaultWorkspace.tsx`:** Gates **Resume Onboarding** on `skipped && !completed` and mounts the **Kittlibr** module tab with **Browse `davjump:kittlib`**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 18 tests), and `npm run build`.

---

## `davjump:` Colon Fix, All-File-Type Vaultr Scan & `AnyMD DB: 0` Breakdown (`20261214-1616`)
- **`offlineBridge.ts`:** Added `normalizeRemoteName` (`davjump` -> `davjump:`) in `listRcloneTopLevelDirs` and `listRcloneRemoteFiles` so `davjump` + `meow-vault` always queries `{ fs: 'davjump:', remote: 'meow-vault' }` and displays `davjump:meow-vault`.
- **`localFilePicker.ts` & `offlineBridge.ts`:** Updated `readFilesFromInputList`, `readDirectoryHandleRecursive`, and `listRcloneRemoteFiles` to discover **all** non-directory file types (`.epub`, `.pdf`, `.zip`, `.md`, `.yaml`, etc.), reading full text only for `.md`/`.yaml`/`.txt` and lightweight metadata (`size`, `ext`, `isAnymdDb: false`) for binaries. Added `summarizeScannedFiles`.
- **`OnboardingModal.tsx` & `LiveVaultWorkspace.tsx`:** Rendered `Total Files · AnyMD DB · Unindexed Assets (Vaultr)` counters, extension breakdown chips, scrollable live file list, **"Open in Vaultr to Generate Sidecars →"** button when `AnyMD DB === 0`, and routed all discovered files into the **Vaultr** tab.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 19 tests), and `npm run build`.

---

## DB Editor/Viewer, SQL Import/Export (`😢`) & Sidecar Storage Mode (`20261214-1621`)
- **`src/utils/sqlBridge.ts`:** Added browser-safe `importSqlToAnymdRecords` (zero SQLite runtime dependency), `exportAnymdRecordsToSql` with `-- 😢 ${MR_SAN_SQL_EXPORT_MESSAGE}`, and `loadSidecarStorageMode` / `saveSidecarStorageMode` (`folder` | `inline` | `anymdz`, defaulting to `folder`).
- **`src/components/LiveVaultWorkspace.tsx`:** Added DB Toolbar (search, extension filter, **Import from SQL**, **Export to SQL (`😢`)**), live DB Editor/Viewer (frontmatter `title`/`status`/`tags` + body `<textarea>` + **Save Changes** + `plugin_meta.<namespace>` inspector), and **Sidecar Storage Mode** selector in the **Vaultr** tab.
- **`src/settings/SettingsDrawer.tsx`:** Mirrored **Sidecar Storage Mode** and **Export to SQL (`😢`)**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (19 files), `npm test` (2 files, 20 tests), and `npm run build`.

---

## Core `schema` Identifier, Vaultr Templates/Custom Builder & 200 MB AnyZip Gate (`20261214-1635`)
- **`src/anymd-core/schemaRegistry.ts` & `LiveVaultWorkspace.tsx`:**
  - Added `CORE_SCHEMA_ID = 'anymd/core_file'`, `buildCoreRecordMetadata`, `PREBUILT_VAULTR_SCHEMAS` (`vaultr/text`, `vaultr/audio`, `vaultr/video`, `vaultr/ebook`, `vaultr/image`, `vaultr/archive`), `extractSampleFileSchemaFields`, `saveCustomSchema`, and `applySchemaToRecord`.
  - Displayed `schema` badges on DB rows and inspector, added the dismissible **Open in Vaultr →** recommendation notice under the DB view, and wired pre-built templates + **Create Custom Schema from Sample File** in the **Vaultr** tab.
- **200 MB Massive-File AnyZip Gate (`src/anymd-core/anyzipDock.ts`, `src/utils/localFilePicker.ts`):**
  - Defined `MASSIVE_FILE_THRESHOLD_BYTES = 200 * 1024 * 1024` and `DEFAULT_ANYZIP_READY = false`; `>= 200 MB` files skip full-byte reads and defer `anyzip` record creation (`anyzipCandidate: true, anyzipRecordCreated: false`) until `isAnyZipReady === true`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (20 files), `npm test` (2 files, 21 tests), and `npm run build`.

---

## Vaultr `.zip` Virtual-Folder Guard & Three-Way SQL Routing (`20261214-1637`)
- **Vaultr `.zip` Virtual-Folder Mode (`src/utils/zipVirtualFolder.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `validateZipHeader` and `inspectZipVirtualEntries` (checking PKZIP magic & central directory via `JSZip` without extracting to disk, and surfacing `zipMalformedWarning` on corrupt archives).
  - Added **Treat ZIP as Folder** button in the **Vaultr** tab stamping `zipVirtualFolder: true, zipHeaderValid: true` under `plugin_meta.vaultr`.
- **Three-Way SQL Field Routing & `assets/` Extraction (`src/utils/sqlBridge.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `classifySqlField` (`yaml` | `file` | `md_body`), `resolveThumbnailPlaceholder` (`{{vault_root}}` resolution), and `extractedAssets` in `importSqlToAnymdRecords` (storing `./assets/<file>` links in YAML instead of raw base64).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 23 tests), and `npm run build`.

---

## Top-Bar Subfolder Chooser & Subfolder Mode (`20261214-1642`)
- **`src/utils/localFilePicker.ts`:** Added `SubfolderMode` (`'separate_vaults' | 'linked_alt_types'`), `loadSubfolderMode` / `saveSubfolderMode` (default `'separate_vaults'`), `extractSubfolders`, and `applySubfolderScope`.
- **`src/components/LiveVaultWorkspace.tsx` & `SettingsDrawer.tsx`:** Added **Subfolder Chooser** (`All Subfolders` + discovered `📁 <dir>`) and **Subfolder Handling Mode** (`separate_vaults` | `linked_alt_types`) in the top DB toolbar and mirrored in `SettingsDrawer.tsx`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Top-Bar `↻ Refresh` Button, Subfolder Chooser Fix & Recursive `.epub`/`.md` Discovery (`20261214-1648`)
- **`src/utils/localFilePicker.ts`:** Updated `extractSubfolders` to extract all nested directory prefixes (`a`, `a/b`) plus `extraDirs` (even when empty), and updated `applySubfolderScope` for nested path matching.
- **`src/utils/offlineBridge.ts`:** Added `ACTIVE_REMOTE_SOURCE_KEY` (`loadActiveRemoteSource` / `saveActiveRemoteSource`), passed `opt: { recurse: true }` in `listRcloneRemoteFiles` so `.epub`, `.md`, `.yaml`, and nested subfolder files are all discovered, and saved `IsDir: true` directories.
- **`src/components/LiveVaultWorkspace.tsx`:** Added **↻ Refresh** (`aria-label="Refresh vault files"`) in the top DB toolbar preserving active `selectedSubfolder`, `subfolderMode`, and schemas.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Vite Auto-Spawn `rclone` Bridge & Browser-Mode vs. Native Framing (`20261214-1536`)
- **`vite.config.ts`:**
  - Added `auto-spawn-rclone-rc` plugin in `configureServer` that probes `127.0.0.1:5572` and, if not listening, spawns `rclone rcd --rc-addr 127.0.0.1:5572 --rc-addr 0.0.0.0:5572 --rc-no-auth --rc-allow-origin=* --rc-serve` (`stdio: 'ignore'`, ignoring `ENOENT` if `rclone` is absent) and cleans up on Vite exit.
  - Added `/rclone-rc` dev proxy -> `http://127.0.0.1:5572`.
- **`src/utils/offlineBridge.ts`:** Added `/rclone-rc/rc/noop` and `/rclone-rc/config/listremotes` support.
- **`OnboardingModal.tsx` & `SettingsDrawer.tsx`:** Labeled the collapsible block **Manual Command (Only Needed for Static Web / Cross-Device LAN Browser Access)** with explicit **Web / Browser Mode Bridge** vs. **Full Built Packages (Windows `.exe` & Android `.apk` — Coming Next Milestone)** framing.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (17 files), `npm test` (2 files, 13 tests), and `npm run build`.

---

## Live Vault Hydration & Mounted Vaultr/AnyZip Modules (`20261214-1545`)
- **Purged Mock Seed Data in Live Vault Mode (`src/components/LiveVaultWorkspace.tsx`, `VaultWorkspaceLayout.tsx`):**
  - Created `LiveVaultWorkspace.tsx` rendering only real live parsed files (or a clean empty state with **Open Folder Chooser**, **Pick Files**, and **Connect `rclone`**) — zero `StoryCraft Lore`, `1420 LCMD`, or `Somatic & Spatial Routines` mock data.
  - Wired `VaultWorkspaceLayout.tsx` to enter `isLiveVaultMode` on onboarding completion or `anymd:files-loaded`.
- **Live `rclone` Remote File Loading (`src/utils/offlineBridge.ts`, `OnboardingModal.tsx`):**
  - Added `listRcloneRemoteFiles` (`POST /rclone-rc/operations/list` + `GET /rclone-rc/[<remote>]/<path>`) and wired remote subfolder + **Load Remote Files** into `OnboardingModal.tsx`.
- **Mounted `Vaultr` & `AnyZip` Panels (`LiveVaultWorkspace.tsx`):**
  - Rendered **Vaultr** (`.agv-sidecar.yaml` preview under `plugin_meta.vaultr`) and **AnyZip** (YAML structural wireframe & delta inspector under `plugin_meta.anyzip`) tabs whenever enabled in `stickyPrefs.ts`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 14 tests), and `npm run build`.

---

## Interactive Button Audit ("No Lonely Buttons") (`20261214-1548`)
- Audited all `<button>` handlers across `OnboardingModal.tsx`, `SettingsDrawer.tsx`, `VaultIndexingStatusBadge.tsx`, `LiveVaultWorkspace.tsx`, and `VaultWorkspaceLayout.tsx`:
  - Wired `anymd:open-vault-config` and `onOpenVaultConfig` in `VaultWorkspaceLayout.tsx`.
  - Wired `onCancel` and `onRetry` on `<VaultIndexingStatusBadge />` in both `OnboardingModal.tsx` and `SettingsDrawer.tsx`.
- Added button-audit test in `tests/milestone8.unit.test.ts` verifying zero no-op `onClick={() => {}}` handlers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 15 tests), and `npm run build`.

---

## Backdrop-Click Lock & "Run Onboarding Again" Buttons (`20261214-1551`)
- **Backdrop-Click Lock (`OnboardingModal.tsx`):** Removed `onClick={onClose}` from the outer modal backdrop overlay and added an explicit **Skip for Now** button in the footer.
- **"Run Onboarding Again" & "Resume Onboarding" (`LiveVaultWorkspace.tsx`, `SettingsDrawer.tsx`):**
  - Added **Run Onboarding Again** in the `LiveVaultWorkspace` top bar, empty-vault state (alongside **Open Folder Chooser**, **Pick Files**, and **Open Vault Config**), and `SettingsDrawer`.
  - Added a **Resume Onboarding** pill in the `LiveVaultWorkspace` header when `files.length === 0`.
- Added unit test in `tests/milestone8.unit.test.ts` verifying the backdrop lock and **Run Onboarding Again** triggers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 16 tests), and `npm run build`.

---

## `isSettingsOpen` TDZ Crash Fix (`20261214-1556`)
- Removed the misplaced early `if (isLiveVaultMode)` return block (lines 185–272) in `src/components/VaultWorkspaceLayout.tsx` so all `useState` declarations (including `const [isSettingsOpen, setIsSettingsOpen] = useState(false)`) execute before the `if (isLiveVaultMode)` return.
- Added a `renderToStaticMarkup(<VaultWorkspaceLayout />)` smoke test in `tests/milestone8.unit.test.ts` confirming zero TDZ `ReferenceError`s.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 17 tests), and `npm run build`.

---

## Remote Root Normalization, Top-Level Folders, Kittlibr Tab & Resume Onboarding Fix (`20261214-1607`)
- **`offlineBridge.ts`:** Added `normalizeRemoteSubpath` (stripping leading/trailing `/`), `listRcloneTopLevelDirs`, and `RECENT_REMOTE_FOLDERS_KEY` (`loadRecentRemoteFolders` / `saveRecentRemoteFolder`).
- **`OnboardingModal.tsx`:** Auto-lists top-level remote folders (`📁 <dir>`) on remote selection, adds **Load Root (`/`)** + **Recent Folders** buttons, surfaces `"0 Markdown/YAML files found in <remote><subpath>"` inline, and separates `skipped: true` (**Skip for Now**) from `completed: true` (**Apply & Open Workspace** / **Direct to Settings**).
- **`LiveVaultWorkspace.tsx`:** Gates **Resume Onboarding** on `skipped && !completed` and mounts the **Kittlibr** module tab with **Browse `davjump:kittlib`**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 18 tests), and `npm run build`.

---

## `davjump:` Colon Fix, All-File-Type Vaultr Scan & `AnyMD DB: 0` Breakdown (`20261214-1616`)
- **`offlineBridge.ts`:** Added `normalizeRemoteName` (`davjump` -> `davjump:`) in `listRcloneTopLevelDirs` and `listRcloneRemoteFiles` so `davjump` + `meow-vault` always queries `{ fs: 'davjump:', remote: 'meow-vault' }` and displays `davjump:meow-vault`.
- **`localFilePicker.ts` & `offlineBridge.ts`:** Updated `readFilesFromInputList`, `readDirectoryHandleRecursive`, and `listRcloneRemoteFiles` to discover **all** non-directory file types (`.epub`, `.pdf`, `.zip`, `.md`, `.yaml`, etc.), reading full text only for `.md`/`.yaml`/`.txt` and lightweight metadata (`size`, `ext`, `isAnymdDb: false`) for binaries. Added `summarizeScannedFiles`.
- **`OnboardingModal.tsx` & `LiveVaultWorkspace.tsx`:** Rendered `Total Files · AnyMD DB · Unindexed Assets (Vaultr)` counters, extension breakdown chips, scrollable live file list, **"Open in Vaultr to Generate Sidecars →"** button when `AnyMD DB === 0`, and routed all discovered files into the **Vaultr** tab.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 19 tests), and `npm run build`.

---

## DB Editor/Viewer, SQL Import/Export (`😢`) & Sidecar Storage Mode (`20261214-1621`)
- **`src/utils/sqlBridge.ts`:** Added browser-safe `importSqlToAnymdRecords` (zero SQLite runtime dependency), `exportAnymdRecordsToSql` with `-- 😢 ${MR_SAN_SQL_EXPORT_MESSAGE}`, and `loadSidecarStorageMode` / `saveSidecarStorageMode` (`folder` | `inline` | `anymdz`, defaulting to `folder`).
- **`src/components/LiveVaultWorkspace.tsx`:** Added DB Toolbar (search, extension filter, **Import from SQL**, **Export to SQL (`😢`)**), live DB Editor/Viewer (frontmatter `title`/`status`/`tags` + body `<textarea>` + **Save Changes** + `plugin_meta.<namespace>` inspector), and **Sidecar Storage Mode** selector in the **Vaultr** tab.
- **`src/settings/SettingsDrawer.tsx`:** Mirrored **Sidecar Storage Mode** and **Export to SQL (`😢`)**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (19 files), `npm test` (2 files, 20 tests), and `npm run build`.

---

## Core `schema` Identifier, Vaultr Templates/Custom Builder & 200 MB AnyZip Gate (`20261214-1635`)
- **`src/anymd-core/schemaRegistry.ts` & `LiveVaultWorkspace.tsx`:**
  - Added `CORE_SCHEMA_ID = 'anymd/core_file'`, `buildCoreRecordMetadata`, `PREBUILT_VAULTR_SCHEMAS` (`vaultr/text`, `vaultr/audio`, `vaultr/video`, `vaultr/ebook`, `vaultr/image`, `vaultr/archive`), `extractSampleFileSchemaFields`, `saveCustomSchema`, and `applySchemaToRecord`.
  - Displayed `schema` badges on DB rows and inspector, added the dismissible **Open in Vaultr →** recommendation notice under the DB view, and wired pre-built templates + **Create Custom Schema from Sample File** in the **Vaultr** tab.
- **200 MB Massive-File AnyZip Gate (`src/anymd-core/anyzipDock.ts`, `src/utils/localFilePicker.ts`):**
  - Defined `MASSIVE_FILE_THRESHOLD_BYTES = 200 * 1024 * 1024` and `DEFAULT_ANYZIP_READY = false`; `>= 200 MB` files skip full-byte reads and defer `anyzip` record creation (`anyzipCandidate: true, anyzipRecordCreated: false`) until `isAnyZipReady === true`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (20 files), `npm test` (2 files, 21 tests), and `npm run build`.

---

## Vaultr `.zip` Virtual-Folder Guard & Three-Way SQL Routing (`20261214-1637`)
- **Vaultr `.zip` Virtual-Folder Mode (`src/utils/zipVirtualFolder.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `validateZipHeader` and `inspectZipVirtualEntries` (checking PKZIP magic & central directory via `JSZip` without extracting to disk, and surfacing `zipMalformedWarning` on corrupt archives).
  - Added **Treat ZIP as Folder** button in the **Vaultr** tab stamping `zipVirtualFolder: true, zipHeaderValid: true` under `plugin_meta.vaultr`.
- **Three-Way SQL Field Routing & `assets/` Extraction (`src/utils/sqlBridge.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `classifySqlField` (`yaml` | `file` | `md_body`), `resolveThumbnailPlaceholder` (`{{vault_root}}` resolution), and `extractedAssets` in `importSqlToAnymdRecords` (storing `./assets/<file>` links in YAML instead of raw base64).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 23 tests), and `npm run build`.

---

## Top-Bar Subfolder Chooser & Subfolder Mode (`20261214-1642`)
- **`src/utils/localFilePicker.ts`:** Added `SubfolderMode` (`'separate_vaults' | 'linked_alt_types'`), `loadSubfolderMode` / `saveSubfolderMode` (default `'separate_vaults'`), `extractSubfolders`, and `applySubfolderScope`.
- **`src/components/LiveVaultWorkspace.tsx` & `SettingsDrawer.tsx`:** Added **Subfolder Chooser** (`All Subfolders` + discovered `📁 <dir>`) and **Subfolder Handling Mode** (`separate_vaults` | `linked_alt_types`) in the top DB toolbar and mirrored in `SettingsDrawer.tsx`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Top-Bar `↻ Refresh` Button, Subfolder Chooser Fix & Recursive `.epub`/`.md` Discovery (`20261214-1648`)
- **`src/utils/localFilePicker.ts`:** Updated `extractSubfolders` to extract all nested directory prefixes (`a`, `a/b`) plus `extraDirs` (even when empty), and updated `applySubfolderScope` for nested path matching.
- **`src/utils/offlineBridge.ts`:** Added `ACTIVE_REMOTE_SOURCE_KEY` (`loadActiveRemoteSource` / `saveActiveRemoteSource`), passed `opt: { recurse: true }` in `listRcloneRemoteFiles` so `.epub`, `.md`, `.yaml`, and nested subfolder files are all discovered, and saved `IsDir: true` directories.
- **`src/components/LiveVaultWorkspace.tsx`:** Added **↻ Refresh** (`aria-label="Refresh vault files"`) in the top DB toolbar preserving active `selectedSubfolder`, `subfolderMode`, and schemas.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Clean Empty-State Default & Zero Hardcoded Paths (`20261214-1546`)
- Set `isLiveVaultMode` in `VaultWorkspaceLayout.tsx` to `true` unconditionally so `LiveVaultWorkspace.tsx` (clean empty state with zero `StoryCraft Lore`, `1420 LCMD`, or `Somatic & Spatial Routines` fixtures) is always the default.
- Removed hardcoded `M:\meow-vault` / `M:\No-kun\notes\*.md` paths from `offlineBridge.ts` (`<your-vault-folder>`) and `OnboardingModal.tsx` (`<chosen-folder>\*.md`).
- Persisted `chosenFolderLabel` in `LiveVaultWorkspace.tsx` via `stickyPrefs.ts` (`anymd_chosen_folder_label_v1`).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 14 tests), and `npm run build`.

---

## Interactive Button Audit ("No Lonely Buttons") (`20261214-1548`)
- Audited all `<button>` handlers across `OnboardingModal.tsx`, `SettingsDrawer.tsx`, `VaultIndexingStatusBadge.tsx`, `LiveVaultWorkspace.tsx`, and `VaultWorkspaceLayout.tsx`:
  - Wired `anymd:open-vault-config` and `onOpenVaultConfig` in `VaultWorkspaceLayout.tsx`.
  - Wired `onCancel` and `onRetry` on `<VaultIndexingStatusBadge />` in both `OnboardingModal.tsx` and `SettingsDrawer.tsx`.
- Added button-audit test in `tests/milestone8.unit.test.ts` verifying zero no-op `onClick={() => {}}` handlers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 15 tests), and `npm run build`.

---

## Backdrop-Click Lock & "Run Onboarding Again" Buttons (`20261214-1551`)
- **Backdrop-Click Lock (`OnboardingModal.tsx`):** Removed `onClick={onClose}` from the outer modal backdrop overlay and added an explicit **Skip for Now** button in the footer.
- **"Run Onboarding Again" & "Resume Onboarding" (`LiveVaultWorkspace.tsx`, `SettingsDrawer.tsx`):**
  - Added **Run Onboarding Again** in the `LiveVaultWorkspace` top bar, empty-vault state (alongside **Open Folder Chooser**, **Pick Files**, and **Open Vault Config**), and `SettingsDrawer`.
  - Added a **Resume Onboarding** pill in the `LiveVaultWorkspace` header when `files.length === 0`.
- Added unit test in `tests/milestone8.unit.test.ts` verifying the backdrop lock and **Run Onboarding Again** triggers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 16 tests), and `npm run build`.

---

## `isSettingsOpen` TDZ Crash Fix (`20261214-1556`)
- Removed the misplaced early `if (isLiveVaultMode)` return block (lines 185–272) in `src/components/VaultWorkspaceLayout.tsx` so all `useState` declarations (including `const [isSettingsOpen, setIsSettingsOpen] = useState(false)`) execute before the `if (isLiveVaultMode)` return.
- Added a `renderToStaticMarkup(<VaultWorkspaceLayout />)` smoke test in `tests/milestone8.unit.test.ts` confirming zero TDZ `ReferenceError`s.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 17 tests), and `npm run build`.

---

## Remote Root Normalization, Top-Level Folders, Kittlibr Tab & Resume Onboarding Fix (`20261214-1607`)
- **`offlineBridge.ts`:** Added `normalizeRemoteSubpath` (stripping leading/trailing `/`), `listRcloneTopLevelDirs`, and `RECENT_REMOTE_FOLDERS_KEY` (`loadRecentRemoteFolders` / `saveRecentRemoteFolder`).
- **`OnboardingModal.tsx`:** Auto-lists top-level remote folders (`📁 <dir>`) on remote selection, adds **Load Root (`/`)** + **Recent Folders** buttons, surfaces `"0 Markdown/YAML files found in <remote><subpath>"` inline, and separates `skipped: true` (**Skip for Now**) from `completed: true` (**Apply & Open Workspace** / **Direct to Settings**).
- **`LiveVaultWorkspace.tsx`:** Gates **Resume Onboarding** on `skipped && !completed` and mounts the **Kittlibr** module tab with **Browse `davjump:kittlib`**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 18 tests), and `npm run build`.

---

## `davjump:` Colon Fix, All-File-Type Vaultr Scan & `AnyMD DB: 0` Breakdown (`20261214-1616`)
- **`offlineBridge.ts`:** Added `normalizeRemoteName` (`davjump` -> `davjump:`) in `listRcloneTopLevelDirs` and `listRcloneRemoteFiles` so `davjump` + `meow-vault` always queries `{ fs: 'davjump:', remote: 'meow-vault' }` and displays `davjump:meow-vault`.
- **`localFilePicker.ts` & `offlineBridge.ts`:** Updated `readFilesFromInputList`, `readDirectoryHandleRecursive`, and `listRcloneRemoteFiles` to discover **all** non-directory file types (`.epub`, `.pdf`, `.zip`, `.md`, `.yaml`, etc.), reading full text only for `.md`/`.yaml`/`.txt` and lightweight metadata (`size`, `ext`, `isAnymdDb: false`) for binaries. Added `summarizeScannedFiles`.
- **`OnboardingModal.tsx` & `LiveVaultWorkspace.tsx`:** Rendered `Total Files · AnyMD DB · Unindexed Assets (Vaultr)` counters, extension breakdown chips, scrollable live file list, **"Open in Vaultr to Generate Sidecars →"** button when `AnyMD DB === 0`, and routed all discovered files into the **Vaultr** tab.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 19 tests), and `npm run build`.

---

## DB Editor/Viewer, SQL Import/Export (`😢`) & Sidecar Storage Mode (`20261214-1621`)
- **`src/utils/sqlBridge.ts`:** Added browser-safe `importSqlToAnymdRecords` (zero SQLite runtime dependency), `exportAnymdRecordsToSql` with `-- 😢 ${MR_SAN_SQL_EXPORT_MESSAGE}`, and `loadSidecarStorageMode` / `saveSidecarStorageMode` (`folder` | `inline` | `anymdz`, defaulting to `folder`).
- **`src/components/LiveVaultWorkspace.tsx`:** Added DB Toolbar (search, extension filter, **Import from SQL**, **Export to SQL (`😢`)**), live DB Editor/Viewer (frontmatter `title`/`status`/`tags` + body `<textarea>` + **Save Changes** + `plugin_meta.<namespace>` inspector), and **Sidecar Storage Mode** selector in the **Vaultr** tab.
- **`src/settings/SettingsDrawer.tsx`:** Mirrored **Sidecar Storage Mode** and **Export to SQL (`😢`)**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (19 files), `npm test` (2 files, 20 tests), and `npm run build`.

---

## Core `schema` Identifier, Vaultr Templates/Custom Builder & 200 MB AnyZip Gate (`20261214-1635`)
- **`src/anymd-core/schemaRegistry.ts` & `LiveVaultWorkspace.tsx`:**
  - Added `CORE_SCHEMA_ID = 'anymd/core_file'`, `buildCoreRecordMetadata`, `PREBUILT_VAULTR_SCHEMAS` (`vaultr/text`, `vaultr/audio`, `vaultr/video`, `vaultr/ebook`, `vaultr/image`, `vaultr/archive`), `extractSampleFileSchemaFields`, `saveCustomSchema`, and `applySchemaToRecord`.
  - Displayed `schema` badges on DB rows and inspector, added the dismissible **Open in Vaultr →** recommendation notice under the DB view, and wired pre-built templates + **Create Custom Schema from Sample File** in the **Vaultr** tab.
- **200 MB Massive-File AnyZip Gate (`src/anymd-core/anyzipDock.ts`, `src/utils/localFilePicker.ts`):**
  - Defined `MASSIVE_FILE_THRESHOLD_BYTES = 200 * 1024 * 1024` and `DEFAULT_ANYZIP_READY = false`; `>= 200 MB` files skip full-byte reads and defer `anyzip` record creation (`anyzipCandidate: true, anyzipRecordCreated: false`) until `isAnyZipReady === true`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (20 files), `npm test` (2 files, 21 tests), and `npm run build`.

---

## Vaultr `.zip` Virtual-Folder Guard & Three-Way SQL Routing (`20261214-1637`)
- **Vaultr `.zip` Virtual-Folder Mode (`src/utils/zipVirtualFolder.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `validateZipHeader` and `inspectZipVirtualEntries` (checking PKZIP magic & central directory via `JSZip` without extracting to disk, and surfacing `zipMalformedWarning` on corrupt archives).
  - Added **Treat ZIP as Folder** button in the **Vaultr** tab stamping `zipVirtualFolder: true, zipHeaderValid: true` under `plugin_meta.vaultr`.
- **Three-Way SQL Field Routing & `assets/` Extraction (`src/utils/sqlBridge.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `classifySqlField` (`yaml` | `file` | `md_body`), `resolveThumbnailPlaceholder` (`{{vault_root}}` resolution), and `extractedAssets` in `importSqlToAnymdRecords` (storing `./assets/<file>` links in YAML instead of raw base64).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 23 tests), and `npm run build`.

---

## Top-Bar Subfolder Chooser & Subfolder Mode (`20261214-1642`)
- **`src/utils/localFilePicker.ts`:** Added `SubfolderMode` (`'separate_vaults' | 'linked_alt_types'`), `loadSubfolderMode` / `saveSubfolderMode` (default `'separate_vaults'`), `extractSubfolders`, and `applySubfolderScope`.
- **`src/components/LiveVaultWorkspace.tsx` & `SettingsDrawer.tsx`:** Added **Subfolder Chooser** (`All Subfolders` + discovered `📁 <dir>`) and **Subfolder Handling Mode** (`separate_vaults` | `linked_alt_types`) in the top DB toolbar and mirrored in `SettingsDrawer.tsx`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Top-Bar `↻ Refresh` Button, Subfolder Chooser Fix & Recursive `.epub`/`.md` Discovery (`20261214-1648`)
- **`src/utils/localFilePicker.ts`:** Updated `extractSubfolders` to extract all nested directory prefixes (`a`, `a/b`) plus `extraDirs` (even when empty), and updated `applySubfolderScope` for nested path matching.
- **`src/utils/offlineBridge.ts`:** Added `ACTIVE_REMOTE_SOURCE_KEY` (`loadActiveRemoteSource` / `saveActiveRemoteSource`), passed `opt: { recurse: true }` in `listRcloneRemoteFiles` so `.epub`, `.md`, `.yaml`, and nested subfolder files are all discovered, and saved `IsDir: true` directories.
- **`src/components/LiveVaultWorkspace.tsx`:** Added **↻ Refresh** (`aria-label="Refresh vault files"`) in the top DB toolbar preserving active `selectedSubfolder`, `subfolderMode`, and schemas.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Browser Sandbox vs. Native Executable Guidance (`20261214-1534`)
- Updated the **Quick Start** panel in `src/components/OnboardingModal.tsx` and `src/settings/SettingsDrawer.tsx` to clearly distinguish:
  - **Web / Browser Mode (GitHub Pages or LAN Vite):** `rclone` LAN/WebDAV listener is only needed in a browser to reach live remotes across devices; otherwise use **Open Folder Chooser** for mounted drives (`Z:\`, `T:\`, `M:\`) or Android **RoundSync (`rs`)** SAF entries.
  - **Native Desktop Executable (`.exe`):** Not restricted by the browser sandbox; invokes `rclone` and local/mounted vault paths directly without manual LAN broadcasting.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (17 files), `npm test` (2 files, 13 tests), and `npm run build`.

---

## Live Vault Hydration & Mounted Vaultr/AnyZip Modules (`20261214-1545`)
- **Purged Mock Seed Data in Live Vault Mode (`src/components/LiveVaultWorkspace.tsx`, `VaultWorkspaceLayout.tsx`):**
  - Created `LiveVaultWorkspace.tsx` rendering only real live parsed files (or a clean empty state with **Open Folder Chooser**, **Pick Files**, and **Connect `rclone`**) — zero `StoryCraft Lore`, `1420 LCMD`, or `Somatic & Spatial Routines` mock data.
  - Wired `VaultWorkspaceLayout.tsx` to enter `isLiveVaultMode` on onboarding completion or `anymd:files-loaded`.
- **Live `rclone` Remote File Loading (`src/utils/offlineBridge.ts`, `OnboardingModal.tsx`):**
  - Added `listRcloneRemoteFiles` (`POST /rclone-rc/operations/list` + `GET /rclone-rc/[<remote>]/<path>`) and wired remote subfolder + **Load Remote Files** into `OnboardingModal.tsx`.
- **Mounted `Vaultr` & `AnyZip` Panels (`LiveVaultWorkspace.tsx`):**
  - Rendered **Vaultr** (`.agv-sidecar.yaml` preview under `plugin_meta.vaultr`) and **AnyZip** (YAML structural wireframe & delta inspector under `plugin_meta.anyzip`) tabs whenever enabled in `stickyPrefs.ts`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 14 tests), and `npm run build`.

---

## Interactive Button Audit ("No Lonely Buttons") (`20261214-1548`)
- Audited all `<button>` handlers across `OnboardingModal.tsx`, `SettingsDrawer.tsx`, `VaultIndexingStatusBadge.tsx`, `LiveVaultWorkspace.tsx`, and `VaultWorkspaceLayout.tsx`:
  - Wired `anymd:open-vault-config` and `onOpenVaultConfig` in `VaultWorkspaceLayout.tsx`.
  - Wired `onCancel` and `onRetry` on `<VaultIndexingStatusBadge />` in both `OnboardingModal.tsx` and `SettingsDrawer.tsx`.
- Added button-audit test in `tests/milestone8.unit.test.ts` verifying zero no-op `onClick={() => {}}` handlers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 15 tests), and `npm run build`.

---

## Backdrop-Click Lock & "Run Onboarding Again" Buttons (`20261214-1551`)
- **Backdrop-Click Lock (`OnboardingModal.tsx`):** Removed `onClick={onClose}` from the outer modal backdrop overlay and added an explicit **Skip for Now** button in the footer.
- **"Run Onboarding Again" & "Resume Onboarding" (`LiveVaultWorkspace.tsx`, `SettingsDrawer.tsx`):**
  - Added **Run Onboarding Again** in the `LiveVaultWorkspace` top bar, empty-vault state (alongside **Open Folder Chooser**, **Pick Files**, and **Open Vault Config**), and `SettingsDrawer`.
  - Added a **Resume Onboarding** pill in the `LiveVaultWorkspace` header when `files.length === 0`.
- Added unit test in `tests/milestone8.unit.test.ts` verifying the backdrop lock and **Run Onboarding Again** triggers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 16 tests), and `npm run build`.

---

## `isSettingsOpen` TDZ Crash Fix (`20261214-1556`)
- Removed the misplaced early `if (isLiveVaultMode)` return block (lines 185–272) in `src/components/VaultWorkspaceLayout.tsx` so all `useState` declarations (including `const [isSettingsOpen, setIsSettingsOpen] = useState(false)`) execute before the `if (isLiveVaultMode)` return.
- Added a `renderToStaticMarkup(<VaultWorkspaceLayout />)` smoke test in `tests/milestone8.unit.test.ts` confirming zero TDZ `ReferenceError`s.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 17 tests), and `npm run build`.

---

## Remote Root Normalization, Top-Level Folders, Kittlibr Tab & Resume Onboarding Fix (`20261214-1607`)
- **`offlineBridge.ts`:** Added `normalizeRemoteSubpath` (stripping leading/trailing `/`), `listRcloneTopLevelDirs`, and `RECENT_REMOTE_FOLDERS_KEY` (`loadRecentRemoteFolders` / `saveRecentRemoteFolder`).
- **`OnboardingModal.tsx`:** Auto-lists top-level remote folders (`📁 <dir>`) on remote selection, adds **Load Root (`/`)** + **Recent Folders** buttons, surfaces `"0 Markdown/YAML files found in <remote><subpath>"` inline, and separates `skipped: true` (**Skip for Now**) from `completed: true` (**Apply & Open Workspace** / **Direct to Settings**).
- **`LiveVaultWorkspace.tsx`:** Gates **Resume Onboarding** on `skipped && !completed` and mounts the **Kittlibr** module tab with **Browse `davjump:kittlib`**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 18 tests), and `npm run build`.

---

## `davjump:` Colon Fix, All-File-Type Vaultr Scan & `AnyMD DB: 0` Breakdown (`20261214-1616`)
- **`offlineBridge.ts`:** Added `normalizeRemoteName` (`davjump` -> `davjump:`) in `listRcloneTopLevelDirs` and `listRcloneRemoteFiles` so `davjump` + `meow-vault` always queries `{ fs: 'davjump:', remote: 'meow-vault' }` and displays `davjump:meow-vault`.
- **`localFilePicker.ts` & `offlineBridge.ts`:** Updated `readFilesFromInputList`, `readDirectoryHandleRecursive`, and `listRcloneRemoteFiles` to discover **all** non-directory file types (`.epub`, `.pdf`, `.zip`, `.md`, `.yaml`, etc.), reading full text only for `.md`/`.yaml`/`.txt` and lightweight metadata (`size`, `ext`, `isAnymdDb: false`) for binaries. Added `summarizeScannedFiles`.
- **`OnboardingModal.tsx` & `LiveVaultWorkspace.tsx`:** Rendered `Total Files · AnyMD DB · Unindexed Assets (Vaultr)` counters, extension breakdown chips, scrollable live file list, **"Open in Vaultr to Generate Sidecars →"** button when `AnyMD DB === 0`, and routed all discovered files into the **Vaultr** tab.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 19 tests), and `npm run build`.

---

## DB Editor/Viewer, SQL Import/Export (`😢`) & Sidecar Storage Mode (`20261214-1621`)
- **`src/utils/sqlBridge.ts`:** Added browser-safe `importSqlToAnymdRecords` (zero SQLite runtime dependency), `exportAnymdRecordsToSql` with `-- 😢 ${MR_SAN_SQL_EXPORT_MESSAGE}`, and `loadSidecarStorageMode` / `saveSidecarStorageMode` (`folder` | `inline` | `anymdz`, defaulting to `folder`).
- **`src/components/LiveVaultWorkspace.tsx`:** Added DB Toolbar (search, extension filter, **Import from SQL**, **Export to SQL (`😢`)**), live DB Editor/Viewer (frontmatter `title`/`status`/`tags` + body `<textarea>` + **Save Changes** + `plugin_meta.<namespace>` inspector), and **Sidecar Storage Mode** selector in the **Vaultr** tab.
- **`src/settings/SettingsDrawer.tsx`:** Mirrored **Sidecar Storage Mode** and **Export to SQL (`😢`)**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (19 files), `npm test` (2 files, 20 tests), and `npm run build`.

---

## Core `schema` Identifier, Vaultr Templates/Custom Builder & 200 MB AnyZip Gate (`20261214-1635`)
- **`src/anymd-core/schemaRegistry.ts` & `LiveVaultWorkspace.tsx`:**
  - Added `CORE_SCHEMA_ID = 'anymd/core_file'`, `buildCoreRecordMetadata`, `PREBUILT_VAULTR_SCHEMAS` (`vaultr/text`, `vaultr/audio`, `vaultr/video`, `vaultr/ebook`, `vaultr/image`, `vaultr/archive`), `extractSampleFileSchemaFields`, `saveCustomSchema`, and `applySchemaToRecord`.
  - Displayed `schema` badges on DB rows and inspector, added the dismissible **Open in Vaultr →** recommendation notice under the DB view, and wired pre-built templates + **Create Custom Schema from Sample File** in the **Vaultr** tab.
- **200 MB Massive-File AnyZip Gate (`src/anymd-core/anyzipDock.ts`, `src/utils/localFilePicker.ts`):**
  - Defined `MASSIVE_FILE_THRESHOLD_BYTES = 200 * 1024 * 1024` and `DEFAULT_ANYZIP_READY = false`; `>= 200 MB` files skip full-byte reads and defer `anyzip` record creation (`anyzipCandidate: true, anyzipRecordCreated: false`) until `isAnyZipReady === true`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (20 files), `npm test` (2 files, 21 tests), and `npm run build`.

---

## Vaultr `.zip` Virtual-Folder Guard & Three-Way SQL Routing (`20261214-1637`)
- **Vaultr `.zip` Virtual-Folder Mode (`src/utils/zipVirtualFolder.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `validateZipHeader` and `inspectZipVirtualEntries` (checking PKZIP magic & central directory via `JSZip` without extracting to disk, and surfacing `zipMalformedWarning` on corrupt archives).
  - Added **Treat ZIP as Folder** button in the **Vaultr** tab stamping `zipVirtualFolder: true, zipHeaderValid: true` under `plugin_meta.vaultr`.
- **Three-Way SQL Field Routing & `assets/` Extraction (`src/utils/sqlBridge.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `classifySqlField` (`yaml` | `file` | `md_body`), `resolveThumbnailPlaceholder` (`{{vault_root}}` resolution), and `extractedAssets` in `importSqlToAnymdRecords` (storing `./assets/<file>` links in YAML instead of raw base64).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 23 tests), and `npm run build`.

---

## Top-Bar Subfolder Chooser & Subfolder Mode (`20261214-1642`)
- **`src/utils/localFilePicker.ts`:** Added `SubfolderMode` (`'separate_vaults' | 'linked_alt_types'`), `loadSubfolderMode` / `saveSubfolderMode` (default `'separate_vaults'`), `extractSubfolders`, and `applySubfolderScope`.
- **`src/components/LiveVaultWorkspace.tsx` & `SettingsDrawer.tsx`:** Added **Subfolder Chooser** (`All Subfolders` + discovered `📁 <dir>`) and **Subfolder Handling Mode** (`separate_vaults` | `linked_alt_types`) in the top DB toolbar and mirrored in `SettingsDrawer.tsx`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Top-Bar `↻ Refresh` Button, Subfolder Chooser Fix & Recursive `.epub`/`.md` Discovery (`20261214-1648`)
- **`src/utils/localFilePicker.ts`:** Updated `extractSubfolders` to extract all nested directory prefixes (`a`, `a/b`) plus `extraDirs` (even when empty), and updated `applySubfolderScope` for nested path matching.
- **`src/utils/offlineBridge.ts`:** Added `ACTIVE_REMOTE_SOURCE_KEY` (`loadActiveRemoteSource` / `saveActiveRemoteSource`), passed `opt: { recurse: true }` in `listRcloneRemoteFiles` so `.epub`, `.md`, `.yaml`, and nested subfolder files are all discovered, and saved `IsDir: true` directories.
- **`src/components/LiveVaultWorkspace.tsx`:** Added **↻ Refresh** (`aria-label="Refresh vault files"`) in the top DB toolbar preserving active `selectedSubfolder`, `subfolderMode`, and schemas.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Clean Empty-State Default & Zero Hardcoded Paths (`20261214-1546`)
- Set `isLiveVaultMode` in `VaultWorkspaceLayout.tsx` to `true` unconditionally so `LiveVaultWorkspace.tsx` (clean empty state with zero `StoryCraft Lore`, `1420 LCMD`, or `Somatic & Spatial Routines` fixtures) is always the default.
- Removed hardcoded `M:\meow-vault` / `M:\No-kun\notes\*.md` paths from `offlineBridge.ts` (`<your-vault-folder>`) and `OnboardingModal.tsx` (`<chosen-folder>\*.md`).
- Persisted `chosenFolderLabel` in `LiveVaultWorkspace.tsx` via `stickyPrefs.ts` (`anymd_chosen_folder_label_v1`).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 14 tests), and `npm run build`.

---

## Interactive Button Audit ("No Lonely Buttons") (`20261214-1548`)
- Audited all `<button>` handlers across `OnboardingModal.tsx`, `SettingsDrawer.tsx`, `VaultIndexingStatusBadge.tsx`, `LiveVaultWorkspace.tsx`, and `VaultWorkspaceLayout.tsx`:
  - Wired `anymd:open-vault-config` and `onOpenVaultConfig` in `VaultWorkspaceLayout.tsx`.
  - Wired `onCancel` and `onRetry` on `<VaultIndexingStatusBadge />` in both `OnboardingModal.tsx` and `SettingsDrawer.tsx`.
- Added button-audit test in `tests/milestone8.unit.test.ts` verifying zero no-op `onClick={() => {}}` handlers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 15 tests), and `npm run build`.

---

## Backdrop-Click Lock & "Run Onboarding Again" Buttons (`20261214-1551`)
- **Backdrop-Click Lock (`OnboardingModal.tsx`):** Removed `onClick={onClose}` from the outer modal backdrop overlay and added an explicit **Skip for Now** button in the footer.
- **"Run Onboarding Again" & "Resume Onboarding" (`LiveVaultWorkspace.tsx`, `SettingsDrawer.tsx`):**
  - Added **Run Onboarding Again** in the `LiveVaultWorkspace` top bar, empty-vault state (alongside **Open Folder Chooser**, **Pick Files**, and **Open Vault Config**), and `SettingsDrawer`.
  - Added a **Resume Onboarding** pill in the `LiveVaultWorkspace` header when `files.length === 0`.
- Added unit test in `tests/milestone8.unit.test.ts` verifying the backdrop lock and **Run Onboarding Again** triggers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 16 tests), and `npm run build`.

---

## `isSettingsOpen` TDZ Crash Fix (`20261214-1556`)
- Removed the misplaced early `if (isLiveVaultMode)` return block (lines 185–272) in `src/components/VaultWorkspaceLayout.tsx` so all `useState` declarations (including `const [isSettingsOpen, setIsSettingsOpen] = useState(false)`) execute before the `if (isLiveVaultMode)` return.
- Added a `renderToStaticMarkup(<VaultWorkspaceLayout />)` smoke test in `tests/milestone8.unit.test.ts` confirming zero TDZ `ReferenceError`s.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 17 tests), and `npm run build`.

---

## Remote Root Normalization, Top-Level Folders, Kittlibr Tab & Resume Onboarding Fix (`20261214-1607`)
- **`offlineBridge.ts`:** Added `normalizeRemoteSubpath` (stripping leading/trailing `/`), `listRcloneTopLevelDirs`, and `RECENT_REMOTE_FOLDERS_KEY` (`loadRecentRemoteFolders` / `saveRecentRemoteFolder`).
- **`OnboardingModal.tsx`:** Auto-lists top-level remote folders (`📁 <dir>`) on remote selection, adds **Load Root (`/`)** + **Recent Folders** buttons, surfaces `"0 Markdown/YAML files found in <remote><subpath>"` inline, and separates `skipped: true` (**Skip for Now**) from `completed: true` (**Apply & Open Workspace** / **Direct to Settings**).
- **`LiveVaultWorkspace.tsx`:** Gates **Resume Onboarding** on `skipped && !completed` and mounts the **Kittlibr** module tab with **Browse `davjump:kittlib`**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 18 tests), and `npm run build`.

---

## `davjump:` Colon Fix, All-File-Type Vaultr Scan & `AnyMD DB: 0` Breakdown (`20261214-1616`)
- **`offlineBridge.ts`:** Added `normalizeRemoteName` (`davjump` -> `davjump:`) in `listRcloneTopLevelDirs` and `listRcloneRemoteFiles` so `davjump` + `meow-vault` always queries `{ fs: 'davjump:', remote: 'meow-vault' }` and displays `davjump:meow-vault`.
- **`localFilePicker.ts` & `offlineBridge.ts`:** Updated `readFilesFromInputList`, `readDirectoryHandleRecursive`, and `listRcloneRemoteFiles` to discover **all** non-directory file types (`.epub`, `.pdf`, `.zip`, `.md`, `.yaml`, etc.), reading full text only for `.md`/`.yaml`/`.txt` and lightweight metadata (`size`, `ext`, `isAnymdDb: false`) for binaries. Added `summarizeScannedFiles`.
- **`OnboardingModal.tsx` & `LiveVaultWorkspace.tsx`:** Rendered `Total Files · AnyMD DB · Unindexed Assets (Vaultr)` counters, extension breakdown chips, scrollable live file list, **"Open in Vaultr to Generate Sidecars →"** button when `AnyMD DB === 0`, and routed all discovered files into the **Vaultr** tab.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 19 tests), and `npm run build`.

---

## DB Editor/Viewer, SQL Import/Export (`😢`) & Sidecar Storage Mode (`20261214-1621`)
- **`src/utils/sqlBridge.ts`:** Added browser-safe `importSqlToAnymdRecords` (zero SQLite runtime dependency), `exportAnymdRecordsToSql` with `-- 😢 ${MR_SAN_SQL_EXPORT_MESSAGE}`, and `loadSidecarStorageMode` / `saveSidecarStorageMode` (`folder` | `inline` | `anymdz`, defaulting to `folder`).
- **`src/components/LiveVaultWorkspace.tsx`:** Added DB Toolbar (search, extension filter, **Import from SQL**, **Export to SQL (`😢`)**), live DB Editor/Viewer (frontmatter `title`/`status`/`tags` + body `<textarea>` + **Save Changes** + `plugin_meta.<namespace>` inspector), and **Sidecar Storage Mode** selector in the **Vaultr** tab.
- **`src/settings/SettingsDrawer.tsx`:** Mirrored **Sidecar Storage Mode** and **Export to SQL (`😢`)**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (19 files), `npm test` (2 files, 20 tests), and `npm run build`.

---

## Core `schema` Identifier, Vaultr Templates/Custom Builder & 200 MB AnyZip Gate (`20261214-1635`)
- **`src/anymd-core/schemaRegistry.ts` & `LiveVaultWorkspace.tsx`:**
  - Added `CORE_SCHEMA_ID = 'anymd/core_file'`, `buildCoreRecordMetadata`, `PREBUILT_VAULTR_SCHEMAS` (`vaultr/text`, `vaultr/audio`, `vaultr/video`, `vaultr/ebook`, `vaultr/image`, `vaultr/archive`), `extractSampleFileSchemaFields`, `saveCustomSchema`, and `applySchemaToRecord`.
  - Displayed `schema` badges on DB rows and inspector, added the dismissible **Open in Vaultr →** recommendation notice under the DB view, and wired pre-built templates + **Create Custom Schema from Sample File** in the **Vaultr** tab.
- **200 MB Massive-File AnyZip Gate (`src/anymd-core/anyzipDock.ts`, `src/utils/localFilePicker.ts`):**
  - Defined `MASSIVE_FILE_THRESHOLD_BYTES = 200 * 1024 * 1024` and `DEFAULT_ANYZIP_READY = false`; `>= 200 MB` files skip full-byte reads and defer `anyzip` record creation (`anyzipCandidate: true, anyzipRecordCreated: false`) until `isAnyZipReady === true`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (20 files), `npm test` (2 files, 21 tests), and `npm run build`.

---

## Vaultr `.zip` Virtual-Folder Guard & Three-Way SQL Routing (`20261214-1637`)
- **Vaultr `.zip` Virtual-Folder Mode (`src/utils/zipVirtualFolder.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `validateZipHeader` and `inspectZipVirtualEntries` (checking PKZIP magic & central directory via `JSZip` without extracting to disk, and surfacing `zipMalformedWarning` on corrupt archives).
  - Added **Treat ZIP as Folder** button in the **Vaultr** tab stamping `zipVirtualFolder: true, zipHeaderValid: true` under `plugin_meta.vaultr`.
- **Three-Way SQL Field Routing & `assets/` Extraction (`src/utils/sqlBridge.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `classifySqlField` (`yaml` | `file` | `md_body`), `resolveThumbnailPlaceholder` (`{{vault_root}}` resolution), and `extractedAssets` in `importSqlToAnymdRecords` (storing `./assets/<file>` links in YAML instead of raw base64).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 23 tests), and `npm run build`.

---

## Top-Bar Subfolder Chooser & Subfolder Mode (`20261214-1642`)
- **`src/utils/localFilePicker.ts`:** Added `SubfolderMode` (`'separate_vaults' | 'linked_alt_types'`), `loadSubfolderMode` / `saveSubfolderMode` (default `'separate_vaults'`), `extractSubfolders`, and `applySubfolderScope`.
- **`src/components/LiveVaultWorkspace.tsx` & `SettingsDrawer.tsx`:** Added **Subfolder Chooser** (`All Subfolders` + discovered `📁 <dir>`) and **Subfolder Handling Mode** (`separate_vaults` | `linked_alt_types`) in the top DB toolbar and mirrored in `SettingsDrawer.tsx`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Top-Bar `↻ Refresh` Button, Subfolder Chooser Fix & Recursive `.epub`/`.md` Discovery (`20261214-1648`)
- **`src/utils/localFilePicker.ts`:** Updated `extractSubfolders` to extract all nested directory prefixes (`a`, `a/b`) plus `extraDirs` (even when empty), and updated `applySubfolderScope` for nested path matching.
- **`src/utils/offlineBridge.ts`:** Added `ACTIVE_REMOTE_SOURCE_KEY` (`loadActiveRemoteSource` / `saveActiveRemoteSource`), passed `opt: { recurse: true }` in `listRcloneRemoteFiles` so `.epub`, `.md`, `.yaml`, and nested subfolder files are all discovered, and saved `IsDir: true` directories.
- **`src/components/LiveVaultWorkspace.tsx`:** Added **↻ Refresh** (`aria-label="Refresh vault files"`) in the top DB toolbar preserving active `selectedSubfolder`, `subfolderMode`, and schemas.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Vite Auto-Spawn `rclone` Bridge & Browser-Mode vs. Native Framing (`20261214-1536`)
- **`vite.config.ts`:**
  - Added `auto-spawn-rclone-rc` plugin in `configureServer` that probes `127.0.0.1:5572` and, if not listening, spawns `rclone rcd --rc-addr 127.0.0.1:5572 --rc-addr 0.0.0.0:5572 --rc-no-auth --rc-allow-origin=* --rc-serve` (`stdio: 'ignore'`, ignoring `ENOENT` if `rclone` is absent) and cleans up on Vite exit.
  - Added `/rclone-rc` dev proxy -> `http://127.0.0.1:5572`.
- **`src/utils/offlineBridge.ts`:** Added `/rclone-rc/rc/noop` and `/rclone-rc/config/listremotes` support.
- **`OnboardingModal.tsx` & `SettingsDrawer.tsx`:** Labeled the collapsible block **Manual Command (Only Needed for Static Web / Cross-Device LAN Browser Access)** with explicit **Web / Browser Mode Bridge** vs. **Full Built Packages (Windows `.exe` & Android `.apk` — Coming Next Milestone)** framing.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (17 files), `npm test` (2 files, 13 tests), and `npm run build`.

---

## Live Vault Hydration & Mounted Vaultr/AnyZip Modules (`20261214-1545`)
- **Purged Mock Seed Data in Live Vault Mode (`src/components/LiveVaultWorkspace.tsx`, `VaultWorkspaceLayout.tsx`):**
  - Created `LiveVaultWorkspace.tsx` rendering only real live parsed files (or a clean empty state with **Open Folder Chooser**, **Pick Files**, and **Connect `rclone`**) — zero `StoryCraft Lore`, `1420 LCMD`, or `Somatic & Spatial Routines` mock data.
  - Wired `VaultWorkspaceLayout.tsx` to enter `isLiveVaultMode` on onboarding completion or `anymd:files-loaded`.
- **Live `rclone` Remote File Loading (`src/utils/offlineBridge.ts`, `OnboardingModal.tsx`):**
  - Added `listRcloneRemoteFiles` (`POST /rclone-rc/operations/list` + `GET /rclone-rc/[<remote>]/<path>`) and wired remote subfolder + **Load Remote Files** into `OnboardingModal.tsx`.
- **Mounted `Vaultr` & `AnyZip` Panels (`LiveVaultWorkspace.tsx`):**
  - Rendered **Vaultr** (`.agv-sidecar.yaml` preview under `plugin_meta.vaultr`) and **AnyZip** (YAML structural wireframe & delta inspector under `plugin_meta.anyzip`) tabs whenever enabled in `stickyPrefs.ts`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 14 tests), and `npm run build`.

---

## Interactive Button Audit ("No Lonely Buttons") (`20261214-1548`)
- Audited all `<button>` handlers across `OnboardingModal.tsx`, `SettingsDrawer.tsx`, `VaultIndexingStatusBadge.tsx`, `LiveVaultWorkspace.tsx`, and `VaultWorkspaceLayout.tsx`:
  - Wired `anymd:open-vault-config` and `onOpenVaultConfig` in `VaultWorkspaceLayout.tsx`.
  - Wired `onCancel` and `onRetry` on `<VaultIndexingStatusBadge />` in both `OnboardingModal.tsx` and `SettingsDrawer.tsx`.
- Added button-audit test in `tests/milestone8.unit.test.ts` verifying zero no-op `onClick={() => {}}` handlers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 15 tests), and `npm run build`.

---

## Backdrop-Click Lock & "Run Onboarding Again" Buttons (`20261214-1551`)
- **Backdrop-Click Lock (`OnboardingModal.tsx`):** Removed `onClick={onClose}` from the outer modal backdrop overlay and added an explicit **Skip for Now** button in the footer.
- **"Run Onboarding Again" & "Resume Onboarding" (`LiveVaultWorkspace.tsx`, `SettingsDrawer.tsx`):**
  - Added **Run Onboarding Again** in the `LiveVaultWorkspace` top bar, empty-vault state (alongside **Open Folder Chooser**, **Pick Files**, and **Open Vault Config**), and `SettingsDrawer`.
  - Added a **Resume Onboarding** pill in the `LiveVaultWorkspace` header when `files.length === 0`.
- Added unit test in `tests/milestone8.unit.test.ts` verifying the backdrop lock and **Run Onboarding Again** triggers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 16 tests), and `npm run build`.

---

## `isSettingsOpen` TDZ Crash Fix (`20261214-1556`)
- Removed the misplaced early `if (isLiveVaultMode)` return block (lines 185–272) in `src/components/VaultWorkspaceLayout.tsx` so all `useState` declarations (including `const [isSettingsOpen, setIsSettingsOpen] = useState(false)`) execute before the `if (isLiveVaultMode)` return.
- Added a `renderToStaticMarkup(<VaultWorkspaceLayout />)` smoke test in `tests/milestone8.unit.test.ts` confirming zero TDZ `ReferenceError`s.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 17 tests), and `npm run build`.

---

## Remote Root Normalization, Top-Level Folders, Kittlibr Tab & Resume Onboarding Fix (`20261214-1607`)
- **`offlineBridge.ts`:** Added `normalizeRemoteSubpath` (stripping leading/trailing `/`), `listRcloneTopLevelDirs`, and `RECENT_REMOTE_FOLDERS_KEY` (`loadRecentRemoteFolders` / `saveRecentRemoteFolder`).
- **`OnboardingModal.tsx`:** Auto-lists top-level remote folders (`📁 <dir>`) on remote selection, adds **Load Root (`/`)** + **Recent Folders** buttons, surfaces `"0 Markdown/YAML files found in <remote><subpath>"` inline, and separates `skipped: true` (**Skip for Now**) from `completed: true` (**Apply & Open Workspace** / **Direct to Settings**).
- **`LiveVaultWorkspace.tsx`:** Gates **Resume Onboarding** on `skipped && !completed` and mounts the **Kittlibr** module tab with **Browse `davjump:kittlib`**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 18 tests), and `npm run build`.

---

## `davjump:` Colon Fix, All-File-Type Vaultr Scan & `AnyMD DB: 0` Breakdown (`20261214-1616`)
- **`offlineBridge.ts`:** Added `normalizeRemoteName` (`davjump` -> `davjump:`) in `listRcloneTopLevelDirs` and `listRcloneRemoteFiles` so `davjump` + `meow-vault` always queries `{ fs: 'davjump:', remote: 'meow-vault' }` and displays `davjump:meow-vault`.
- **`localFilePicker.ts` & `offlineBridge.ts`:** Updated `readFilesFromInputList`, `readDirectoryHandleRecursive`, and `listRcloneRemoteFiles` to discover **all** non-directory file types (`.epub`, `.pdf`, `.zip`, `.md`, `.yaml`, etc.), reading full text only for `.md`/`.yaml`/`.txt` and lightweight metadata (`size`, `ext`, `isAnymdDb: false`) for binaries. Added `summarizeScannedFiles`.
- **`OnboardingModal.tsx` & `LiveVaultWorkspace.tsx`:** Rendered `Total Files · AnyMD DB · Unindexed Assets (Vaultr)` counters, extension breakdown chips, scrollable live file list, **"Open in Vaultr to Generate Sidecars →"** button when `AnyMD DB === 0`, and routed all discovered files into the **Vaultr** tab.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 19 tests), and `npm run build`.

---

## DB Editor/Viewer, SQL Import/Export (`😢`) & Sidecar Storage Mode (`20261214-1621`)
- **`src/utils/sqlBridge.ts`:** Added browser-safe `importSqlToAnymdRecords` (zero SQLite runtime dependency), `exportAnymdRecordsToSql` with `-- 😢 ${MR_SAN_SQL_EXPORT_MESSAGE}`, and `loadSidecarStorageMode` / `saveSidecarStorageMode` (`folder` | `inline` | `anymdz`, defaulting to `folder`).
- **`src/components/LiveVaultWorkspace.tsx`:** Added DB Toolbar (search, extension filter, **Import from SQL**, **Export to SQL (`😢`)**), live DB Editor/Viewer (frontmatter `title`/`status`/`tags` + body `<textarea>` + **Save Changes** + `plugin_meta.<namespace>` inspector), and **Sidecar Storage Mode** selector in the **Vaultr** tab.
- **`src/settings/SettingsDrawer.tsx`:** Mirrored **Sidecar Storage Mode** and **Export to SQL (`😢`)**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (19 files), `npm test` (2 files, 20 tests), and `npm run build`.

---

## Core `schema` Identifier, Vaultr Templates/Custom Builder & 200 MB AnyZip Gate (`20261214-1635`)
- **`src/anymd-core/schemaRegistry.ts` & `LiveVaultWorkspace.tsx`:**
  - Added `CORE_SCHEMA_ID = 'anymd/core_file'`, `buildCoreRecordMetadata`, `PREBUILT_VAULTR_SCHEMAS` (`vaultr/text`, `vaultr/audio`, `vaultr/video`, `vaultr/ebook`, `vaultr/image`, `vaultr/archive`), `extractSampleFileSchemaFields`, `saveCustomSchema`, and `applySchemaToRecord`.
  - Displayed `schema` badges on DB rows and inspector, added the dismissible **Open in Vaultr →** recommendation notice under the DB view, and wired pre-built templates + **Create Custom Schema from Sample File** in the **Vaultr** tab.
- **200 MB Massive-File AnyZip Gate (`src/anymd-core/anyzipDock.ts`, `src/utils/localFilePicker.ts`):**
  - Defined `MASSIVE_FILE_THRESHOLD_BYTES = 200 * 1024 * 1024` and `DEFAULT_ANYZIP_READY = false`; `>= 200 MB` files skip full-byte reads and defer `anyzip` record creation (`anyzipCandidate: true, anyzipRecordCreated: false`) until `isAnyZipReady === true`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (20 files), `npm test` (2 files, 21 tests), and `npm run build`.

---

## Vaultr `.zip` Virtual-Folder Guard & Three-Way SQL Routing (`20261214-1637`)
- **Vaultr `.zip` Virtual-Folder Mode (`src/utils/zipVirtualFolder.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `validateZipHeader` and `inspectZipVirtualEntries` (checking PKZIP magic & central directory via `JSZip` without extracting to disk, and surfacing `zipMalformedWarning` on corrupt archives).
  - Added **Treat ZIP as Folder** button in the **Vaultr** tab stamping `zipVirtualFolder: true, zipHeaderValid: true` under `plugin_meta.vaultr`.
- **Three-Way SQL Field Routing & `assets/` Extraction (`src/utils/sqlBridge.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `classifySqlField` (`yaml` | `file` | `md_body`), `resolveThumbnailPlaceholder` (`{{vault_root}}` resolution), and `extractedAssets` in `importSqlToAnymdRecords` (storing `./assets/<file>` links in YAML instead of raw base64).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 23 tests), and `npm run build`.

---

## Top-Bar Subfolder Chooser & Subfolder Mode (`20261214-1642`)
- **`src/utils/localFilePicker.ts`:** Added `SubfolderMode` (`'separate_vaults' | 'linked_alt_types'`), `loadSubfolderMode` / `saveSubfolderMode` (default `'separate_vaults'`), `extractSubfolders`, and `applySubfolderScope`.
- **`src/components/LiveVaultWorkspace.tsx` & `SettingsDrawer.tsx`:** Added **Subfolder Chooser** (`All Subfolders` + discovered `📁 <dir>`) and **Subfolder Handling Mode** (`separate_vaults` | `linked_alt_types`) in the top DB toolbar and mirrored in `SettingsDrawer.tsx`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Top-Bar `↻ Refresh` Button, Subfolder Chooser Fix & Recursive `.epub`/`.md` Discovery (`20261214-1648`)
- **`src/utils/localFilePicker.ts`:** Updated `extractSubfolders` to extract all nested directory prefixes (`a`, `a/b`) plus `extraDirs` (even when empty), and updated `applySubfolderScope` for nested path matching.
- **`src/utils/offlineBridge.ts`:** Added `ACTIVE_REMOTE_SOURCE_KEY` (`loadActiveRemoteSource` / `saveActiveRemoteSource`), passed `opt: { recurse: true }` in `listRcloneRemoteFiles` so `.epub`, `.md`, `.yaml`, and nested subfolder files are all discovered, and saved `IsDir: true` directories.
- **`src/components/LiveVaultWorkspace.tsx`:** Added **↻ Refresh** (`aria-label="Refresh vault files"`) in the top DB toolbar preserving active `selectedSubfolder`, `subfolderMode`, and schemas.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Clean Empty-State Default & Zero Hardcoded Paths (`20261214-1546`)
- Set `isLiveVaultMode` in `VaultWorkspaceLayout.tsx` to `true` unconditionally so `LiveVaultWorkspace.tsx` (clean empty state with zero `StoryCraft Lore`, `1420 LCMD`, or `Somatic & Spatial Routines` fixtures) is always the default.
- Removed hardcoded `M:\meow-vault` / `M:\No-kun\notes\*.md` paths from `offlineBridge.ts` (`<your-vault-folder>`) and `OnboardingModal.tsx` (`<chosen-folder>\*.md`).
- Persisted `chosenFolderLabel` in `LiveVaultWorkspace.tsx` via `stickyPrefs.ts` (`anymd_chosen_folder_label_v1`).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 14 tests), and `npm run build`.

---

## Interactive Button Audit ("No Lonely Buttons") (`20261214-1548`)
- Audited all `<button>` handlers across `OnboardingModal.tsx`, `SettingsDrawer.tsx`, `VaultIndexingStatusBadge.tsx`, `LiveVaultWorkspace.tsx`, and `VaultWorkspaceLayout.tsx`:
  - Wired `anymd:open-vault-config` and `onOpenVaultConfig` in `VaultWorkspaceLayout.tsx`.
  - Wired `onCancel` and `onRetry` on `<VaultIndexingStatusBadge />` in both `OnboardingModal.tsx` and `SettingsDrawer.tsx`.
- Added button-audit test in `tests/milestone8.unit.test.ts` verifying zero no-op `onClick={() => {}}` handlers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 15 tests), and `npm run build`.

---

## Backdrop-Click Lock & "Run Onboarding Again" Buttons (`20261214-1551`)
- **Backdrop-Click Lock (`OnboardingModal.tsx`):** Removed `onClick={onClose}` from the outer modal backdrop overlay and added an explicit **Skip for Now** button in the footer.
- **"Run Onboarding Again" & "Resume Onboarding" (`LiveVaultWorkspace.tsx`, `SettingsDrawer.tsx`):**
  - Added **Run Onboarding Again** in the `LiveVaultWorkspace` top bar, empty-vault state (alongside **Open Folder Chooser**, **Pick Files**, and **Open Vault Config**), and `SettingsDrawer`.
  - Added a **Resume Onboarding** pill in the `LiveVaultWorkspace` header when `files.length === 0`.
- Added unit test in `tests/milestone8.unit.test.ts` verifying the backdrop lock and **Run Onboarding Again** triggers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 16 tests), and `npm run build`.

---

## `isSettingsOpen` TDZ Crash Fix (`20261214-1556`)
- Removed the misplaced early `if (isLiveVaultMode)` return block (lines 185–272) in `src/components/VaultWorkspaceLayout.tsx` so all `useState` declarations (including `const [isSettingsOpen, setIsSettingsOpen] = useState(false)`) execute before the `if (isLiveVaultMode)` return.
- Added a `renderToStaticMarkup(<VaultWorkspaceLayout />)` smoke test in `tests/milestone8.unit.test.ts` confirming zero TDZ `ReferenceError`s.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 17 tests), and `npm run build`.

---

## Remote Root Normalization, Top-Level Folders, Kittlibr Tab & Resume Onboarding Fix (`20261214-1607`)
- **`offlineBridge.ts`:** Added `normalizeRemoteSubpath` (stripping leading/trailing `/`), `listRcloneTopLevelDirs`, and `RECENT_REMOTE_FOLDERS_KEY` (`loadRecentRemoteFolders` / `saveRecentRemoteFolder`).
- **`OnboardingModal.tsx`:** Auto-lists top-level remote folders (`📁 <dir>`) on remote selection, adds **Load Root (`/`)** + **Recent Folders** buttons, surfaces `"0 Markdown/YAML files found in <remote><subpath>"` inline, and separates `skipped: true` (**Skip for Now**) from `completed: true` (**Apply & Open Workspace** / **Direct to Settings**).
- **`LiveVaultWorkspace.tsx`:** Gates **Resume Onboarding** on `skipped && !completed` and mounts the **Kittlibr** module tab with **Browse `davjump:kittlib`**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 18 tests), and `npm run build`.

---

## `davjump:` Colon Fix, All-File-Type Vaultr Scan & `AnyMD DB: 0` Breakdown (`20261214-1616`)
- **`offlineBridge.ts`:** Added `normalizeRemoteName` (`davjump` -> `davjump:`) in `listRcloneTopLevelDirs` and `listRcloneRemoteFiles` so `davjump` + `meow-vault` always queries `{ fs: 'davjump:', remote: 'meow-vault' }` and displays `davjump:meow-vault`.
- **`localFilePicker.ts` & `offlineBridge.ts`:** Updated `readFilesFromInputList`, `readDirectoryHandleRecursive`, and `listRcloneRemoteFiles` to discover **all** non-directory file types (`.epub`, `.pdf`, `.zip`, `.md`, `.yaml`, etc.), reading full text only for `.md`/`.yaml`/`.txt` and lightweight metadata (`size`, `ext`, `isAnymdDb: false`) for binaries. Added `summarizeScannedFiles`.
- **`OnboardingModal.tsx` & `LiveVaultWorkspace.tsx`:** Rendered `Total Files · AnyMD DB · Unindexed Assets (Vaultr)` counters, extension breakdown chips, scrollable live file list, **"Open in Vaultr to Generate Sidecars →"** button when `AnyMD DB === 0`, and routed all discovered files into the **Vaultr** tab.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 19 tests), and `npm run build`.

---

## DB Editor/Viewer, SQL Import/Export (`😢`) & Sidecar Storage Mode (`20261214-1621`)
- **`src/utils/sqlBridge.ts`:** Added browser-safe `importSqlToAnymdRecords` (zero SQLite runtime dependency), `exportAnymdRecordsToSql` with `-- 😢 ${MR_SAN_SQL_EXPORT_MESSAGE}`, and `loadSidecarStorageMode` / `saveSidecarStorageMode` (`folder` | `inline` | `anymdz`, defaulting to `folder`).
- **`src/components/LiveVaultWorkspace.tsx`:** Added DB Toolbar (search, extension filter, **Import from SQL**, **Export to SQL (`😢`)**), live DB Editor/Viewer (frontmatter `title`/`status`/`tags` + body `<textarea>` + **Save Changes** + `plugin_meta.<namespace>` inspector), and **Sidecar Storage Mode** selector in the **Vaultr** tab.
- **`src/settings/SettingsDrawer.tsx`:** Mirrored **Sidecar Storage Mode** and **Export to SQL (`😢`)**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (19 files), `npm test` (2 files, 20 tests), and `npm run build`.

---

## Core `schema` Identifier, Vaultr Templates/Custom Builder & 200 MB AnyZip Gate (`20261214-1635`)
- **`src/anymd-core/schemaRegistry.ts` & `LiveVaultWorkspace.tsx`:**
  - Added `CORE_SCHEMA_ID = 'anymd/core_file'`, `buildCoreRecordMetadata`, `PREBUILT_VAULTR_SCHEMAS` (`vaultr/text`, `vaultr/audio`, `vaultr/video`, `vaultr/ebook`, `vaultr/image`, `vaultr/archive`), `extractSampleFileSchemaFields`, `saveCustomSchema`, and `applySchemaToRecord`.
  - Displayed `schema` badges on DB rows and inspector, added the dismissible **Open in Vaultr →** recommendation notice under the DB view, and wired pre-built templates + **Create Custom Schema from Sample File** in the **Vaultr** tab.
- **200 MB Massive-File AnyZip Gate (`src/anymd-core/anyzipDock.ts`, `src/utils/localFilePicker.ts`):**
  - Defined `MASSIVE_FILE_THRESHOLD_BYTES = 200 * 1024 * 1024` and `DEFAULT_ANYZIP_READY = false`; `>= 200 MB` files skip full-byte reads and defer `anyzip` record creation (`anyzipCandidate: true, anyzipRecordCreated: false`) until `isAnyZipReady === true`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (20 files), `npm test` (2 files, 21 tests), and `npm run build`.

---

## Vaultr `.zip` Virtual-Folder Guard & Three-Way SQL Routing (`20261214-1637`)
- **Vaultr `.zip` Virtual-Folder Mode (`src/utils/zipVirtualFolder.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `validateZipHeader` and `inspectZipVirtualEntries` (checking PKZIP magic & central directory via `JSZip` without extracting to disk, and surfacing `zipMalformedWarning` on corrupt archives).
  - Added **Treat ZIP as Folder** button in the **Vaultr** tab stamping `zipVirtualFolder: true, zipHeaderValid: true` under `plugin_meta.vaultr`.
- **Three-Way SQL Field Routing & `assets/` Extraction (`src/utils/sqlBridge.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `classifySqlField` (`yaml` | `file` | `md_body`), `resolveThumbnailPlaceholder` (`{{vault_root}}` resolution), and `extractedAssets` in `importSqlToAnymdRecords` (storing `./assets/<file>` links in YAML instead of raw base64).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 23 tests), and `npm run build`.

---

## Top-Bar Subfolder Chooser & Subfolder Mode (`20261214-1642`)
- **`src/utils/localFilePicker.ts`:** Added `SubfolderMode` (`'separate_vaults' | 'linked_alt_types'`), `loadSubfolderMode` / `saveSubfolderMode` (default `'separate_vaults'`), `extractSubfolders`, and `applySubfolderScope`.
- **`src/components/LiveVaultWorkspace.tsx` & `SettingsDrawer.tsx`:** Added **Subfolder Chooser** (`All Subfolders` + discovered `📁 <dir>`) and **Subfolder Handling Mode** (`separate_vaults` | `linked_alt_types`) in the top DB toolbar and mirrored in `SettingsDrawer.tsx`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Top-Bar `↻ Refresh` Button, Subfolder Chooser Fix & Recursive `.epub`/`.md` Discovery (`20261214-1648`)
- **`src/utils/localFilePicker.ts`:** Updated `extractSubfolders` to extract all nested directory prefixes (`a`, `a/b`) plus `extraDirs` (even when empty), and updated `applySubfolderScope` for nested path matching.
- **`src/utils/offlineBridge.ts`:** Added `ACTIVE_REMOTE_SOURCE_KEY` (`loadActiveRemoteSource` / `saveActiveRemoteSource`), passed `opt: { recurse: true }` in `listRcloneRemoteFiles` so `.epub`, `.md`, `.yaml`, and nested subfolder files are all discovered, and saved `IsDir: true` directories.
- **`src/components/LiveVaultWorkspace.tsx`:** Added **↻ Refresh** (`aria-label="Refresh vault files"`) in the top DB toolbar preserving active `selectedSubfolder`, `subfolderMode`, and schemas.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Interactive Yellow Sync & Index Status Interface (`20261214-1512`)
- Upgraded `src/components/VaultIndexingStatusBadge.tsx` with `computeIndexingEta` and interactive 4-state drawers:
  - **Gray (`needs-approval`):** User-driven **Proceed** button before indexing/syncing.
  - **Yellow (`indexing`):** Yellow checkmark inside spinning circular arrow wheel; clicking opens the **Sync & Index Status Interface** (index count, `%` bar, rolling ETA, current filename, **Pause / Resume**, **Cancel Indexing**, and fast cloud access `.yaml` sidecar explanation).
  - **Green (`indexed`):** Green checkmark with sparkles (`✨`) when 100% of files are indexed with zero errors.
  - **Red (`error`):** Clicking opens **Fix Suggestions** (Local Cache Folder, LAN Host/Port `8080`, RoundSync SAF wait, and **Retry failed files**).
- Updated `tests/milestone8.unit.test.ts` (`computeIndexingEta` + `needs-approval` state).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (17 files), `npm test` (2 files, 12 tests), and `npm run build`.

---

## WebDAV/RC Detection, Embedded Quick Start & Added Servers (`20261214-1525`)
- **Fixed `detectRcloneBridge` (`src/utils/offlineBridge.ts`):**
  - Probes WebDAV (`OPTIONS /`, `PROPFIND /` `Depth: 0`, `GET /` accepting `200`, `204`, `207`, `401`, `405`), `/api/status`, and RC (`POST :5572/rc/noop`, `/rc/noop`).
  - Queries `POST :5572/config/listremotes` via `fetchRcloneRemotes` to list configured `rclone` remotes (`davjump:`, `Koofr:`, etc.).
  - Surfaces specific CORS diagnostic (`rclone port responded or blocked by CORS on <host>:<port> — include --allow-origin=*`) on `TypeError`.
- **Embedded Quick Start, Added Servers & Card Order (`OnboardingModal.tsx`, `SettingsDrawer.tsx`):**
  - Moved **rclone Host & Added Servers** card directly **above** the **Local Folder Chooser** card.
  - Added collapsible **Quick Start: Start rclone on Desktop (Copy-Paste)** with 1-click **Copy Command** (`RCLONE_QUICKSTART_COMMAND`) and 3 inline steps.
  - Replaced recent chips with **Added Servers** (`host:port`, `✓ Previously connected`, **Connect** / **Remove**), added **Configured rclone Remotes** selector, and wired **Proceed** on the Gray badge.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (17 files), `npm test` (2 files, 13 tests), and `npm run build`.

---

## Live Vault Hydration & Mounted Vaultr/AnyZip Modules (`20261214-1545`)
- **Purged Mock Seed Data in Live Vault Mode (`src/components/LiveVaultWorkspace.tsx`, `VaultWorkspaceLayout.tsx`):**
  - Created `LiveVaultWorkspace.tsx` rendering only real live parsed files (or a clean empty state with **Open Folder Chooser**, **Pick Files**, and **Connect `rclone`**) — zero `StoryCraft Lore`, `1420 LCMD`, or `Somatic & Spatial Routines` mock data.
  - Wired `VaultWorkspaceLayout.tsx` to enter `isLiveVaultMode` on onboarding completion or `anymd:files-loaded`.
- **Live `rclone` Remote File Loading (`src/utils/offlineBridge.ts`, `OnboardingModal.tsx`):**
  - Added `listRcloneRemoteFiles` (`POST /rclone-rc/operations/list` + `GET /rclone-rc/[<remote>]/<path>`) and wired remote subfolder + **Load Remote Files** into `OnboardingModal.tsx`.
- **Mounted `Vaultr` & `AnyZip` Panels (`LiveVaultWorkspace.tsx`):**
  - Rendered **Vaultr** (`.agv-sidecar.yaml` preview under `plugin_meta.vaultr`) and **AnyZip** (YAML structural wireframe & delta inspector under `plugin_meta.anyzip`) tabs whenever enabled in `stickyPrefs.ts`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 14 tests), and `npm run build`.

---

## Interactive Button Audit ("No Lonely Buttons") (`20261214-1548`)
- Audited all `<button>` handlers across `OnboardingModal.tsx`, `SettingsDrawer.tsx`, `VaultIndexingStatusBadge.tsx`, `LiveVaultWorkspace.tsx`, and `VaultWorkspaceLayout.tsx`:
  - Wired `anymd:open-vault-config` and `onOpenVaultConfig` in `VaultWorkspaceLayout.tsx`.
  - Wired `onCancel` and `onRetry` on `<VaultIndexingStatusBadge />` in both `OnboardingModal.tsx` and `SettingsDrawer.tsx`.
- Added button-audit test in `tests/milestone8.unit.test.ts` verifying zero no-op `onClick={() => {}}` handlers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 15 tests), and `npm run build`.

---

## Backdrop-Click Lock & "Run Onboarding Again" Buttons (`20261214-1551`)
- **Backdrop-Click Lock (`OnboardingModal.tsx`):** Removed `onClick={onClose}` from the outer modal backdrop overlay and added an explicit **Skip for Now** button in the footer.
- **"Run Onboarding Again" & "Resume Onboarding" (`LiveVaultWorkspace.tsx`, `SettingsDrawer.tsx`):**
  - Added **Run Onboarding Again** in the `LiveVaultWorkspace` top bar, empty-vault state (alongside **Open Folder Chooser**, **Pick Files**, and **Open Vault Config**), and `SettingsDrawer`.
  - Added a **Resume Onboarding** pill in the `LiveVaultWorkspace` header when `files.length === 0`.
- Added unit test in `tests/milestone8.unit.test.ts` verifying the backdrop lock and **Run Onboarding Again** triggers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 16 tests), and `npm run build`.

---

## `isSettingsOpen` TDZ Crash Fix (`20261214-1556`)
- Removed the misplaced early `if (isLiveVaultMode)` return block (lines 185–272) in `src/components/VaultWorkspaceLayout.tsx` so all `useState` declarations (including `const [isSettingsOpen, setIsSettingsOpen] = useState(false)`) execute before the `if (isLiveVaultMode)` return.
- Added a `renderToStaticMarkup(<VaultWorkspaceLayout />)` smoke test in `tests/milestone8.unit.test.ts` confirming zero TDZ `ReferenceError`s.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 17 tests), and `npm run build`.

---

## Remote Root Normalization, Top-Level Folders, Kittlibr Tab & Resume Onboarding Fix (`20261214-1607`)
- **`offlineBridge.ts`:** Added `normalizeRemoteSubpath` (stripping leading/trailing `/`), `listRcloneTopLevelDirs`, and `RECENT_REMOTE_FOLDERS_KEY` (`loadRecentRemoteFolders` / `saveRecentRemoteFolder`).
- **`OnboardingModal.tsx`:** Auto-lists top-level remote folders (`📁 <dir>`) on remote selection, adds **Load Root (`/`)** + **Recent Folders** buttons, surfaces `"0 Markdown/YAML files found in <remote><subpath>"` inline, and separates `skipped: true` (**Skip for Now**) from `completed: true` (**Apply & Open Workspace** / **Direct to Settings**).
- **`LiveVaultWorkspace.tsx`:** Gates **Resume Onboarding** on `skipped && !completed` and mounts the **Kittlibr** module tab with **Browse `davjump:kittlib`**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 18 tests), and `npm run build`.

---

## `davjump:` Colon Fix, All-File-Type Vaultr Scan & `AnyMD DB: 0` Breakdown (`20261214-1616`)
- **`offlineBridge.ts`:** Added `normalizeRemoteName` (`davjump` -> `davjump:`) in `listRcloneTopLevelDirs` and `listRcloneRemoteFiles` so `davjump` + `meow-vault` always queries `{ fs: 'davjump:', remote: 'meow-vault' }` and displays `davjump:meow-vault`.
- **`localFilePicker.ts` & `offlineBridge.ts`:** Updated `readFilesFromInputList`, `readDirectoryHandleRecursive`, and `listRcloneRemoteFiles` to discover **all** non-directory file types (`.epub`, `.pdf`, `.zip`, `.md`, `.yaml`, etc.), reading full text only for `.md`/`.yaml`/`.txt` and lightweight metadata (`size`, `ext`, `isAnymdDb: false`) for binaries. Added `summarizeScannedFiles`.
- **`OnboardingModal.tsx` & `LiveVaultWorkspace.tsx`:** Rendered `Total Files · AnyMD DB · Unindexed Assets (Vaultr)` counters, extension breakdown chips, scrollable live file list, **"Open in Vaultr to Generate Sidecars →"** button when `AnyMD DB === 0`, and routed all discovered files into the **Vaultr** tab.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 19 tests), and `npm run build`.

---

## DB Editor/Viewer, SQL Import/Export (`😢`) & Sidecar Storage Mode (`20261214-1621`)
- **`src/utils/sqlBridge.ts`:** Added browser-safe `importSqlToAnymdRecords` (zero SQLite runtime dependency), `exportAnymdRecordsToSql` with `-- 😢 ${MR_SAN_SQL_EXPORT_MESSAGE}`, and `loadSidecarStorageMode` / `saveSidecarStorageMode` (`folder` | `inline` | `anymdz`, defaulting to `folder`).
- **`src/components/LiveVaultWorkspace.tsx`:** Added DB Toolbar (search, extension filter, **Import from SQL**, **Export to SQL (`😢`)**), live DB Editor/Viewer (frontmatter `title`/`status`/`tags` + body `<textarea>` + **Save Changes** + `plugin_meta.<namespace>` inspector), and **Sidecar Storage Mode** selector in the **Vaultr** tab.
- **`src/settings/SettingsDrawer.tsx`:** Mirrored **Sidecar Storage Mode** and **Export to SQL (`😢`)**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (19 files), `npm test` (2 files, 20 tests), and `npm run build`.

---

## Core `schema` Identifier, Vaultr Templates/Custom Builder & 200 MB AnyZip Gate (`20261214-1635`)
- **`src/anymd-core/schemaRegistry.ts` & `LiveVaultWorkspace.tsx`:**
  - Added `CORE_SCHEMA_ID = 'anymd/core_file'`, `buildCoreRecordMetadata`, `PREBUILT_VAULTR_SCHEMAS` (`vaultr/text`, `vaultr/audio`, `vaultr/video`, `vaultr/ebook`, `vaultr/image`, `vaultr/archive`), `extractSampleFileSchemaFields`, `saveCustomSchema`, and `applySchemaToRecord`.
  - Displayed `schema` badges on DB rows and inspector, added the dismissible **Open in Vaultr →** recommendation notice under the DB view, and wired pre-built templates + **Create Custom Schema from Sample File** in the **Vaultr** tab.
- **200 MB Massive-File AnyZip Gate (`src/anymd-core/anyzipDock.ts`, `src/utils/localFilePicker.ts`):**
  - Defined `MASSIVE_FILE_THRESHOLD_BYTES = 200 * 1024 * 1024` and `DEFAULT_ANYZIP_READY = false`; `>= 200 MB` files skip full-byte reads and defer `anyzip` record creation (`anyzipCandidate: true, anyzipRecordCreated: false`) until `isAnyZipReady === true`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (20 files), `npm test` (2 files, 21 tests), and `npm run build`.

---

## Vaultr `.zip` Virtual-Folder Guard & Three-Way SQL Routing (`20261214-1637`)
- **Vaultr `.zip` Virtual-Folder Mode (`src/utils/zipVirtualFolder.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `validateZipHeader` and `inspectZipVirtualEntries` (checking PKZIP magic & central directory via `JSZip` without extracting to disk, and surfacing `zipMalformedWarning` on corrupt archives).
  - Added **Treat ZIP as Folder** button in the **Vaultr** tab stamping `zipVirtualFolder: true, zipHeaderValid: true` under `plugin_meta.vaultr`.
- **Three-Way SQL Field Routing & `assets/` Extraction (`src/utils/sqlBridge.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `classifySqlField` (`yaml` | `file` | `md_body`), `resolveThumbnailPlaceholder` (`{{vault_root}}` resolution), and `extractedAssets` in `importSqlToAnymdRecords` (storing `./assets/<file>` links in YAML instead of raw base64).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 23 tests), and `npm run build`.

---

## Top-Bar Subfolder Chooser & Subfolder Mode (`20261214-1642`)
- **`src/utils/localFilePicker.ts`:** Added `SubfolderMode` (`'separate_vaults' | 'linked_alt_types'`), `loadSubfolderMode` / `saveSubfolderMode` (default `'separate_vaults'`), `extractSubfolders`, and `applySubfolderScope`.
- **`src/components/LiveVaultWorkspace.tsx` & `SettingsDrawer.tsx`:** Added **Subfolder Chooser** (`All Subfolders` + discovered `📁 <dir>`) and **Subfolder Handling Mode** (`separate_vaults` | `linked_alt_types`) in the top DB toolbar and mirrored in `SettingsDrawer.tsx`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Top-Bar `↻ Refresh` Button, Subfolder Chooser Fix & Recursive `.epub`/`.md` Discovery (`20261214-1648`)
- **`src/utils/localFilePicker.ts`:** Updated `extractSubfolders` to extract all nested directory prefixes (`a`, `a/b`) plus `extraDirs` (even when empty), and updated `applySubfolderScope` for nested path matching.
- **`src/utils/offlineBridge.ts`:** Added `ACTIVE_REMOTE_SOURCE_KEY` (`loadActiveRemoteSource` / `saveActiveRemoteSource`), passed `opt: { recurse: true }` in `listRcloneRemoteFiles` so `.epub`, `.md`, `.yaml`, and nested subfolder files are all discovered, and saved `IsDir: true` directories.
- **`src/components/LiveVaultWorkspace.tsx`:** Added **↻ Refresh** (`aria-label="Refresh vault files"`) in the top DB toolbar preserving active `selectedSubfolder`, `subfolderMode`, and schemas.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Clean Empty-State Default & Zero Hardcoded Paths (`20261214-1546`)
- Set `isLiveVaultMode` in `VaultWorkspaceLayout.tsx` to `true` unconditionally so `LiveVaultWorkspace.tsx` (clean empty state with zero `StoryCraft Lore`, `1420 LCMD`, or `Somatic & Spatial Routines` fixtures) is always the default.
- Removed hardcoded `M:\meow-vault` / `M:\No-kun\notes\*.md` paths from `offlineBridge.ts` (`<your-vault-folder>`) and `OnboardingModal.tsx` (`<chosen-folder>\*.md`).
- Persisted `chosenFolderLabel` in `LiveVaultWorkspace.tsx` via `stickyPrefs.ts` (`anymd_chosen_folder_label_v1`).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 14 tests), and `npm run build`.

---

## Interactive Button Audit ("No Lonely Buttons") (`20261214-1548`)
- Audited all `<button>` handlers across `OnboardingModal.tsx`, `SettingsDrawer.tsx`, `VaultIndexingStatusBadge.tsx`, `LiveVaultWorkspace.tsx`, and `VaultWorkspaceLayout.tsx`:
  - Wired `anymd:open-vault-config` and `onOpenVaultConfig` in `VaultWorkspaceLayout.tsx`.
  - Wired `onCancel` and `onRetry` on `<VaultIndexingStatusBadge />` in both `OnboardingModal.tsx` and `SettingsDrawer.tsx`.
- Added button-audit test in `tests/milestone8.unit.test.ts` verifying zero no-op `onClick={() => {}}` handlers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 15 tests), and `npm run build`.

---

## Backdrop-Click Lock & "Run Onboarding Again" Buttons (`20261214-1551`)
- **Backdrop-Click Lock (`OnboardingModal.tsx`):** Removed `onClick={onClose}` from the outer modal backdrop overlay and added an explicit **Skip for Now** button in the footer.
- **"Run Onboarding Again" & "Resume Onboarding" (`LiveVaultWorkspace.tsx`, `SettingsDrawer.tsx`):**
  - Added **Run Onboarding Again** in the `LiveVaultWorkspace` top bar, empty-vault state (alongside **Open Folder Chooser**, **Pick Files**, and **Open Vault Config**), and `SettingsDrawer`.
  - Added a **Resume Onboarding** pill in the `LiveVaultWorkspace` header when `files.length === 0`.
- Added unit test in `tests/milestone8.unit.test.ts` verifying the backdrop lock and **Run Onboarding Again** triggers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 16 tests), and `npm run build`.

---

## `isSettingsOpen` TDZ Crash Fix (`20261214-1556`)
- Removed the misplaced early `if (isLiveVaultMode)` return block (lines 185–272) in `src/components/VaultWorkspaceLayout.tsx` so all `useState` declarations (including `const [isSettingsOpen, setIsSettingsOpen] = useState(false)`) execute before the `if (isLiveVaultMode)` return.
- Added a `renderToStaticMarkup(<VaultWorkspaceLayout />)` smoke test in `tests/milestone8.unit.test.ts` confirming zero TDZ `ReferenceError`s.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 17 tests), and `npm run build`.

---

## Remote Root Normalization, Top-Level Folders, Kittlibr Tab & Resume Onboarding Fix (`20261214-1607`)
- **`offlineBridge.ts`:** Added `normalizeRemoteSubpath` (stripping leading/trailing `/`), `listRcloneTopLevelDirs`, and `RECENT_REMOTE_FOLDERS_KEY` (`loadRecentRemoteFolders` / `saveRecentRemoteFolder`).
- **`OnboardingModal.tsx`:** Auto-lists top-level remote folders (`📁 <dir>`) on remote selection, adds **Load Root (`/`)** + **Recent Folders** buttons, surfaces `"0 Markdown/YAML files found in <remote><subpath>"` inline, and separates `skipped: true` (**Skip for Now**) from `completed: true` (**Apply & Open Workspace** / **Direct to Settings**).
- **`LiveVaultWorkspace.tsx`:** Gates **Resume Onboarding** on `skipped && !completed` and mounts the **Kittlibr** module tab with **Browse `davjump:kittlib`**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 18 tests), and `npm run build`.

---

## `davjump:` Colon Fix, All-File-Type Vaultr Scan & `AnyMD DB: 0` Breakdown (`20261214-1616`)
- **`offlineBridge.ts`:** Added `normalizeRemoteName` (`davjump` -> `davjump:`) in `listRcloneTopLevelDirs` and `listRcloneRemoteFiles` so `davjump` + `meow-vault` always queries `{ fs: 'davjump:', remote: 'meow-vault' }` and displays `davjump:meow-vault`.
- **`localFilePicker.ts` & `offlineBridge.ts`:** Updated `readFilesFromInputList`, `readDirectoryHandleRecursive`, and `listRcloneRemoteFiles` to discover **all** non-directory file types (`.epub`, `.pdf`, `.zip`, `.md`, `.yaml`, etc.), reading full text only for `.md`/`.yaml`/`.txt` and lightweight metadata (`size`, `ext`, `isAnymdDb: false`) for binaries. Added `summarizeScannedFiles`.
- **`OnboardingModal.tsx` & `LiveVaultWorkspace.tsx`:** Rendered `Total Files · AnyMD DB · Unindexed Assets (Vaultr)` counters, extension breakdown chips, scrollable live file list, **"Open in Vaultr to Generate Sidecars →"** button when `AnyMD DB === 0`, and routed all discovered files into the **Vaultr** tab.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 19 tests), and `npm run build`.

---

## DB Editor/Viewer, SQL Import/Export (`😢`) & Sidecar Storage Mode (`20261214-1621`)
- **`src/utils/sqlBridge.ts`:** Added browser-safe `importSqlToAnymdRecords` (zero SQLite runtime dependency), `exportAnymdRecordsToSql` with `-- 😢 ${MR_SAN_SQL_EXPORT_MESSAGE}`, and `loadSidecarStorageMode` / `saveSidecarStorageMode` (`folder` | `inline` | `anymdz`, defaulting to `folder`).
- **`src/components/LiveVaultWorkspace.tsx`:** Added DB Toolbar (search, extension filter, **Import from SQL**, **Export to SQL (`😢`)**), live DB Editor/Viewer (frontmatter `title`/`status`/`tags` + body `<textarea>` + **Save Changes** + `plugin_meta.<namespace>` inspector), and **Sidecar Storage Mode** selector in the **Vaultr** tab.
- **`src/settings/SettingsDrawer.tsx`:** Mirrored **Sidecar Storage Mode** and **Export to SQL (`😢`)**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (19 files), `npm test` (2 files, 20 tests), and `npm run build`.

---

## Core `schema` Identifier, Vaultr Templates/Custom Builder & 200 MB AnyZip Gate (`20261214-1635`)
- **`src/anymd-core/schemaRegistry.ts` & `LiveVaultWorkspace.tsx`:**
  - Added `CORE_SCHEMA_ID = 'anymd/core_file'`, `buildCoreRecordMetadata`, `PREBUILT_VAULTR_SCHEMAS` (`vaultr/text`, `vaultr/audio`, `vaultr/video`, `vaultr/ebook`, `vaultr/image`, `vaultr/archive`), `extractSampleFileSchemaFields`, `saveCustomSchema`, and `applySchemaToRecord`.
  - Displayed `schema` badges on DB rows and inspector, added the dismissible **Open in Vaultr →** recommendation notice under the DB view, and wired pre-built templates + **Create Custom Schema from Sample File** in the **Vaultr** tab.
- **200 MB Massive-File AnyZip Gate (`src/anymd-core/anyzipDock.ts`, `src/utils/localFilePicker.ts`):**
  - Defined `MASSIVE_FILE_THRESHOLD_BYTES = 200 * 1024 * 1024` and `DEFAULT_ANYZIP_READY = false`; `>= 200 MB` files skip full-byte reads and defer `anyzip` record creation (`anyzipCandidate: true, anyzipRecordCreated: false`) until `isAnyZipReady === true`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (20 files), `npm test` (2 files, 21 tests), and `npm run build`.

---

## Vaultr `.zip` Virtual-Folder Guard & Three-Way SQL Routing (`20261214-1637`)
- **Vaultr `.zip` Virtual-Folder Mode (`src/utils/zipVirtualFolder.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `validateZipHeader` and `inspectZipVirtualEntries` (checking PKZIP magic & central directory via `JSZip` without extracting to disk, and surfacing `zipMalformedWarning` on corrupt archives).
  - Added **Treat ZIP as Folder** button in the **Vaultr** tab stamping `zipVirtualFolder: true, zipHeaderValid: true` under `plugin_meta.vaultr`.
- **Three-Way SQL Field Routing & `assets/` Extraction (`src/utils/sqlBridge.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `classifySqlField` (`yaml` | `file` | `md_body`), `resolveThumbnailPlaceholder` (`{{vault_root}}` resolution), and `extractedAssets` in `importSqlToAnymdRecords` (storing `./assets/<file>` links in YAML instead of raw base64).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 23 tests), and `npm run build`.

---

## Top-Bar Subfolder Chooser & Subfolder Mode (`20261214-1642`)
- **`src/utils/localFilePicker.ts`:** Added `SubfolderMode` (`'separate_vaults' | 'linked_alt_types'`), `loadSubfolderMode` / `saveSubfolderMode` (default `'separate_vaults'`), `extractSubfolders`, and `applySubfolderScope`.
- **`src/components/LiveVaultWorkspace.tsx` & `SettingsDrawer.tsx`:** Added **Subfolder Chooser** (`All Subfolders` + discovered `📁 <dir>`) and **Subfolder Handling Mode** (`separate_vaults` | `linked_alt_types`) in the top DB toolbar and mirrored in `SettingsDrawer.tsx`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Top-Bar `↻ Refresh` Button, Subfolder Chooser Fix & Recursive `.epub`/`.md` Discovery (`20261214-1648`)
- **`src/utils/localFilePicker.ts`:** Updated `extractSubfolders` to extract all nested directory prefixes (`a`, `a/b`) plus `extraDirs` (even when empty), and updated `applySubfolderScope` for nested path matching.
- **`src/utils/offlineBridge.ts`:** Added `ACTIVE_REMOTE_SOURCE_KEY` (`loadActiveRemoteSource` / `saveActiveRemoteSource`), passed `opt: { recurse: true }` in `listRcloneRemoteFiles` so `.epub`, `.md`, `.yaml`, and nested subfolder files are all discovered, and saved `IsDir: true` directories.
- **`src/components/LiveVaultWorkspace.tsx`:** Added **↻ Refresh** (`aria-label="Refresh vault files"`) in the top DB toolbar preserving active `selectedSubfolder`, `subfolderMode`, and schemas.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Vite Auto-Spawn `rclone` Bridge & Browser-Mode vs. Native Framing (`20261214-1536`)
- **`vite.config.ts`:**
  - Added `auto-spawn-rclone-rc` plugin in `configureServer` that probes `127.0.0.1:5572` and, if not listening, spawns `rclone rcd --rc-addr 127.0.0.1:5572 --rc-addr 0.0.0.0:5572 --rc-no-auth --rc-allow-origin=* --rc-serve` (`stdio: 'ignore'`, ignoring `ENOENT` if `rclone` is absent) and cleans up on Vite exit.
  - Added `/rclone-rc` dev proxy -> `http://127.0.0.1:5572`.
- **`src/utils/offlineBridge.ts`:** Added `/rclone-rc/rc/noop` and `/rclone-rc/config/listremotes` support.
- **`OnboardingModal.tsx` & `SettingsDrawer.tsx`:** Labeled the collapsible block **Manual Command (Only Needed for Static Web / Cross-Device LAN Browser Access)** with explicit **Web / Browser Mode Bridge** vs. **Full Built Packages (Windows `.exe` & Android `.apk` — Coming Next Milestone)** framing.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (17 files), `npm test` (2 files, 13 tests), and `npm run build`.

---

## Live Vault Hydration & Mounted Vaultr/AnyZip Modules (`20261214-1545`)
- **Purged Mock Seed Data in Live Vault Mode (`src/components/LiveVaultWorkspace.tsx`, `VaultWorkspaceLayout.tsx`):**
  - Created `LiveVaultWorkspace.tsx` rendering only real live parsed files (or a clean empty state with **Open Folder Chooser**, **Pick Files**, and **Connect `rclone`**) — zero `StoryCraft Lore`, `1420 LCMD`, or `Somatic & Spatial Routines` mock data.
  - Wired `VaultWorkspaceLayout.tsx` to enter `isLiveVaultMode` on onboarding completion or `anymd:files-loaded`.
- **Live `rclone` Remote File Loading (`src/utils/offlineBridge.ts`, `OnboardingModal.tsx`):**
  - Added `listRcloneRemoteFiles` (`POST /rclone-rc/operations/list` + `GET /rclone-rc/[<remote>]/<path>`) and wired remote subfolder + **Load Remote Files** into `OnboardingModal.tsx`.
- **Mounted `Vaultr` & `AnyZip` Panels (`LiveVaultWorkspace.tsx`):**
  - Rendered **Vaultr** (`.agv-sidecar.yaml` preview under `plugin_meta.vaultr`) and **AnyZip** (YAML structural wireframe & delta inspector under `plugin_meta.anyzip`) tabs whenever enabled in `stickyPrefs.ts`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 14 tests), and `npm run build`.

---

## Interactive Button Audit ("No Lonely Buttons") (`20261214-1548`)
- Audited all `<button>` handlers across `OnboardingModal.tsx`, `SettingsDrawer.tsx`, `VaultIndexingStatusBadge.tsx`, `LiveVaultWorkspace.tsx`, and `VaultWorkspaceLayout.tsx`:
  - Wired `anymd:open-vault-config` and `onOpenVaultConfig` in `VaultWorkspaceLayout.tsx`.
  - Wired `onCancel` and `onRetry` on `<VaultIndexingStatusBadge />` in both `OnboardingModal.tsx` and `SettingsDrawer.tsx`.
- Added button-audit test in `tests/milestone8.unit.test.ts` verifying zero no-op `onClick={() => {}}` handlers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 15 tests), and `npm run build`.

---

## Backdrop-Click Lock & "Run Onboarding Again" Buttons (`20261214-1551`)
- **Backdrop-Click Lock (`OnboardingModal.tsx`):** Removed `onClick={onClose}` from the outer modal backdrop overlay and added an explicit **Skip for Now** button in the footer.
- **"Run Onboarding Again" & "Resume Onboarding" (`LiveVaultWorkspace.tsx`, `SettingsDrawer.tsx`):**
  - Added **Run Onboarding Again** in the `LiveVaultWorkspace` top bar, empty-vault state (alongside **Open Folder Chooser**, **Pick Files**, and **Open Vault Config**), and `SettingsDrawer`.
  - Added a **Resume Onboarding** pill in the `LiveVaultWorkspace` header when `files.length === 0`.
- Added unit test in `tests/milestone8.unit.test.ts` verifying the backdrop lock and **Run Onboarding Again** triggers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 16 tests), and `npm run build`.

---

## `isSettingsOpen` TDZ Crash Fix (`20261214-1556`)
- Removed the misplaced early `if (isLiveVaultMode)` return block (lines 185–272) in `src/components/VaultWorkspaceLayout.tsx` so all `useState` declarations (including `const [isSettingsOpen, setIsSettingsOpen] = useState(false)`) execute before the `if (isLiveVaultMode)` return.
- Added a `renderToStaticMarkup(<VaultWorkspaceLayout />)` smoke test in `tests/milestone8.unit.test.ts` confirming zero TDZ `ReferenceError`s.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 17 tests), and `npm run build`.

---

## Remote Root Normalization, Top-Level Folders, Kittlibr Tab & Resume Onboarding Fix (`20261214-1607`)
- **`offlineBridge.ts`:** Added `normalizeRemoteSubpath` (stripping leading/trailing `/`), `listRcloneTopLevelDirs`, and `RECENT_REMOTE_FOLDERS_KEY` (`loadRecentRemoteFolders` / `saveRecentRemoteFolder`).
- **`OnboardingModal.tsx`:** Auto-lists top-level remote folders (`📁 <dir>`) on remote selection, adds **Load Root (`/`)** + **Recent Folders** buttons, surfaces `"0 Markdown/YAML files found in <remote><subpath>"` inline, and separates `skipped: true` (**Skip for Now**) from `completed: true` (**Apply & Open Workspace** / **Direct to Settings**).
- **`LiveVaultWorkspace.tsx`:** Gates **Resume Onboarding** on `skipped && !completed` and mounts the **Kittlibr** module tab with **Browse `davjump:kittlib`**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 18 tests), and `npm run build`.

---

## `davjump:` Colon Fix, All-File-Type Vaultr Scan & `AnyMD DB: 0` Breakdown (`20261214-1616`)
- **`offlineBridge.ts`:** Added `normalizeRemoteName` (`davjump` -> `davjump:`) in `listRcloneTopLevelDirs` and `listRcloneRemoteFiles` so `davjump` + `meow-vault` always queries `{ fs: 'davjump:', remote: 'meow-vault' }` and displays `davjump:meow-vault`.
- **`localFilePicker.ts` & `offlineBridge.ts`:** Updated `readFilesFromInputList`, `readDirectoryHandleRecursive`, and `listRcloneRemoteFiles` to discover **all** non-directory file types (`.epub`, `.pdf`, `.zip`, `.md`, `.yaml`, etc.), reading full text only for `.md`/`.yaml`/`.txt` and lightweight metadata (`size`, `ext`, `isAnymdDb: false`) for binaries. Added `summarizeScannedFiles`.
- **`OnboardingModal.tsx` & `LiveVaultWorkspace.tsx`:** Rendered `Total Files · AnyMD DB · Unindexed Assets (Vaultr)` counters, extension breakdown chips, scrollable live file list, **"Open in Vaultr to Generate Sidecars →"** button when `AnyMD DB === 0`, and routed all discovered files into the **Vaultr** tab.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 19 tests), and `npm run build`.

---

## DB Editor/Viewer, SQL Import/Export (`😢`) & Sidecar Storage Mode (`20261214-1621`)
- **`src/utils/sqlBridge.ts`:** Added browser-safe `importSqlToAnymdRecords` (zero SQLite runtime dependency), `exportAnymdRecordsToSql` with `-- 😢 ${MR_SAN_SQL_EXPORT_MESSAGE}`, and `loadSidecarStorageMode` / `saveSidecarStorageMode` (`folder` | `inline` | `anymdz`, defaulting to `folder`).
- **`src/components/LiveVaultWorkspace.tsx`:** Added DB Toolbar (search, extension filter, **Import from SQL**, **Export to SQL (`😢`)**), live DB Editor/Viewer (frontmatter `title`/`status`/`tags` + body `<textarea>` + **Save Changes** + `plugin_meta.<namespace>` inspector), and **Sidecar Storage Mode** selector in the **Vaultr** tab.
- **`src/settings/SettingsDrawer.tsx`:** Mirrored **Sidecar Storage Mode** and **Export to SQL (`😢`)**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (19 files), `npm test` (2 files, 20 tests), and `npm run build`.

---

## Core `schema` Identifier, Vaultr Templates/Custom Builder & 200 MB AnyZip Gate (`20261214-1635`)
- **`src/anymd-core/schemaRegistry.ts` & `LiveVaultWorkspace.tsx`:**
  - Added `CORE_SCHEMA_ID = 'anymd/core_file'`, `buildCoreRecordMetadata`, `PREBUILT_VAULTR_SCHEMAS` (`vaultr/text`, `vaultr/audio`, `vaultr/video`, `vaultr/ebook`, `vaultr/image`, `vaultr/archive`), `extractSampleFileSchemaFields`, `saveCustomSchema`, and `applySchemaToRecord`.
  - Displayed `schema` badges on DB rows and inspector, added the dismissible **Open in Vaultr →** recommendation notice under the DB view, and wired pre-built templates + **Create Custom Schema from Sample File** in the **Vaultr** tab.
- **200 MB Massive-File AnyZip Gate (`src/anymd-core/anyzipDock.ts`, `src/utils/localFilePicker.ts`):**
  - Defined `MASSIVE_FILE_THRESHOLD_BYTES = 200 * 1024 * 1024` and `DEFAULT_ANYZIP_READY = false`; `>= 200 MB` files skip full-byte reads and defer `anyzip` record creation (`anyzipCandidate: true, anyzipRecordCreated: false`) until `isAnyZipReady === true`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (20 files), `npm test` (2 files, 21 tests), and `npm run build`.

---

## Vaultr `.zip` Virtual-Folder Guard & Three-Way SQL Routing (`20261214-1637`)
- **Vaultr `.zip` Virtual-Folder Mode (`src/utils/zipVirtualFolder.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `validateZipHeader` and `inspectZipVirtualEntries` (checking PKZIP magic & central directory via `JSZip` without extracting to disk, and surfacing `zipMalformedWarning` on corrupt archives).
  - Added **Treat ZIP as Folder** button in the **Vaultr** tab stamping `zipVirtualFolder: true, zipHeaderValid: true` under `plugin_meta.vaultr`.
- **Three-Way SQL Field Routing & `assets/` Extraction (`src/utils/sqlBridge.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `classifySqlField` (`yaml` | `file` | `md_body`), `resolveThumbnailPlaceholder` (`{{vault_root}}` resolution), and `extractedAssets` in `importSqlToAnymdRecords` (storing `./assets/<file>` links in YAML instead of raw base64).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 23 tests), and `npm run build`.

---

## Top-Bar Subfolder Chooser & Subfolder Mode (`20261214-1642`)
- **`src/utils/localFilePicker.ts`:** Added `SubfolderMode` (`'separate_vaults' | 'linked_alt_types'`), `loadSubfolderMode` / `saveSubfolderMode` (default `'separate_vaults'`), `extractSubfolders`, and `applySubfolderScope`.
- **`src/components/LiveVaultWorkspace.tsx` & `SettingsDrawer.tsx`:** Added **Subfolder Chooser** (`All Subfolders` + discovered `📁 <dir>`) and **Subfolder Handling Mode** (`separate_vaults` | `linked_alt_types`) in the top DB toolbar and mirrored in `SettingsDrawer.tsx`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Top-Bar `↻ Refresh` Button, Subfolder Chooser Fix & Recursive `.epub`/`.md` Discovery (`20261214-1648`)
- **`src/utils/localFilePicker.ts`:** Updated `extractSubfolders` to extract all nested directory prefixes (`a`, `a/b`) plus `extraDirs` (even when empty), and updated `applySubfolderScope` for nested path matching.
- **`src/utils/offlineBridge.ts`:** Added `ACTIVE_REMOTE_SOURCE_KEY` (`loadActiveRemoteSource` / `saveActiveRemoteSource`), passed `opt: { recurse: true }` in `listRcloneRemoteFiles` so `.epub`, `.md`, `.yaml`, and nested subfolder files are all discovered, and saved `IsDir: true` directories.
- **`src/components/LiveVaultWorkspace.tsx`:** Added **↻ Refresh** (`aria-label="Refresh vault files"`) in the top DB toolbar preserving active `selectedSubfolder`, `subfolderMode`, and schemas.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Clean Empty-State Default & Zero Hardcoded Paths (`20261214-1546`)
- Set `isLiveVaultMode` in `VaultWorkspaceLayout.tsx` to `true` unconditionally so `LiveVaultWorkspace.tsx` (clean empty state with zero `StoryCraft Lore`, `1420 LCMD`, or `Somatic & Spatial Routines` fixtures) is always the default.
- Removed hardcoded `M:\meow-vault` / `M:\No-kun\notes\*.md` paths from `offlineBridge.ts` (`<your-vault-folder>`) and `OnboardingModal.tsx` (`<chosen-folder>\*.md`).
- Persisted `chosenFolderLabel` in `LiveVaultWorkspace.tsx` via `stickyPrefs.ts` (`anymd_chosen_folder_label_v1`).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 14 tests), and `npm run build`.

---

## Interactive Button Audit ("No Lonely Buttons") (`20261214-1548`)
- Audited all `<button>` handlers across `OnboardingModal.tsx`, `SettingsDrawer.tsx`, `VaultIndexingStatusBadge.tsx`, `LiveVaultWorkspace.tsx`, and `VaultWorkspaceLayout.tsx`:
  - Wired `anymd:open-vault-config` and `onOpenVaultConfig` in `VaultWorkspaceLayout.tsx`.
  - Wired `onCancel` and `onRetry` on `<VaultIndexingStatusBadge />` in both `OnboardingModal.tsx` and `SettingsDrawer.tsx`.
- Added button-audit test in `tests/milestone8.unit.test.ts` verifying zero no-op `onClick={() => {}}` handlers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 15 tests), and `npm run build`.

---

## Backdrop-Click Lock & "Run Onboarding Again" Buttons (`20261214-1551`)
- **Backdrop-Click Lock (`OnboardingModal.tsx`):** Removed `onClick={onClose}` from the outer modal backdrop overlay and added an explicit **Skip for Now** button in the footer.
- **"Run Onboarding Again" & "Resume Onboarding" (`LiveVaultWorkspace.tsx`, `SettingsDrawer.tsx`):**
  - Added **Run Onboarding Again** in the `LiveVaultWorkspace` top bar, empty-vault state (alongside **Open Folder Chooser**, **Pick Files**, and **Open Vault Config**), and `SettingsDrawer`.
  - Added a **Resume Onboarding** pill in the `LiveVaultWorkspace` header when `files.length === 0`.
- Added unit test in `tests/milestone8.unit.test.ts` verifying the backdrop lock and **Run Onboarding Again** triggers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 16 tests), and `npm run build`.

---

## `isSettingsOpen` TDZ Crash Fix (`20261214-1556`)
- Removed the misplaced early `if (isLiveVaultMode)` return block (lines 185–272) in `src/components/VaultWorkspaceLayout.tsx` so all `useState` declarations (including `const [isSettingsOpen, setIsSettingsOpen] = useState(false)`) execute before the `if (isLiveVaultMode)` return.
- Added a `renderToStaticMarkup(<VaultWorkspaceLayout />)` smoke test in `tests/milestone8.unit.test.ts` confirming zero TDZ `ReferenceError`s.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 17 tests), and `npm run build`.

---

## Remote Root Normalization, Top-Level Folders, Kittlibr Tab & Resume Onboarding Fix (`20261214-1607`)
- **`offlineBridge.ts`:** Added `normalizeRemoteSubpath` (stripping leading/trailing `/`), `listRcloneTopLevelDirs`, and `RECENT_REMOTE_FOLDERS_KEY` (`loadRecentRemoteFolders` / `saveRecentRemoteFolder`).
- **`OnboardingModal.tsx`:** Auto-lists top-level remote folders (`📁 <dir>`) on remote selection, adds **Load Root (`/`)** + **Recent Folders** buttons, surfaces `"0 Markdown/YAML files found in <remote><subpath>"` inline, and separates `skipped: true` (**Skip for Now**) from `completed: true` (**Apply & Open Workspace** / **Direct to Settings**).
- **`LiveVaultWorkspace.tsx`:** Gates **Resume Onboarding** on `skipped && !completed` and mounts the **Kittlibr** module tab with **Browse `davjump:kittlib`**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 18 tests), and `npm run build`.

---

## `davjump:` Colon Fix, All-File-Type Vaultr Scan & `AnyMD DB: 0` Breakdown (`20261214-1616`)
- **`offlineBridge.ts`:** Added `normalizeRemoteName` (`davjump` -> `davjump:`) in `listRcloneTopLevelDirs` and `listRcloneRemoteFiles` so `davjump` + `meow-vault` always queries `{ fs: 'davjump:', remote: 'meow-vault' }` and displays `davjump:meow-vault`.
- **`localFilePicker.ts` & `offlineBridge.ts`:** Updated `readFilesFromInputList`, `readDirectoryHandleRecursive`, and `listRcloneRemoteFiles` to discover **all** non-directory file types (`.epub`, `.pdf`, `.zip`, `.md`, `.yaml`, etc.), reading full text only for `.md`/`.yaml`/`.txt` and lightweight metadata (`size`, `ext`, `isAnymdDb: false`) for binaries. Added `summarizeScannedFiles`.
- **`OnboardingModal.tsx` & `LiveVaultWorkspace.tsx`:** Rendered `Total Files · AnyMD DB · Unindexed Assets (Vaultr)` counters, extension breakdown chips, scrollable live file list, **"Open in Vaultr to Generate Sidecars →"** button when `AnyMD DB === 0`, and routed all discovered files into the **Vaultr** tab.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 19 tests), and `npm run build`.

---

## DB Editor/Viewer, SQL Import/Export (`😢`) & Sidecar Storage Mode (`20261214-1621`)
- **`src/utils/sqlBridge.ts`:** Added browser-safe `importSqlToAnymdRecords` (zero SQLite runtime dependency), `exportAnymdRecordsToSql` with `-- 😢 ${MR_SAN_SQL_EXPORT_MESSAGE}`, and `loadSidecarStorageMode` / `saveSidecarStorageMode` (`folder` | `inline` | `anymdz`, defaulting to `folder`).
- **`src/components/LiveVaultWorkspace.tsx`:** Added DB Toolbar (search, extension filter, **Import from SQL**, **Export to SQL (`😢`)**), live DB Editor/Viewer (frontmatter `title`/`status`/`tags` + body `<textarea>` + **Save Changes** + `plugin_meta.<namespace>` inspector), and **Sidecar Storage Mode** selector in the **Vaultr** tab.
- **`src/settings/SettingsDrawer.tsx`:** Mirrored **Sidecar Storage Mode** and **Export to SQL (`😢`)**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (19 files), `npm test` (2 files, 20 tests), and `npm run build`.

---

## Core `schema` Identifier, Vaultr Templates/Custom Builder & 200 MB AnyZip Gate (`20261214-1635`)
- **`src/anymd-core/schemaRegistry.ts` & `LiveVaultWorkspace.tsx`:**
  - Added `CORE_SCHEMA_ID = 'anymd/core_file'`, `buildCoreRecordMetadata`, `PREBUILT_VAULTR_SCHEMAS` (`vaultr/text`, `vaultr/audio`, `vaultr/video`, `vaultr/ebook`, `vaultr/image`, `vaultr/archive`), `extractSampleFileSchemaFields`, `saveCustomSchema`, and `applySchemaToRecord`.
  - Displayed `schema` badges on DB rows and inspector, added the dismissible **Open in Vaultr →** recommendation notice under the DB view, and wired pre-built templates + **Create Custom Schema from Sample File** in the **Vaultr** tab.
- **200 MB Massive-File AnyZip Gate (`src/anymd-core/anyzipDock.ts`, `src/utils/localFilePicker.ts`):**
  - Defined `MASSIVE_FILE_THRESHOLD_BYTES = 200 * 1024 * 1024` and `DEFAULT_ANYZIP_READY = false`; `>= 200 MB` files skip full-byte reads and defer `anyzip` record creation (`anyzipCandidate: true, anyzipRecordCreated: false`) until `isAnyZipReady === true`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (20 files), `npm test` (2 files, 21 tests), and `npm run build`.

---

## Vaultr `.zip` Virtual-Folder Guard & Three-Way SQL Routing (`20261214-1637`)
- **Vaultr `.zip` Virtual-Folder Mode (`src/utils/zipVirtualFolder.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `validateZipHeader` and `inspectZipVirtualEntries` (checking PKZIP magic & central directory via `JSZip` without extracting to disk, and surfacing `zipMalformedWarning` on corrupt archives).
  - Added **Treat ZIP as Folder** button in the **Vaultr** tab stamping `zipVirtualFolder: true, zipHeaderValid: true` under `plugin_meta.vaultr`.
- **Three-Way SQL Field Routing & `assets/` Extraction (`src/utils/sqlBridge.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `classifySqlField` (`yaml` | `file` | `md_body`), `resolveThumbnailPlaceholder` (`{{vault_root}}` resolution), and `extractedAssets` in `importSqlToAnymdRecords` (storing `./assets/<file>` links in YAML instead of raw base64).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 23 tests), and `npm run build`.

---

## Top-Bar Subfolder Chooser & Subfolder Mode (`20261214-1642`)
- **`src/utils/localFilePicker.ts`:** Added `SubfolderMode` (`'separate_vaults' | 'linked_alt_types'`), `loadSubfolderMode` / `saveSubfolderMode` (default `'separate_vaults'`), `extractSubfolders`, and `applySubfolderScope`.
- **`src/components/LiveVaultWorkspace.tsx` & `SettingsDrawer.tsx`:** Added **Subfolder Chooser** (`All Subfolders` + discovered `📁 <dir>`) and **Subfolder Handling Mode** (`separate_vaults` | `linked_alt_types`) in the top DB toolbar and mirrored in `SettingsDrawer.tsx`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Top-Bar `↻ Refresh` Button, Subfolder Chooser Fix & Recursive `.epub`/`.md` Discovery (`20261214-1648`)
- **`src/utils/localFilePicker.ts`:** Updated `extractSubfolders` to extract all nested directory prefixes (`a`, `a/b`) plus `extraDirs` (even when empty), and updated `applySubfolderScope` for nested path matching.
- **`src/utils/offlineBridge.ts`:** Added `ACTIVE_REMOTE_SOURCE_KEY` (`loadActiveRemoteSource` / `saveActiveRemoteSource`), passed `opt: { recurse: true }` in `listRcloneRemoteFiles` so `.epub`, `.md`, `.yaml`, and nested subfolder files are all discovered, and saved `IsDir: true` directories.
- **`src/components/LiveVaultWorkspace.tsx`:** Added **↻ Refresh** (`aria-label="Refresh vault files"`) in the top DB toolbar preserving active `selectedSubfolder`, `subfolderMode`, and schemas.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Browser Sandbox vs. Native Executable Guidance (`20261214-1534`)
- Updated the **Quick Start** panel in `src/components/OnboardingModal.tsx` and `src/settings/SettingsDrawer.tsx` to clearly distinguish:
  - **Web / Browser Mode (GitHub Pages or LAN Vite):** `rclone` LAN/WebDAV listener is only needed in a browser to reach live remotes across devices; otherwise use **Open Folder Chooser** for mounted drives (`Z:\`, `T:\`, `M:\`) or Android **RoundSync (`rs`)** SAF entries.
  - **Native Desktop Executable (`.exe`):** Not restricted by the browser sandbox; invokes `rclone` and local/mounted vault paths directly without manual LAN broadcasting.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (17 files), `npm test` (2 files, 13 tests), and `npm run build`.

---

## Live Vault Hydration & Mounted Vaultr/AnyZip Modules (`20261214-1545`)
- **Purged Mock Seed Data in Live Vault Mode (`src/components/LiveVaultWorkspace.tsx`, `VaultWorkspaceLayout.tsx`):**
  - Created `LiveVaultWorkspace.tsx` rendering only real live parsed files (or a clean empty state with **Open Folder Chooser**, **Pick Files**, and **Connect `rclone`**) — zero `StoryCraft Lore`, `1420 LCMD`, or `Somatic & Spatial Routines` mock data.
  - Wired `VaultWorkspaceLayout.tsx` to enter `isLiveVaultMode` on onboarding completion or `anymd:files-loaded`.
- **Live `rclone` Remote File Loading (`src/utils/offlineBridge.ts`, `OnboardingModal.tsx`):**
  - Added `listRcloneRemoteFiles` (`POST /rclone-rc/operations/list` + `GET /rclone-rc/[<remote>]/<path>`) and wired remote subfolder + **Load Remote Files** into `OnboardingModal.tsx`.
- **Mounted `Vaultr` & `AnyZip` Panels (`LiveVaultWorkspace.tsx`):**
  - Rendered **Vaultr** (`.agv-sidecar.yaml` preview under `plugin_meta.vaultr`) and **AnyZip** (YAML structural wireframe & delta inspector under `plugin_meta.anyzip`) tabs whenever enabled in `stickyPrefs.ts`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 14 tests), and `npm run build`.

---

## Interactive Button Audit ("No Lonely Buttons") (`20261214-1548`)
- Audited all `<button>` handlers across `OnboardingModal.tsx`, `SettingsDrawer.tsx`, `VaultIndexingStatusBadge.tsx`, `LiveVaultWorkspace.tsx`, and `VaultWorkspaceLayout.tsx`:
  - Wired `anymd:open-vault-config` and `onOpenVaultConfig` in `VaultWorkspaceLayout.tsx`.
  - Wired `onCancel` and `onRetry` on `<VaultIndexingStatusBadge />` in both `OnboardingModal.tsx` and `SettingsDrawer.tsx`.
- Added button-audit test in `tests/milestone8.unit.test.ts` verifying zero no-op `onClick={() => {}}` handlers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 15 tests), and `npm run build`.

---

## Backdrop-Click Lock & "Run Onboarding Again" Buttons (`20261214-1551`)
- **Backdrop-Click Lock (`OnboardingModal.tsx`):** Removed `onClick={onClose}` from the outer modal backdrop overlay and added an explicit **Skip for Now** button in the footer.
- **"Run Onboarding Again" & "Resume Onboarding" (`LiveVaultWorkspace.tsx`, `SettingsDrawer.tsx`):**
  - Added **Run Onboarding Again** in the `LiveVaultWorkspace` top bar, empty-vault state (alongside **Open Folder Chooser**, **Pick Files**, and **Open Vault Config**), and `SettingsDrawer`.
  - Added a **Resume Onboarding** pill in the `LiveVaultWorkspace` header when `files.length === 0`.
- Added unit test in `tests/milestone8.unit.test.ts` verifying the backdrop lock and **Run Onboarding Again** triggers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 16 tests), and `npm run build`.

---

## `isSettingsOpen` TDZ Crash Fix (`20261214-1556`)
- Removed the misplaced early `if (isLiveVaultMode)` return block (lines 185–272) in `src/components/VaultWorkspaceLayout.tsx` so all `useState` declarations (including `const [isSettingsOpen, setIsSettingsOpen] = useState(false)`) execute before the `if (isLiveVaultMode)` return.
- Added a `renderToStaticMarkup(<VaultWorkspaceLayout />)` smoke test in `tests/milestone8.unit.test.ts` confirming zero TDZ `ReferenceError`s.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 17 tests), and `npm run build`.

---

## Remote Root Normalization, Top-Level Folders, Kittlibr Tab & Resume Onboarding Fix (`20261214-1607`)
- **`offlineBridge.ts`:** Added `normalizeRemoteSubpath` (stripping leading/trailing `/`), `listRcloneTopLevelDirs`, and `RECENT_REMOTE_FOLDERS_KEY` (`loadRecentRemoteFolders` / `saveRecentRemoteFolder`).
- **`OnboardingModal.tsx`:** Auto-lists top-level remote folders (`📁 <dir>`) on remote selection, adds **Load Root (`/`)** + **Recent Folders** buttons, surfaces `"0 Markdown/YAML files found in <remote><subpath>"` inline, and separates `skipped: true` (**Skip for Now**) from `completed: true` (**Apply & Open Workspace** / **Direct to Settings**).
- **`LiveVaultWorkspace.tsx`:** Gates **Resume Onboarding** on `skipped && !completed` and mounts the **Kittlibr** module tab with **Browse `davjump:kittlib`**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 18 tests), and `npm run build`.

---

## `davjump:` Colon Fix, All-File-Type Vaultr Scan & `AnyMD DB: 0` Breakdown (`20261214-1616`)
- **`offlineBridge.ts`:** Added `normalizeRemoteName` (`davjump` -> `davjump:`) in `listRcloneTopLevelDirs` and `listRcloneRemoteFiles` so `davjump` + `meow-vault` always queries `{ fs: 'davjump:', remote: 'meow-vault' }` and displays `davjump:meow-vault`.
- **`localFilePicker.ts` & `offlineBridge.ts`:** Updated `readFilesFromInputList`, `readDirectoryHandleRecursive`, and `listRcloneRemoteFiles` to discover **all** non-directory file types (`.epub`, `.pdf`, `.zip`, `.md`, `.yaml`, etc.), reading full text only for `.md`/`.yaml`/`.txt` and lightweight metadata (`size`, `ext`, `isAnymdDb: false`) for binaries. Added `summarizeScannedFiles`.
- **`OnboardingModal.tsx` & `LiveVaultWorkspace.tsx`:** Rendered `Total Files · AnyMD DB · Unindexed Assets (Vaultr)` counters, extension breakdown chips, scrollable live file list, **"Open in Vaultr to Generate Sidecars →"** button when `AnyMD DB === 0`, and routed all discovered files into the **Vaultr** tab.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 19 tests), and `npm run build`.

---

## DB Editor/Viewer, SQL Import/Export (`😢`) & Sidecar Storage Mode (`20261214-1621`)
- **`src/utils/sqlBridge.ts`:** Added browser-safe `importSqlToAnymdRecords` (zero SQLite runtime dependency), `exportAnymdRecordsToSql` with `-- 😢 ${MR_SAN_SQL_EXPORT_MESSAGE}`, and `loadSidecarStorageMode` / `saveSidecarStorageMode` (`folder` | `inline` | `anymdz`, defaulting to `folder`).
- **`src/components/LiveVaultWorkspace.tsx`:** Added DB Toolbar (search, extension filter, **Import from SQL**, **Export to SQL (`😢`)**), live DB Editor/Viewer (frontmatter `title`/`status`/`tags` + body `<textarea>` + **Save Changes** + `plugin_meta.<namespace>` inspector), and **Sidecar Storage Mode** selector in the **Vaultr** tab.
- **`src/settings/SettingsDrawer.tsx`:** Mirrored **Sidecar Storage Mode** and **Export to SQL (`😢`)**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (19 files), `npm test` (2 files, 20 tests), and `npm run build`.

---

## Core `schema` Identifier, Vaultr Templates/Custom Builder & 200 MB AnyZip Gate (`20261214-1635`)
- **`src/anymd-core/schemaRegistry.ts` & `LiveVaultWorkspace.tsx`:**
  - Added `CORE_SCHEMA_ID = 'anymd/core_file'`, `buildCoreRecordMetadata`, `PREBUILT_VAULTR_SCHEMAS` (`vaultr/text`, `vaultr/audio`, `vaultr/video`, `vaultr/ebook`, `vaultr/image`, `vaultr/archive`), `extractSampleFileSchemaFields`, `saveCustomSchema`, and `applySchemaToRecord`.
  - Displayed `schema` badges on DB rows and inspector, added the dismissible **Open in Vaultr →** recommendation notice under the DB view, and wired pre-built templates + **Create Custom Schema from Sample File** in the **Vaultr** tab.
- **200 MB Massive-File AnyZip Gate (`src/anymd-core/anyzipDock.ts`, `src/utils/localFilePicker.ts`):**
  - Defined `MASSIVE_FILE_THRESHOLD_BYTES = 200 * 1024 * 1024` and `DEFAULT_ANYZIP_READY = false`; `>= 200 MB` files skip full-byte reads and defer `anyzip` record creation (`anyzipCandidate: true, anyzipRecordCreated: false`) until `isAnyZipReady === true`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (20 files), `npm test` (2 files, 21 tests), and `npm run build`.

---

## Vaultr `.zip` Virtual-Folder Guard & Three-Way SQL Routing (`20261214-1637`)
- **Vaultr `.zip` Virtual-Folder Mode (`src/utils/zipVirtualFolder.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `validateZipHeader` and `inspectZipVirtualEntries` (checking PKZIP magic & central directory via `JSZip` without extracting to disk, and surfacing `zipMalformedWarning` on corrupt archives).
  - Added **Treat ZIP as Folder** button in the **Vaultr** tab stamping `zipVirtualFolder: true, zipHeaderValid: true` under `plugin_meta.vaultr`.
- **Three-Way SQL Field Routing & `assets/` Extraction (`src/utils/sqlBridge.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `classifySqlField` (`yaml` | `file` | `md_body`), `resolveThumbnailPlaceholder` (`{{vault_root}}` resolution), and `extractedAssets` in `importSqlToAnymdRecords` (storing `./assets/<file>` links in YAML instead of raw base64).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 23 tests), and `npm run build`.

---

## Top-Bar Subfolder Chooser & Subfolder Mode (`20261214-1642`)
- **`src/utils/localFilePicker.ts`:** Added `SubfolderMode` (`'separate_vaults' | 'linked_alt_types'`), `loadSubfolderMode` / `saveSubfolderMode` (default `'separate_vaults'`), `extractSubfolders`, and `applySubfolderScope`.
- **`src/components/LiveVaultWorkspace.tsx` & `SettingsDrawer.tsx`:** Added **Subfolder Chooser** (`All Subfolders` + discovered `📁 <dir>`) and **Subfolder Handling Mode** (`separate_vaults` | `linked_alt_types`) in the top DB toolbar and mirrored in `SettingsDrawer.tsx`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Top-Bar `↻ Refresh` Button, Subfolder Chooser Fix & Recursive `.epub`/`.md` Discovery (`20261214-1648`)
- **`src/utils/localFilePicker.ts`:** Updated `extractSubfolders` to extract all nested directory prefixes (`a`, `a/b`) plus `extraDirs` (even when empty), and updated `applySubfolderScope` for nested path matching.
- **`src/utils/offlineBridge.ts`:** Added `ACTIVE_REMOTE_SOURCE_KEY` (`loadActiveRemoteSource` / `saveActiveRemoteSource`), passed `opt: { recurse: true }` in `listRcloneRemoteFiles` so `.epub`, `.md`, `.yaml`, and nested subfolder files are all discovered, and saved `IsDir: true` directories.
- **`src/components/LiveVaultWorkspace.tsx`:** Added **↻ Refresh** (`aria-label="Refresh vault files"`) in the top DB toolbar preserving active `selectedSubfolder`, `subfolderMode`, and schemas.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Clean Empty-State Default & Zero Hardcoded Paths (`20261214-1546`)
- Set `isLiveVaultMode` in `VaultWorkspaceLayout.tsx` to `true` unconditionally so `LiveVaultWorkspace.tsx` (clean empty state with zero `StoryCraft Lore`, `1420 LCMD`, or `Somatic & Spatial Routines` fixtures) is always the default.
- Removed hardcoded `M:\meow-vault` / `M:\No-kun\notes\*.md` paths from `offlineBridge.ts` (`<your-vault-folder>`) and `OnboardingModal.tsx` (`<chosen-folder>\*.md`).
- Persisted `chosenFolderLabel` in `LiveVaultWorkspace.tsx` via `stickyPrefs.ts` (`anymd_chosen_folder_label_v1`).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 14 tests), and `npm run build`.

---

## Interactive Button Audit ("No Lonely Buttons") (`20261214-1548`)
- Audited all `<button>` handlers across `OnboardingModal.tsx`, `SettingsDrawer.tsx`, `VaultIndexingStatusBadge.tsx`, `LiveVaultWorkspace.tsx`, and `VaultWorkspaceLayout.tsx`:
  - Wired `anymd:open-vault-config` and `onOpenVaultConfig` in `VaultWorkspaceLayout.tsx`.
  - Wired `onCancel` and `onRetry` on `<VaultIndexingStatusBadge />` in both `OnboardingModal.tsx` and `SettingsDrawer.tsx`.
- Added button-audit test in `tests/milestone8.unit.test.ts` verifying zero no-op `onClick={() => {}}` handlers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 15 tests), and `npm run build`.

---

## Backdrop-Click Lock & "Run Onboarding Again" Buttons (`20261214-1551`)
- **Backdrop-Click Lock (`OnboardingModal.tsx`):** Removed `onClick={onClose}` from the outer modal backdrop overlay and added an explicit **Skip for Now** button in the footer.
- **"Run Onboarding Again" & "Resume Onboarding" (`LiveVaultWorkspace.tsx`, `SettingsDrawer.tsx`):**
  - Added **Run Onboarding Again** in the `LiveVaultWorkspace` top bar, empty-vault state (alongside **Open Folder Chooser**, **Pick Files**, and **Open Vault Config**), and `SettingsDrawer`.
  - Added a **Resume Onboarding** pill in the `LiveVaultWorkspace` header when `files.length === 0`.
- Added unit test in `tests/milestone8.unit.test.ts` verifying the backdrop lock and **Run Onboarding Again** triggers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 16 tests), and `npm run build`.

---

## `isSettingsOpen` TDZ Crash Fix (`20261214-1556`)
- Removed the misplaced early `if (isLiveVaultMode)` return block (lines 185–272) in `src/components/VaultWorkspaceLayout.tsx` so all `useState` declarations (including `const [isSettingsOpen, setIsSettingsOpen] = useState(false)`) execute before the `if (isLiveVaultMode)` return.
- Added a `renderToStaticMarkup(<VaultWorkspaceLayout />)` smoke test in `tests/milestone8.unit.test.ts` confirming zero TDZ `ReferenceError`s.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 17 tests), and `npm run build`.

---

## Remote Root Normalization, Top-Level Folders, Kittlibr Tab & Resume Onboarding Fix (`20261214-1607`)
- **`offlineBridge.ts`:** Added `normalizeRemoteSubpath` (stripping leading/trailing `/`), `listRcloneTopLevelDirs`, and `RECENT_REMOTE_FOLDERS_KEY` (`loadRecentRemoteFolders` / `saveRecentRemoteFolder`).
- **`OnboardingModal.tsx`:** Auto-lists top-level remote folders (`📁 <dir>`) on remote selection, adds **Load Root (`/`)** + **Recent Folders** buttons, surfaces `"0 Markdown/YAML files found in <remote><subpath>"` inline, and separates `skipped: true` (**Skip for Now**) from `completed: true` (**Apply & Open Workspace** / **Direct to Settings**).
- **`LiveVaultWorkspace.tsx`:** Gates **Resume Onboarding** on `skipped && !completed` and mounts the **Kittlibr** module tab with **Browse `davjump:kittlib`**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 18 tests), and `npm run build`.

---

## `davjump:` Colon Fix, All-File-Type Vaultr Scan & `AnyMD DB: 0` Breakdown (`20261214-1616`)
- **`offlineBridge.ts`:** Added `normalizeRemoteName` (`davjump` -> `davjump:`) in `listRcloneTopLevelDirs` and `listRcloneRemoteFiles` so `davjump` + `meow-vault` always queries `{ fs: 'davjump:', remote: 'meow-vault' }` and displays `davjump:meow-vault`.
- **`localFilePicker.ts` & `offlineBridge.ts`:** Updated `readFilesFromInputList`, `readDirectoryHandleRecursive`, and `listRcloneRemoteFiles` to discover **all** non-directory file types (`.epub`, `.pdf`, `.zip`, `.md`, `.yaml`, etc.), reading full text only for `.md`/`.yaml`/`.txt` and lightweight metadata (`size`, `ext`, `isAnymdDb: false`) for binaries. Added `summarizeScannedFiles`.
- **`OnboardingModal.tsx` & `LiveVaultWorkspace.tsx`:** Rendered `Total Files · AnyMD DB · Unindexed Assets (Vaultr)` counters, extension breakdown chips, scrollable live file list, **"Open in Vaultr to Generate Sidecars →"** button when `AnyMD DB === 0`, and routed all discovered files into the **Vaultr** tab.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 19 tests), and `npm run build`.

---

## DB Editor/Viewer, SQL Import/Export (`😢`) & Sidecar Storage Mode (`20261214-1621`)
- **`src/utils/sqlBridge.ts`:** Added browser-safe `importSqlToAnymdRecords` (zero SQLite runtime dependency), `exportAnymdRecordsToSql` with `-- 😢 ${MR_SAN_SQL_EXPORT_MESSAGE}`, and `loadSidecarStorageMode` / `saveSidecarStorageMode` (`folder` | `inline` | `anymdz`, defaulting to `folder`).
- **`src/components/LiveVaultWorkspace.tsx`:** Added DB Toolbar (search, extension filter, **Import from SQL**, **Export to SQL (`😢`)**), live DB Editor/Viewer (frontmatter `title`/`status`/`tags` + body `<textarea>` + **Save Changes** + `plugin_meta.<namespace>` inspector), and **Sidecar Storage Mode** selector in the **Vaultr** tab.
- **`src/settings/SettingsDrawer.tsx`:** Mirrored **Sidecar Storage Mode** and **Export to SQL (`😢`)**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (19 files), `npm test` (2 files, 20 tests), and `npm run build`.

---

## Core `schema` Identifier, Vaultr Templates/Custom Builder & 200 MB AnyZip Gate (`20261214-1635`)
- **`src/anymd-core/schemaRegistry.ts` & `LiveVaultWorkspace.tsx`:**
  - Added `CORE_SCHEMA_ID = 'anymd/core_file'`, `buildCoreRecordMetadata`, `PREBUILT_VAULTR_SCHEMAS` (`vaultr/text`, `vaultr/audio`, `vaultr/video`, `vaultr/ebook`, `vaultr/image`, `vaultr/archive`), `extractSampleFileSchemaFields`, `saveCustomSchema`, and `applySchemaToRecord`.
  - Displayed `schema` badges on DB rows and inspector, added the dismissible **Open in Vaultr →** recommendation notice under the DB view, and wired pre-built templates + **Create Custom Schema from Sample File** in the **Vaultr** tab.
- **200 MB Massive-File AnyZip Gate (`src/anymd-core/anyzipDock.ts`, `src/utils/localFilePicker.ts`):**
  - Defined `MASSIVE_FILE_THRESHOLD_BYTES = 200 * 1024 * 1024` and `DEFAULT_ANYZIP_READY = false`; `>= 200 MB` files skip full-byte reads and defer `anyzip` record creation (`anyzipCandidate: true, anyzipRecordCreated: false`) until `isAnyZipReady === true`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (20 files), `npm test` (2 files, 21 tests), and `npm run build`.

---

## Vaultr `.zip` Virtual-Folder Guard & Three-Way SQL Routing (`20261214-1637`)
- **Vaultr `.zip` Virtual-Folder Mode (`src/utils/zipVirtualFolder.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `validateZipHeader` and `inspectZipVirtualEntries` (checking PKZIP magic & central directory via `JSZip` without extracting to disk, and surfacing `zipMalformedWarning` on corrupt archives).
  - Added **Treat ZIP as Folder** button in the **Vaultr** tab stamping `zipVirtualFolder: true, zipHeaderValid: true` under `plugin_meta.vaultr`.
- **Three-Way SQL Field Routing & `assets/` Extraction (`src/utils/sqlBridge.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `classifySqlField` (`yaml` | `file` | `md_body`), `resolveThumbnailPlaceholder` (`{{vault_root}}` resolution), and `extractedAssets` in `importSqlToAnymdRecords` (storing `./assets/<file>` links in YAML instead of raw base64).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 23 tests), and `npm run build`.

---

## Top-Bar Subfolder Chooser & Subfolder Mode (`20261214-1642`)
- **`src/utils/localFilePicker.ts`:** Added `SubfolderMode` (`'separate_vaults' | 'linked_alt_types'`), `loadSubfolderMode` / `saveSubfolderMode` (default `'separate_vaults'`), `extractSubfolders`, and `applySubfolderScope`.
- **`src/components/LiveVaultWorkspace.tsx` & `SettingsDrawer.tsx`:** Added **Subfolder Chooser** (`All Subfolders` + discovered `📁 <dir>`) and **Subfolder Handling Mode** (`separate_vaults` | `linked_alt_types`) in the top DB toolbar and mirrored in `SettingsDrawer.tsx`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Top-Bar `↻ Refresh` Button, Subfolder Chooser Fix & Recursive `.epub`/`.md` Discovery (`20261214-1648`)
- **`src/utils/localFilePicker.ts`:** Updated `extractSubfolders` to extract all nested directory prefixes (`a`, `a/b`) plus `extraDirs` (even when empty), and updated `applySubfolderScope` for nested path matching.
- **`src/utils/offlineBridge.ts`:** Added `ACTIVE_REMOTE_SOURCE_KEY` (`loadActiveRemoteSource` / `saveActiveRemoteSource`), passed `opt: { recurse: true }` in `listRcloneRemoteFiles` so `.epub`, `.md`, `.yaml`, and nested subfolder files are all discovered, and saved `IsDir: true` directories.
- **`src/components/LiveVaultWorkspace.tsx`:** Added **↻ Refresh** (`aria-label="Refresh vault files"`) in the top DB toolbar preserving active `selectedSubfolder`, `subfolderMode`, and schemas.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Vite Auto-Spawn `rclone` Bridge & Browser-Mode vs. Native Framing (`20261214-1536`)
- **`vite.config.ts`:**
  - Added `auto-spawn-rclone-rc` plugin in `configureServer` that probes `127.0.0.1:5572` and, if not listening, spawns `rclone rcd --rc-addr 127.0.0.1:5572 --rc-addr 0.0.0.0:5572 --rc-no-auth --rc-allow-origin=* --rc-serve` (`stdio: 'ignore'`, ignoring `ENOENT` if `rclone` is absent) and cleans up on Vite exit.
  - Added `/rclone-rc` dev proxy -> `http://127.0.0.1:5572`.
- **`src/utils/offlineBridge.ts`:** Added `/rclone-rc/rc/noop` and `/rclone-rc/config/listremotes` support.
- **`OnboardingModal.tsx` & `SettingsDrawer.tsx`:** Labeled the collapsible block **Manual Command (Only Needed for Static Web / Cross-Device LAN Browser Access)** with explicit **Web / Browser Mode Bridge** vs. **Full Built Packages (Windows `.exe` & Android `.apk` — Coming Next Milestone)** framing.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (17 files), `npm test` (2 files, 13 tests), and `npm run build`.

---

## Live Vault Hydration & Mounted Vaultr/AnyZip Modules (`20261214-1545`)
- **Purged Mock Seed Data in Live Vault Mode (`src/components/LiveVaultWorkspace.tsx`, `VaultWorkspaceLayout.tsx`):**
  - Created `LiveVaultWorkspace.tsx` rendering only real live parsed files (or a clean empty state with **Open Folder Chooser**, **Pick Files**, and **Connect `rclone`**) — zero `StoryCraft Lore`, `1420 LCMD`, or `Somatic & Spatial Routines` mock data.
  - Wired `VaultWorkspaceLayout.tsx` to enter `isLiveVaultMode` on onboarding completion or `anymd:files-loaded`.
- **Live `rclone` Remote File Loading (`src/utils/offlineBridge.ts`, `OnboardingModal.tsx`):**
  - Added `listRcloneRemoteFiles` (`POST /rclone-rc/operations/list` + `GET /rclone-rc/[<remote>]/<path>`) and wired remote subfolder + **Load Remote Files** into `OnboardingModal.tsx`.
- **Mounted `Vaultr` & `AnyZip` Panels (`LiveVaultWorkspace.tsx`):**
  - Rendered **Vaultr** (`.agv-sidecar.yaml` preview under `plugin_meta.vaultr`) and **AnyZip** (YAML structural wireframe & delta inspector under `plugin_meta.anyzip`) tabs whenever enabled in `stickyPrefs.ts`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 14 tests), and `npm run build`.

---

## Interactive Button Audit ("No Lonely Buttons") (`20261214-1548`)
- Audited all `<button>` handlers across `OnboardingModal.tsx`, `SettingsDrawer.tsx`, `VaultIndexingStatusBadge.tsx`, `LiveVaultWorkspace.tsx`, and `VaultWorkspaceLayout.tsx`:
  - Wired `anymd:open-vault-config` and `onOpenVaultConfig` in `VaultWorkspaceLayout.tsx`.
  - Wired `onCancel` and `onRetry` on `<VaultIndexingStatusBadge />` in both `OnboardingModal.tsx` and `SettingsDrawer.tsx`.
- Added button-audit test in `tests/milestone8.unit.test.ts` verifying zero no-op `onClick={() => {}}` handlers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 15 tests), and `npm run build`.

---

## Backdrop-Click Lock & "Run Onboarding Again" Buttons (`20261214-1551`)
- **Backdrop-Click Lock (`OnboardingModal.tsx`):** Removed `onClick={onClose}` from the outer modal backdrop overlay and added an explicit **Skip for Now** button in the footer.
- **"Run Onboarding Again" & "Resume Onboarding" (`LiveVaultWorkspace.tsx`, `SettingsDrawer.tsx`):**
  - Added **Run Onboarding Again** in the `LiveVaultWorkspace` top bar, empty-vault state (alongside **Open Folder Chooser**, **Pick Files**, and **Open Vault Config**), and `SettingsDrawer`.
  - Added a **Resume Onboarding** pill in the `LiveVaultWorkspace` header when `files.length === 0`.
- Added unit test in `tests/milestone8.unit.test.ts` verifying the backdrop lock and **Run Onboarding Again** triggers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 16 tests), and `npm run build`.

---

## `isSettingsOpen` TDZ Crash Fix (`20261214-1556`)
- Removed the misplaced early `if (isLiveVaultMode)` return block (lines 185–272) in `src/components/VaultWorkspaceLayout.tsx` so all `useState` declarations (including `const [isSettingsOpen, setIsSettingsOpen] = useState(false)`) execute before the `if (isLiveVaultMode)` return.
- Added a `renderToStaticMarkup(<VaultWorkspaceLayout />)` smoke test in `tests/milestone8.unit.test.ts` confirming zero TDZ `ReferenceError`s.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 17 tests), and `npm run build`.

---

## Remote Root Normalization, Top-Level Folders, Kittlibr Tab & Resume Onboarding Fix (`20261214-1607`)
- **`offlineBridge.ts`:** Added `normalizeRemoteSubpath` (stripping leading/trailing `/`), `listRcloneTopLevelDirs`, and `RECENT_REMOTE_FOLDERS_KEY` (`loadRecentRemoteFolders` / `saveRecentRemoteFolder`).
- **`OnboardingModal.tsx`:** Auto-lists top-level remote folders (`📁 <dir>`) on remote selection, adds **Load Root (`/`)** + **Recent Folders** buttons, surfaces `"0 Markdown/YAML files found in <remote><subpath>"` inline, and separates `skipped: true` (**Skip for Now**) from `completed: true` (**Apply & Open Workspace** / **Direct to Settings**).
- **`LiveVaultWorkspace.tsx`:** Gates **Resume Onboarding** on `skipped && !completed` and mounts the **Kittlibr** module tab with **Browse `davjump:kittlib`**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 18 tests), and `npm run build`.

---

## `davjump:` Colon Fix, All-File-Type Vaultr Scan & `AnyMD DB: 0` Breakdown (`20261214-1616`)
- **`offlineBridge.ts`:** Added `normalizeRemoteName` (`davjump` -> `davjump:`) in `listRcloneTopLevelDirs` and `listRcloneRemoteFiles` so `davjump` + `meow-vault` always queries `{ fs: 'davjump:', remote: 'meow-vault' }` and displays `davjump:meow-vault`.
- **`localFilePicker.ts` & `offlineBridge.ts`:** Updated `readFilesFromInputList`, `readDirectoryHandleRecursive`, and `listRcloneRemoteFiles` to discover **all** non-directory file types (`.epub`, `.pdf`, `.zip`, `.md`, `.yaml`, etc.), reading full text only for `.md`/`.yaml`/`.txt` and lightweight metadata (`size`, `ext`, `isAnymdDb: false`) for binaries. Added `summarizeScannedFiles`.
- **`OnboardingModal.tsx` & `LiveVaultWorkspace.tsx`:** Rendered `Total Files · AnyMD DB · Unindexed Assets (Vaultr)` counters, extension breakdown chips, scrollable live file list, **"Open in Vaultr to Generate Sidecars →"** button when `AnyMD DB === 0`, and routed all discovered files into the **Vaultr** tab.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 19 tests), and `npm run build`.

---

## DB Editor/Viewer, SQL Import/Export (`😢`) & Sidecar Storage Mode (`20261214-1621`)
- **`src/utils/sqlBridge.ts`:** Added browser-safe `importSqlToAnymdRecords` (zero SQLite runtime dependency), `exportAnymdRecordsToSql` with `-- 😢 ${MR_SAN_SQL_EXPORT_MESSAGE}`, and `loadSidecarStorageMode` / `saveSidecarStorageMode` (`folder` | `inline` | `anymdz`, defaulting to `folder`).
- **`src/components/LiveVaultWorkspace.tsx`:** Added DB Toolbar (search, extension filter, **Import from SQL**, **Export to SQL (`😢`)**), live DB Editor/Viewer (frontmatter `title`/`status`/`tags` + body `<textarea>` + **Save Changes** + `plugin_meta.<namespace>` inspector), and **Sidecar Storage Mode** selector in the **Vaultr** tab.
- **`src/settings/SettingsDrawer.tsx`:** Mirrored **Sidecar Storage Mode** and **Export to SQL (`😢`)**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (19 files), `npm test` (2 files, 20 tests), and `npm run build`.

---

## Core `schema` Identifier, Vaultr Templates/Custom Builder & 200 MB AnyZip Gate (`20261214-1635`)
- **`src/anymd-core/schemaRegistry.ts` & `LiveVaultWorkspace.tsx`:**
  - Added `CORE_SCHEMA_ID = 'anymd/core_file'`, `buildCoreRecordMetadata`, `PREBUILT_VAULTR_SCHEMAS` (`vaultr/text`, `vaultr/audio`, `vaultr/video`, `vaultr/ebook`, `vaultr/image`, `vaultr/archive`), `extractSampleFileSchemaFields`, `saveCustomSchema`, and `applySchemaToRecord`.
  - Displayed `schema` badges on DB rows and inspector, added the dismissible **Open in Vaultr →** recommendation notice under the DB view, and wired pre-built templates + **Create Custom Schema from Sample File** in the **Vaultr** tab.
- **200 MB Massive-File AnyZip Gate (`src/anymd-core/anyzipDock.ts`, `src/utils/localFilePicker.ts`):**
  - Defined `MASSIVE_FILE_THRESHOLD_BYTES = 200 * 1024 * 1024` and `DEFAULT_ANYZIP_READY = false`; `>= 200 MB` files skip full-byte reads and defer `anyzip` record creation (`anyzipCandidate: true, anyzipRecordCreated: false`) until `isAnyZipReady === true`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (20 files), `npm test` (2 files, 21 tests), and `npm run build`.

---

## Vaultr `.zip` Virtual-Folder Guard & Three-Way SQL Routing (`20261214-1637`)
- **Vaultr `.zip` Virtual-Folder Mode (`src/utils/zipVirtualFolder.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `validateZipHeader` and `inspectZipVirtualEntries` (checking PKZIP magic & central directory via `JSZip` without extracting to disk, and surfacing `zipMalformedWarning` on corrupt archives).
  - Added **Treat ZIP as Folder** button in the **Vaultr** tab stamping `zipVirtualFolder: true, zipHeaderValid: true` under `plugin_meta.vaultr`.
- **Three-Way SQL Field Routing & `assets/` Extraction (`src/utils/sqlBridge.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `classifySqlField` (`yaml` | `file` | `md_body`), `resolveThumbnailPlaceholder` (`{{vault_root}}` resolution), and `extractedAssets` in `importSqlToAnymdRecords` (storing `./assets/<file>` links in YAML instead of raw base64).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 23 tests), and `npm run build`.

---

## Top-Bar Subfolder Chooser & Subfolder Mode (`20261214-1642`)
- **`src/utils/localFilePicker.ts`:** Added `SubfolderMode` (`'separate_vaults' | 'linked_alt_types'`), `loadSubfolderMode` / `saveSubfolderMode` (default `'separate_vaults'`), `extractSubfolders`, and `applySubfolderScope`.
- **`src/components/LiveVaultWorkspace.tsx` & `SettingsDrawer.tsx`:** Added **Subfolder Chooser** (`All Subfolders` + discovered `📁 <dir>`) and **Subfolder Handling Mode** (`separate_vaults` | `linked_alt_types`) in the top DB toolbar and mirrored in `SettingsDrawer.tsx`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Top-Bar `↻ Refresh` Button, Subfolder Chooser Fix & Recursive `.epub`/`.md` Discovery (`20261214-1648`)
- **`src/utils/localFilePicker.ts`:** Updated `extractSubfolders` to extract all nested directory prefixes (`a`, `a/b`) plus `extraDirs` (even when empty), and updated `applySubfolderScope` for nested path matching.
- **`src/utils/offlineBridge.ts`:** Added `ACTIVE_REMOTE_SOURCE_KEY` (`loadActiveRemoteSource` / `saveActiveRemoteSource`), passed `opt: { recurse: true }` in `listRcloneRemoteFiles` so `.epub`, `.md`, `.yaml`, and nested subfolder files are all discovered, and saved `IsDir: true` directories.
- **`src/components/LiveVaultWorkspace.tsx`:** Added **↻ Refresh** (`aria-label="Refresh vault files"`) in the top DB toolbar preserving active `selectedSubfolder`, `subfolderMode`, and schemas.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Clean Empty-State Default & Zero Hardcoded Paths (`20261214-1546`)
- Set `isLiveVaultMode` in `VaultWorkspaceLayout.tsx` to `true` unconditionally so `LiveVaultWorkspace.tsx` (clean empty state with zero `StoryCraft Lore`, `1420 LCMD`, or `Somatic & Spatial Routines` fixtures) is always the default.
- Removed hardcoded `M:\meow-vault` / `M:\No-kun\notes\*.md` paths from `offlineBridge.ts` (`<your-vault-folder>`) and `OnboardingModal.tsx` (`<chosen-folder>\*.md`).
- Persisted `chosenFolderLabel` in `LiveVaultWorkspace.tsx` via `stickyPrefs.ts` (`anymd_chosen_folder_label_v1`).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 14 tests), and `npm run build`.

---

## Interactive Button Audit ("No Lonely Buttons") (`20261214-1548`)
- Audited all `<button>` handlers across `OnboardingModal.tsx`, `SettingsDrawer.tsx`, `VaultIndexingStatusBadge.tsx`, `LiveVaultWorkspace.tsx`, and `VaultWorkspaceLayout.tsx`:
  - Wired `anymd:open-vault-config` and `onOpenVaultConfig` in `VaultWorkspaceLayout.tsx`.
  - Wired `onCancel` and `onRetry` on `<VaultIndexingStatusBadge />` in both `OnboardingModal.tsx` and `SettingsDrawer.tsx`.
- Added button-audit test in `tests/milestone8.unit.test.ts` verifying zero no-op `onClick={() => {}}` handlers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 15 tests), and `npm run build`.

---

## Backdrop-Click Lock & "Run Onboarding Again" Buttons (`20261214-1551`)
- **Backdrop-Click Lock (`OnboardingModal.tsx`):** Removed `onClick={onClose}` from the outer modal backdrop overlay and added an explicit **Skip for Now** button in the footer.
- **"Run Onboarding Again" & "Resume Onboarding" (`LiveVaultWorkspace.tsx`, `SettingsDrawer.tsx`):**
  - Added **Run Onboarding Again** in the `LiveVaultWorkspace` top bar, empty-vault state (alongside **Open Folder Chooser**, **Pick Files**, and **Open Vault Config**), and `SettingsDrawer`.
  - Added a **Resume Onboarding** pill in the `LiveVaultWorkspace` header when `files.length === 0`.
- Added unit test in `tests/milestone8.unit.test.ts` verifying the backdrop lock and **Run Onboarding Again** triggers.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 16 tests), and `npm run build`.

---

## `isSettingsOpen` TDZ Crash Fix (`20261214-1556`)
- Removed the misplaced early `if (isLiveVaultMode)` return block (lines 185–272) in `src/components/VaultWorkspaceLayout.tsx` so all `useState` declarations (including `const [isSettingsOpen, setIsSettingsOpen] = useState(false)`) execute before the `if (isLiveVaultMode)` return.
- Added a `renderToStaticMarkup(<VaultWorkspaceLayout />)` smoke test in `tests/milestone8.unit.test.ts` confirming zero TDZ `ReferenceError`s.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 17 tests), and `npm run build`.

---

## Remote Root Normalization, Top-Level Folders, Kittlibr Tab & Resume Onboarding Fix (`20261214-1607`)
- **`offlineBridge.ts`:** Added `normalizeRemoteSubpath` (stripping leading/trailing `/`), `listRcloneTopLevelDirs`, and `RECENT_REMOTE_FOLDERS_KEY` (`loadRecentRemoteFolders` / `saveRecentRemoteFolder`).
- **`OnboardingModal.tsx`:** Auto-lists top-level remote folders (`📁 <dir>`) on remote selection, adds **Load Root (`/`)** + **Recent Folders** buttons, surfaces `"0 Markdown/YAML files found in <remote><subpath>"` inline, and separates `skipped: true` (**Skip for Now**) from `completed: true` (**Apply & Open Workspace** / **Direct to Settings**).
- **`LiveVaultWorkspace.tsx`:** Gates **Resume Onboarding** on `skipped && !completed` and mounts the **Kittlibr** module tab with **Browse `davjump:kittlib`**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 18 tests), and `npm run build`.

---

## `davjump:` Colon Fix, All-File-Type Vaultr Scan & `AnyMD DB: 0` Breakdown (`20261214-1616`)
- **`offlineBridge.ts`:** Added `normalizeRemoteName` (`davjump` -> `davjump:`) in `listRcloneTopLevelDirs` and `listRcloneRemoteFiles` so `davjump` + `meow-vault` always queries `{ fs: 'davjump:', remote: 'meow-vault' }` and displays `davjump:meow-vault`.
- **`localFilePicker.ts` & `offlineBridge.ts`:** Updated `readFilesFromInputList`, `readDirectoryHandleRecursive`, and `listRcloneRemoteFiles` to discover **all** non-directory file types (`.epub`, `.pdf`, `.zip`, `.md`, `.yaml`, etc.), reading full text only for `.md`/`.yaml`/`.txt` and lightweight metadata (`size`, `ext`, `isAnymdDb: false`) for binaries. Added `summarizeScannedFiles`.
- **`OnboardingModal.tsx` & `LiveVaultWorkspace.tsx`:** Rendered `Total Files · AnyMD DB · Unindexed Assets (Vaultr)` counters, extension breakdown chips, scrollable live file list, **"Open in Vaultr to Generate Sidecars →"** button when `AnyMD DB === 0`, and routed all discovered files into the **Vaultr** tab.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (18 files), `npm test` (2 files, 19 tests), and `npm run build`.

---

## DB Editor/Viewer, SQL Import/Export (`😢`) & Sidecar Storage Mode (`20261214-1621`)
- **`src/utils/sqlBridge.ts`:** Added browser-safe `importSqlToAnymdRecords` (zero SQLite runtime dependency), `exportAnymdRecordsToSql` with `-- 😢 ${MR_SAN_SQL_EXPORT_MESSAGE}`, and `loadSidecarStorageMode` / `saveSidecarStorageMode` (`folder` | `inline` | `anymdz`, defaulting to `folder`).
- **`src/components/LiveVaultWorkspace.tsx`:** Added DB Toolbar (search, extension filter, **Import from SQL**, **Export to SQL (`😢`)**), live DB Editor/Viewer (frontmatter `title`/`status`/`tags` + body `<textarea>` + **Save Changes** + `plugin_meta.<namespace>` inspector), and **Sidecar Storage Mode** selector in the **Vaultr** tab.
- **`src/settings/SettingsDrawer.tsx`:** Mirrored **Sidecar Storage Mode** and **Export to SQL (`😢`)**.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (19 files), `npm test` (2 files, 20 tests), and `npm run build`.

---

## Core `schema` Identifier, Vaultr Templates/Custom Builder & 200 MB AnyZip Gate (`20261214-1635`)
- **`src/anymd-core/schemaRegistry.ts` & `LiveVaultWorkspace.tsx`:**
  - Added `CORE_SCHEMA_ID = 'anymd/core_file'`, `buildCoreRecordMetadata`, `PREBUILT_VAULTR_SCHEMAS` (`vaultr/text`, `vaultr/audio`, `vaultr/video`, `vaultr/ebook`, `vaultr/image`, `vaultr/archive`), `extractSampleFileSchemaFields`, `saveCustomSchema`, and `applySchemaToRecord`.
  - Displayed `schema` badges on DB rows and inspector, added the dismissible **Open in Vaultr →** recommendation notice under the DB view, and wired pre-built templates + **Create Custom Schema from Sample File** in the **Vaultr** tab.
- **200 MB Massive-File AnyZip Gate (`src/anymd-core/anyzipDock.ts`, `src/utils/localFilePicker.ts`):**
  - Defined `MASSIVE_FILE_THRESHOLD_BYTES = 200 * 1024 * 1024` and `DEFAULT_ANYZIP_READY = false`; `>= 200 MB` files skip full-byte reads and defer `anyzip` record creation (`anyzipCandidate: true, anyzipRecordCreated: false`) until `isAnyZipReady === true`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (20 files), `npm test` (2 files, 21 tests), and `npm run build`.

---

## Vaultr `.zip` Virtual-Folder Guard & Three-Way SQL Routing (`20261214-1637`)
- **Vaultr `.zip` Virtual-Folder Mode (`src/utils/zipVirtualFolder.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `validateZipHeader` and `inspectZipVirtualEntries` (checking PKZIP magic & central directory via `JSZip` without extracting to disk, and surfacing `zipMalformedWarning` on corrupt archives).
  - Added **Treat ZIP as Folder** button in the **Vaultr** tab stamping `zipVirtualFolder: true, zipHeaderValid: true` under `plugin_meta.vaultr`.
- **Three-Way SQL Field Routing & `assets/` Extraction (`src/utils/sqlBridge.ts`, `LiveVaultWorkspace.tsx`):**
  - Added `classifySqlField` (`yaml` | `file` | `md_body`), `resolveThumbnailPlaceholder` (`{{vault_root}}` resolution), and `extractedAssets` in `importSqlToAnymdRecords` (storing `./assets/<file>` links in YAML instead of raw base64).
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 23 tests), and `npm run build`.

---

## Top-Bar Subfolder Chooser & Subfolder Mode (`20261214-1642`)
- **`src/utils/localFilePicker.ts`:** Added `SubfolderMode` (`'separate_vaults' | 'linked_alt_types'`), `loadSubfolderMode` / `saveSubfolderMode` (default `'separate_vaults'`), `extractSubfolders`, and `applySubfolderScope`.
- **`src/components/LiveVaultWorkspace.tsx` & `SettingsDrawer.tsx`:** Added **Subfolder Chooser** (`All Subfolders` + discovered `📁 <dir>`) and **Subfolder Handling Mode** (`separate_vaults` | `linked_alt_types`) in the top DB toolbar and mirrored in `SettingsDrawer.tsx`.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

---

## Top-Bar `↻ Refresh` Button, Subfolder Chooser Fix & Recursive `.epub`/`.md` Discovery (`20261214-1648`)
- **`src/utils/localFilePicker.ts`:** Updated `extractSubfolders` to extract all nested directory prefixes (`a`, `a/b`) plus `extraDirs` (even when empty), and updated `applySubfolderScope` for nested path matching.
- **`src/utils/offlineBridge.ts`:** Added `ACTIVE_REMOTE_SOURCE_KEY` (`loadActiveRemoteSource` / `saveActiveRemoteSource`), passed `opt: { recurse: true }` in `listRcloneRemoteFiles` so `.epub`, `.md`, `.yaml`, and nested subfolder files are all discovered, and saved `IsDir: true` directories.
- **`src/components/LiveVaultWorkspace.tsx`:** Added **↻ Refresh** (`aria-label="Refresh vault files"`) in the top DB toolbar preserving active `selectedSubfolder`, `subfolderMode`, and schemas.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 24 tests), and `npm run build`.

---

## Apply/Save Hardening Across Desktop & Mobile (`20261214-1702`)
- **Root Causes Fixed:**
  1. `stickyPrefs.ts`: Added `sanitizeForStorage` to strip non-serializable `File`/`Blob`/`FileSystemHandle` objects before `JSON.stringify` / `localStorage.setItem` and added `notifyPrefsUpdated()` (`anymd:prefs-updated`).
  2. `LiveVaultWorkspace.tsx`: Added `anymd:prefs-updated` listener so `sidecarMode`, `subfolderMode`, and `customSchemas` propagate immediately from Onboarding/Settings; added `useEffect` syncing `editTitle`/`editStatus`/`editTags`/`editBody` on `selectedFile?.relativePath` change; added `"Saved ✓"` feedback on **Save Changes** and **Save Custom Schema**.
  3. `OnboardingModal.tsx` & `SettingsDrawer.tsx`: Enforced `5000ms` timeout on `applyModuleSelections` with `finally` cleanup and `"Saved ✓"` inline feedback.
- **All four checks passed with exit code `0`:** `npm run typecheck`, `npm run lint` (21 files), `npm test` (2 files, 25 tests), and `npm run build`.

## 20261214-1713 (Pacific Time) — Night Mode, Onboarding Persistence, Accessible Badge & Local/Cloud Source Picker
- **Files Touched:**
  - `src/utils/stickyPrefs.ts`: Added `NIGHT_MODE_KEY`, `loadNightMode()` (default `true`), and `saveNightMode()`.
  - `src/index.css`: Updated obsidian-violet surfaces to `#0d0b14` / `#151221`.
  - `src/components/OnboardingModal.tsx` & `src/components/VaultWorkspaceLayout.tsx`: Added `dontShowAgain` persistence (`"Don't show again"` checkbox) and `✓ Accessible` green badge next to **Open Folder Chooser** when files are loaded.
  - `src/settings/SettingsDrawer.tsx`: Added **Night Mode (Obsidian-Violet #0d0b14)** toggle persisted via `stickyPrefs.ts`.
  - `src/components/LiveVaultWorkspace.tsx`: Added **Local** (Hostname + local folder/file pickers + `✓ Accessible` badge) and **Cloud** (IP Connection + `Load / Reconnect rclone`) source picker tabs in the `Vault` tab.
  - `tests/milestone8.unit.test.ts`: Added unit test for `loadNightMode`/`saveNightMode` and `dontShowAgain` persistence.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (26 passed), and `npm run build` all verified.

## 20261214-1721 (Pacific Time) — Synchronous Apply Persistence & "Acknowledge to continue"
- **Files Touched:**
  - `src/utils/stickyPrefs.ts`: Added `ACKNOWLEDGED_NOTICES_KEY`, `isNoticeAcknowledged`, `acknowledgeNotice`, and `resetAcknowledgedNotices`.
  - `src/components/VaultIndexingStatusBadge.tsx`: Replaced `'Approval needed before indexing/syncing'` with `'Acknowledge to continue'`, added `"Don't show again"` checkbox + `ackId` suppression across reloads.
  - `src/components/OnboardingModal.tsx`: Committed `persistAndApply(prefs)` synchronously before async module/remote work in `handleApplyWorkspace`.
  - `src/settings/SettingsDrawer.tsx`: Added **Apply & Save Settings** button (synchronously committing `nightMode`, `sidecarMode`, `subfolderMode`, and `rclonePrefs` + `notifyPrefsUpdated()`) and **Reset "Don't show again" notices** button.
  - `tests/milestone8.unit.test.ts`: Added unit test for `acknowledgeNotice` / `isNoticeAcknowledged` / `resetAcknowledgedNotices`.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (27 passed), and `npm run build` all verified.

## 20261214-1732 (Pacific Time) — Two-Stage Non-Recursive WebDAV Listing & Reconnect Modal Polish
- **Files Touched:**
  - `src/utils/offlineBridge.ts`: Replaced monolithic `opt: { recurse: true }` in `listRcloneRemoteFiles` with Stage 1 (fast non-recursive top-level `operations/list`) + Stage 2 (bounded incremental subfolder expansion: concurrency `3`, cap `25` subfolders, `15000ms` per-request timeout, per-subfolder `try/catch` preserving partial results).
  - `src/components/LiveVaultWorkspace.tsx`: Auto-populates top-level folder chips when **Load / Reconnect Vault Source** opens with a saved remote, and updated `Pick Files (.md / .yaml)` labels to `Pick Files (All Types)`.
  - `tests/milestone8.unit.test.ts`: Added unit test verifying non-recursive `operations/list`, incremental subfolder fetching, and partial-result preservation on subfolder abort.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (28 passed), and `npm run build` all verified.

## 20261214-1742 (Pacific Time) — "Choose Matching Alt Filetype Folder for Vault"
- **Files Touched:**
  - `src/utils/stickyPrefs.ts`: Added `VAULT_ALT_FOLDERS_KEY`, `loadVaultAltFiletypeFolders()`, and `saveVaultAltFiletypeFolder()`.
  - `src/utils/localFilePicker.ts`: Added `linkAltFiletypeFiles()` to match companion files by base filename stem across primary and alt-filetype folders.
  - `src/components/LiveVaultWorkspace.tsx`: Added **"Choose Matching Alt Filetype Folder for Vault"** button underneath the `Local` / `Cloud` picker bar when `subfolderMode === 'separate_vaults'` (or a subfolder is selected), with inline subfolder selector, `Alt Filetype Folder: 📁 <folder>` badge, and **Change** / **Unlink** controls.
  - `tests/milestone8.unit.test.ts`: Added unit test verifying `vaultAltFiletypeFolders` persistence and cross-folder stem matching (`md/book.md` <-> `epub/book.epub`).
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (29 passed), and `npm run build` all verified.

## 20261214-1750 (Pacific Time) — "Import DB / Vault" & "Link to Existing DB / Vault"
- **Files Touched:**
  - `src/utils/stickyPrefs.ts`: Added `LINKED_VAULTS_KEY`, `ACTIVE_LINKED_VAULT_KEY`, `loadLinkedExistingVaults()`, `loadActiveLinkedVault()`, and `saveLinkedExistingVault()`.
  - `src/components/LiveVaultWorkspace.tsx`: Added **Import DB / Vault** (supporting `.md`, `.yaml`/`.yml`, `.json`, `.sql`) and **Link to Existing DB / Vault** (with `✓ Linked` badge and recent-vaults list) in both the Vault tab and the **Load / Reconnect Vault Source** modal.
  - `src/components/OnboardingModal.tsx`: Added **Import DB / Vault** and **Link to Existing DB / Vault** controls alongside the folder/file choosers.
  - `tests/milestone8.unit.test.ts`: Added unit test verifying `saveLinkedExistingVault` / `loadLinkedExistingVaults` / `loadActiveLinkedVault` persistence.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (30 passed), and `npm run build` all verified.

## 20261214-1754 (Pacific Time) — Upper-Left Vault Dropdown Chooser
- **Files Touched:**
  - `src/components/LiveVaultWorkspace.tsx`: Converted the upper-left vault pill (`meow-vault · <N> live files`) into an interactive dropdown chooser (`role="menu"`) listing active/linked vaults, **Add from Cloud**, and **Add from Local** actions, with `Escape` and outside-click dismissal.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (30 passed), and `npm run build` all verified.

## 20261214-1800 (Pacific Time) — Settings Drawer & Mobile Onboarding Save Persistence Fix
- **Files Touched:**
  - `src/utils/stickyPrefs.ts`: Added an in-memory fallback `Map` so `saveStickyPrefs` / `loadStickyPrefs` still persist cleanly when `localStorage` is restricted or throws `QuotaExceededError` / `SecurityError`, and updated `saveNightMode` to sync `document.documentElement.dataset.theme`.
  - `src/components/OnboardingModal.tsx`: Updated `handleApplyWorkspace` to synchronously commit `persistAndApply(prefs)`, `saveRcloneHostPrefs(rclonePrefs)`, and `saveActiveRemoteSource(...)`, fire `handleLoadRemoteFiles` non-blockingly, and always call `onClose()` in `finally` so mobile onboarding never hangs.
  - `src/settings/SettingsDrawer.tsx`: Made the **Apply & Save Settings** bar sticky at the bottom (`sticky bottom-0 z-10 bg-[#0d0b14]`) for mobile viewports.
  - `tests/milestone8.unit.test.ts`: Added unit test verifying `saveStickyPrefs` / `loadStickyPrefs` in-memory fallback when `localStorage` throws.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (31 passed), and `npm run build` all verified.

## 20261214-1805 (Pacific Time) — Clickable Linked Alt-Filetype Chips in Record Inspector
- **Files Touched:**
  - `src/components/LiveVaultWorkspace.tsx`: Added `primaryReturnPath` state, cross-scope `selectedFile` resolution, clickable obsidian-violet chips with extension badges (`EPUB`, `PDF`, `YAML`, etc.) for matched alt-filetype files, `← Back to Primary Record` button, and empty-state hint when no alt-filetype folder is linked.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (31 passed), and `npm run build` all verified.

## 20261214-1814 (Pacific Time) — Strict Vault / Subfolder Isolation (`separate_vaults`)
- **Files Touched:**
  - `src/utils/localFilePicker.ts`: Updated `applySubfolderScope` to strictly scope files to the active vault/subfolder path (stripping `<remote>:` prefixes) in `separate_vaults` mode while preserving explicitly linked alt-filetype folder files.
  - `src/components/LiveVaultWorkspace.tsx`: Passed `chosenFolderLabel` and `linkedAltFolder` to `applySubfolderScope`, computed `scanSummary` from `scopedFiles`, and synced `selectedSubfolder` when switching vaults.
  - `tests/milestone8.unit.test.ts`: Added unit test verifying `applySubfolderScope` excludes parent/sibling folder files (`meow-vault/other.yaml`, `meow-vault/Dosan-sama/note.md`) when viewing `davjump:meow-vault/kittlib`.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (32 passed), and `npm run build` all verified.

## 20261214-1820 (Pacific Time) — "Vault = DB" Onboarding Copy & Full Scan + Sidecar Generation
- **Files Touched:**
  - `src/utils/localFilePicker.ts`: Added `runFullScanAndGenerateSidecars()` to register all discovered subfolders as separate Vaults/DBs in `linkedVaults` and non-destructively generate `.agv-sidecar.yaml` sidecars for unindexed files.
  - `src/components/OnboardingModal.tsx`: Updated intro copy to explain `"In AnyMD, a Vault is a Database (DB) — every subfolder is treated as its own separate vault/DB by default"` and added **Run Full Scan & Generate Sidecars** button with live status counts.
  - `src/components/LiveVaultWorkspace.tsx`: Added **Run Full Scan & Generate Sidecars** quick action in the Vault tab.
  - `tests/milestone8.unit.test.ts`: Added unit test verifying `runFullScanAndGenerateSidecars` registers subfolders as separate vaults and generates missing sidecars non-destructively.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (33 passed), and `npm run build` all verified.

## 20261214-1830 (Pacific Time) — Dedicated Asset Manager Plugin (`plugin_meta.asset_manager`) & Multi-Edition Linking
- **Files Touched:**
  - `src/utils/stickyPrefs.ts`: Added `AssetMediumFilter` (`'digital' | 'physical' | 'all'`), `ASSET_MEDIUM_KEY`, `loadAssetMediumFilter()`, and `saveAssetMediumFilter()`.
  - `src/plugins/assetManager/entityLinker.ts`: Created modular Asset Manager helper with `createPhysicalAssetSidecar()`, `isIntentionalLinkedEditionPair()` (excluding intentional linked editions from `vaultr.dupe_smasher`), and `groupLinkedEditions()`.
  - `src/components/LiveVaultWorkspace.tsx`: Added top-level `Digital` | `Physical` | `All` switcher above `Local` / `Cloud`, inline `+ Add Physical Asset` form when `Physical` is active, and grouped `Linked Editions` chips in the record inspector.
  - `tests/milestone8.unit.test.ts`: Added unit tests for `assetMediumFilter` persistence, `createPhysicalAssetSidecar()`, and `isIntentionalLinkedEditionPair()`.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (33 passed), and `npm run build` all verified.

## 20261214-1855 (Pacific Time) — Adaptive Collection-Size Scan Routing & Deep Multi-Pass Escalation
- **Files Touched:**
  - `src/utils/stickyPrefs.ts`: Added `ScanStrategyPreference` (`'unknown' | 'under_10k' | 'over_10k'`), `ResolvedScanMode`, `loadScanStrategyPreference()` (defaults to `'unknown'`), `saveScanStrategyPreference()`, and `resolveScanMode()`.
  - `src/utils/offlineBridge.ts`: Added `runMultiPassFrontierScan()` for checkpointed level-by-level `operations/list` traversal + CSV manifest generation.
  - `src/components/OnboardingModal.tsx`: Added **Estimated Collection Size** selector (`Under 10k files`, `10k+ / Extra Large`, `I don't know (Recommended)`) routing `unknown`/`over_10k` to `runMultiPassFrontierScan`.
  - `src/components/LiveVaultWorkspace.tsx`: Added **`"Missing some files? Run a deep full scan with multiple passes for extra large collections"`** escalation button in the Vault toolbar.
  - `tests/milestone8.unit.test.ts`: Added unit tests for `loadScanStrategyPreference`, `resolveScanMode`, and `runMultiPassFrontierScan`.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (34 passed), and `npm run build` all verified.

## 20261214-1859 (Pacific Time) — Sidecar Bucket API & Outbound Hook Backend
- **Files Touched:**
  - `src/utils/stickyPrefs.ts`: Added `OUTBOUND_WEBHOOKS_KEY`, `loadOutboundWebhooks()`, and `saveOutboundWebhooks()`.
  - `src/api/bucketBackend.ts`: Created deterministic `compileVolumeSidecarBucket()`, `serializeSidecarBucket()` (JSON/YAML), `InMemoryBucketRegistry`, `handleBucketApiRequest()` (`GET /api/v1/vaults`, `GET /api/v1/vaults/:vaultId/bucket` with `If-None-Match` `304`, `POST /api/v1/vaults/:vaultId/rebuild`), `dispatchBucketHookEvent()`, and `registerWindowAnymdApi()`.
  - `vite.config.ts`: Added `anymd-bucket-api` middleware serving `/api/v1/vaults` on `127.0.0.1` with CORS and `304` ETag caching.
  - `src/components/LiveVaultWorkspace.tsx`: Synced `window.AnyMDAPI` + `/api/v1/vaults/:vaultId/bucket` and added **Download `.anymd-bucket.json`** button.
  - `src/settings/SettingsDrawer.tsx`: Added **Outbound Event Webhooks** (`bucket.updated`, `scan.completed`, `sidecar.saved`) configuration.
  - `tests/milestone8.unit.test.ts`: Added unit tests for bucket compilation, ETag `304`, YAML/JSON serialization, and webhook dispatch.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (35 passed), and `npm run build` all verified.

## 20261214-1901 (Pacific Time) — Repo-Wide Banned-Term Purge & Guardrail Expansion
- **Files Touched:**
  - `index.html`, `public/manifest.webmanifest`, `docs/index.html`, `docs/manifest.webmanifest`, `docs/anymd-plan.md`, `docs/plan-scratchpad.md`, `src/App.tsx`, `src/components/BookcaseIcon.tsx`, `src/components/WritersWorkshopView.tsx`, `CUT_MANIFEST_ANYMD_ZETTLR.md`, `meow_root_index.html`: Purged all remaining banned terms and updated `index.html` `<title>` to `anyMD — Local-First Markdown & YAML Workspace`.
  - `scripts/check_guardrails.mjs`: Expanded `npm run lint` to recursively scan `index.html`, `public/`, `src/`, and `docs/`.
  - `tests/milestone8.unit.test.ts`: Added unit test verifying `index.html` title and zero banned terms.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (36 passed), and `npm run build` all verified.

## 20261214-1906 (Pacific Time) — Live Multi-Pass Scan, Toolbar Status Banner & API Endpoint UX
- **Files Touched:**
  - `src/components/LiveVaultWorkspace.tsx`: Wired **Run Full Scan & Generate Sidecars** and **`Missing some files? Run a deep full scan with multiple passes for extra large collections`** to resolve the active `rclone` remote fresh, run `runMultiPassFrontierScan` + `runFullScanAndGenerateSidecars`, and render `scanStatusBanner` beneath the top scan bar (never overlapping the Record Inspector header). Removed the manual `Download .anymd-bucket.json` button.
  - `src/settings/SettingsDrawer.tsx`: Updated **API & Outbound Hooks** to display the live copyable `/api/v1/vaults/active-vault/bucket` endpoint URL with a **Copy API URL** button.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (36 passed), and `npm run build` all verified.

## 20261214-1911 (Pacific Time) — Visual Loading Bar & Live Multi-Pass Progress Telemetry
- **Files Touched:**
  - `src/utils/offlineBridge.ts`: Added `MultiPassScanProgress` interface, `onProgress` callback, and `30ms` paced async yields between passes in `runMultiPassFrontierScan()`.
  - `src/utils/localFilePicker.ts`: Added `sidecarsSkipped` count to `runFullScanAndGenerateSidecars()`.
  - `src/components/LiveVaultWorkspace.tsx`: Rendered `<div role="progressbar">` with `#8B5CF6` -> `#C4B5FD` fill and live telemetry (`Pass N · Active: ... · Folders scanned · Pending bookmarks`, plus `Sidecars created` / `Sidecars skipped (existing)` on completion).
  - `tests/milestone8.unit.test.ts`: Added unit test verifying `runMultiPassFrontierScan` emits `onProgress` updates across passes.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (37 passed), and `npm run build` all verified.

## 20261214-1914 (Pacific Time) — Depth-4+ Bookmark Queue Drain & Nested `rclone` Path Joins
- **Files Touched:**
  - `src/utils/offlineBridge.ts`: Raised `runMultiPassFrontierScan` default `maxPasses` to `16` with a `5000`-folder safety cap (removing the `slice(0, 50)` truncation) and safely joined `target + '/' + item.Name` when `item.Path` is absent so depth-4+ folders (`kittlib/.../epub`, `kittlib/.../md`) are never dropped or double-prefixed.
  - `src/components/LiveVaultWorkspace.tsx`: Updated `runMultiPassFrontierScan` calls to `maxPasses = 16`.
  - `tests/milestone8.unit.test.ts`: Added 5-level `kittlib` depth-4+ regression test verifying traversal through empty intermediate folders and sidecar generation.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (38 passed), and `npm run build` all verified.

## 20261214-1917 (Pacific Time) — Two-Tier Instant Cloud Browsing (Local Bucket Read Path + Write-Through)
- **Files Touched:**
  - `src/api/bucketBackend.ts`: Added `saveLocalSidecarBucket()`, `loadLocalSidecarBucket()`, `bucketToPickedVaultFiles()`, and `patchLocalSidecarBucketItem()` for sub-10ms local bucket hydration and write-through cache updates.
  - `src/components/LiveVaultWorkspace.tsx`: Vault switching checks `loadLocalSidecarBucket(v)` first (zero `rclone` call when cached), and `handleSaveSelectedFile` / `files` updates write through to `saveLocalSidecarBucket` / `patchLocalSidecarBucketItem`.
  - `tests/milestone8.unit.test.ts`: Added unit test verifying zero-`fetch` hydration from local bucket cache and write-through patching.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (39 passed), and `npm run build` all verified.

## 20261214-1919 (Pacific Time) — Exact Subfolder Click Path Binding & Chained Frontier `lsf`
- **Files Touched:**
  - `src/utils/offlineBridge.ts`: Exported `listSingleRcloneFolder()` and rewrote `runMultiPassFrontierScan()` to pop each unvisited folder from `pendingFolderQueue`, add it to `visitedFolders`, and chain `listSingleRcloneFolder()` on that exact popped path until the queue is empty.
  - `src/components/LiveVaultWorkspace.tsx`: Added `scannedFolderPathsRef` and `handleSelectSubfolder()` so clicking an unvisited subfolder queries that exact subfolder path once and caches its children.
  - `tests/milestone8.unit.test.ts`: Added unit test verifying `listSingleRcloneFolder` targets the exact clicked path and `runMultiPassFrontierScan` chains `root -> root/a -> root/a/b -> root/a/b/c` once per folder.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (40 passed), and `npm run build` all verified.

## 20261214-1926 (Pacific Time) — Import `rclone` CSV / Terminal Output Bypass
- **Files Touched:**
  - `src/utils/rcloneIndexParser.ts`: Created `parseRcloneIndexText()` supporting `rclone lsf -R --csv --format pst` (with quoted comma paths), `rclone lsjson -R`, and plain `rclone lsf` outputs.
  - `src/components/LiveVaultWorkspace.tsx`: Added **Import rclone CSV / Terminal** panel with 1-click **Copy PowerShell Command** (`> "$env:USERPROFILE\Downloads\anymd-index.csv"`), **Copy Path for File Chooser**, **Upload `.csv` / `.json` / `.txt` Index**, and **Paste Terminal Output**.
  - `tests/milestone8.unit.test.ts`: Added unit test verifying `parseRcloneIndexText()` across CSV, JSON, and directory entries.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (40 passed), and `npm run build` all verified.

## 20261214-1935 (Pacific Time) — Compact Collapsible Subfolder Bar & Batch Actions
- **Files Touched:**
  - `src/utils/localFilePicker.ts`: Added `getLeafSubfolders()` and `groupAndSortSubfolders()`.
  - `src/components/LiveVaultWorkspace.tsx`: Replaced the unbounded subfolder pill wall with a compact collapsible **Discovered Subfolders** bar (collapsed by default when `> 8` subfolders) featuring **Add All as Vaults**, **Add Leaf Vaults Only**, **Auto-Sort & Group**, **Show/Hide Subfolder List**, and a `max-h-56 overflow-y-auto` filterable drawer.
  - `tests/milestone8.unit.test.ts`: Added unit tests for `getLeafSubfolders()` and `groupAndSortSubfolders()`.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (41 passed), and `npm run build` all verified.

## 20261214-1937 (Pacific Time) — "Test Bucket Pull (Random Image)" Smoke Check in `SettingsDrawer`
- **Files Touched:**
  - `src/api/bucketBackend.ts`: Added `BucketSmokePullResult` and `runBucketSmokePull()` to pull a random image (or fallback item) from the compiled Sidecar Bucket, count linked siblings, measure latency, and generate an offline SVG preview card.
  - `src/settings/SettingsDrawer.tsx`: Added **`Test Bucket Pull (Random Image)`** under **API & Outbound Hooks** rendering status, `etag`, latency (`ms`), resolved path, sibling count, and a `64x64` preview thumbnail.
  - `tests/milestone8.unit.test.ts`: Added unit test verifying `runBucketSmokePull()`.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (42 passed), and `npm run build` all verified.

## 20261214-1940 (Pacific Time) — Smallest + Oldest Canary Verification & `rclone` Fallback
- **Files Touched:**
  - `src/utils/rcloneIndexParser.ts`: Added `selectFolderCanarySamples()` picking the smallest non-empty file (`size > 0`) and oldest/least-recently-accessed file per folder.
  - `src/utils/offlineBridge.ts`: Added `verifyFolderCanaries()` (`<= 2500ms` bounded probe with targeted `listSingleRcloneFolder` fallback classifying folders as `verified`, `rclone_fallback_ok`, or `unresponsive`).
  - `src/components/LiveVaultWorkspace.tsx`: Added **Verify Health** button and compact `Verified: X · Fallback OK: Y · Unresponsive: Z` pill in the Discovered Subfolders bar.
  - `tests/milestone8.unit.test.ts`: Added unit tests for `selectFolderCanarySamples()` and `verifyFolderCanaries()` timeout fallback.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (43 passed), and `npm run build` all verified.

## 20261214-1947 (Pacific Time) — Bulk "Create All Generic Sidecars" & `Vaultr` Filetype Auto-Assign Suggestion
- **Files Touched:**
  - `src/components/LiveVaultWorkspace.tsx`: Added **Create All Generic Sidecars** button in the Vault toolbar (non-destructively generating `schema: "anymd/core_file"` `.agv-sidecar.yaml` sidecars) and a non-blocking **Route to Vaultr (Auto-Assign by Filetype)** suggestion banner.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (43 passed), and `npm run build` all verified.

## 20261214-1949 (Pacific Time) — Self-Contained Filetype Template Auto-Assign & Two-Column Builder
- **Files Touched:**
  - `src/anymd-core/schemaRegistry.ts`: Added `BUILTIN_FILETYPE_SCHEMAS`, `DEFAULT_EXT_SCHEMA_MAP`, `resolveSchemaForExtension()`, and `applyFiletypeTemplatesToBatch()`.
  - `src/components/LiveVaultWorkspace.tsx`: Replaced external `Vaultr` handoff with self-contained **Auto-Assign Templates by Filetype** full-width two-column builder (`grid-cols-1 lg:grid-cols-2`), editable extension-to-schema dropdowns, **Create All Generic Sidecars**, **Apply Filetype Templates to All**, and sticky live YAML preview.
  - `tests/milestone8.unit.test.ts`: Added unit test verifying `resolveSchemaForExtension()` and `applyFiletypeTemplatesToBatch()`.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (44 passed), and `npm run build` all verified.

## 20261214-2002 (Pacific Time) — Self-Contained Bulk Sidecar Actions in Main Workspace
- **Files Touched:**
  - `src/components/LiveVaultWorkspace.tsx`: Placed **Create All Generic Sidecars** and **Apply Filetype Templates to All** directly in the main `Vault` tab toolbar (executing self-contained inside `anyMD` without `Vaultr` detours) and shortened repetitive `Vaultr` per-row buttons to `Preview YAML`.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (44 passed), and `npm run build` all verified.

## 20261214-2005 (Pacific Time) — Safe `anymd/core_file` Default & Whole-Folder Batch Schema Update
- **Files Touched:**
  - `src/anymd-core/schemaRegistry.ts`: Added `setSchemaForFolder()` (defaulting empty schema inputs to `anymd/core_file` and updating all `isAnymdDb` sidecars in the target folder non-destructively).
  - `src/components/LiveVaultWorkspace.tsx`: Added `folderBatchSchema` selector (`BUILTIN_FILETYPE_SCHEMAS`) and **`Set Schema for Entire Folder`** button in the main `Vault` tab toolbar.
  - `tests/milestone8.unit.test.ts`: Added unit test verifying `setSchemaForFolder()` updates target folder sidecars cleanly while leaving other folders untouched.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (45 passed), and `npm run build` all verified.

## 20261215-0925 (Pacific Time) — Opt-In Local UDP Discovery Beacon & Browser Test Bridge
- **Files Touched:**
  - `scripts/udp_beacon.mjs`: Added `DEFAULT_UDP_PORT` (`41234`), `buildBeaconPayload()`, and `startLocalUdpBeacon()` gated behind `testMode: true`.
  - `src/api/browserTestBridge.ts`: Added `probeDiscoveredEndpoint()` and `runBrowserBucketIntegrationCheck()` testing `/api/v1/vaults`, `PUT`/`GET`, and `If-None-Match` `304` with clean `static-offline` fallback.
  - `src/settings/SettingsDrawer.tsx`: Added **`Run Browser API Self-Test`** button under **API & Outbound Hooks**.
  - `tests/milestone8.unit.test.ts`: Added unit tests for UDP beacon opt-in gating and `runBrowserBucketIntegrationCheck()`.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (46 passed), and `npm run build` all verified.

## 20261215-0930 (Pacific Time) — `ext.metadata_autofill` Micro-Extension
- **Files Touched:**
  - `docs/micro-extensions-blueprint.md`: Added `ext.metadata_autofill` to Wave 2 with input sources, output schema fields, and `Gettr`/`Vaultr`/`zshlv` consumer notes.
  - `src/extensions/metadataAutofill.ts`: Implemented `extractMetadataFromFilename()`, `extractMetadataFromOpfXml()`, and `autofillSidecarMetadata()` (`fillMissingOnly: true` default + `plugin_meta.metadata_autofill` provenance).
  - `tests/milestone8.unit.test.ts`: Added unit tests for filename, OPF XML, and non-destructive `fillMissingOnly` merge.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (47 passed), and `npm run build` all verified.

## 20261215-0933 (Pacific Time) — QA Diagnostics Logger
- **Files Touched:**
  - `src/utils/qaLogger.ts`: Added `logQaEvent()`, `getQaLogs()`, `clearQaLogs()`, and `formatQaLogsAsText()` with a `500`-entry ring buffer and automatic `[REDACTED]` secret redaction.
  - `src/settings/SettingsDrawer.tsx`: Added **QA Diagnostics Log** viewer with **Copy QA Log**, **Download `.log`**, and **Clear Log** buttons.
  - `tests/milestone8.unit.test.ts`: Added unit test verifying QA logging, `[REDACTED]` redaction, and clearing.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (48 passed), and `npm run build` all verified.

## 20261215-0935 (Pacific Time) — Complete Wave 1–2 Micro-Extension Pipeline (`Shlv` / `plugin_meta.shlv`)
- **Files Touched:**
  - `docs/micro-extensions-blueprint.md`: Documented `Gettr` → `Vaultr` → `CloudZip` → `Shlv` (`plugin_meta.shlv`) architecture and Wave 1–2 micro-extensions.
  - `src/extensions/sidecarWriter.ts` (`ext.sidecar_writer`): Atomic non-destructive `.yaml` patching under `plugin_meta.<namespace>` with `qaLogger` telemetry.
  - `src/extensions/entityLinker.ts` (`ext.entity_linker`): `assignEntityGroup()` and `resolveLinkedAltFiles()`.
  - `src/extensions/textExtractor.ts` (`ext.text_extractor`): Read-only `extractReadOnlySignals()`.
  - `src/extensions/feedIngester.ts` (`ext.feed_ingester`): `ingestFeedPayload()` for RSS/Atom/JSON catalogs with `dryRun` preview.
  - `tests/milestone8.unit.test.ts`: Added end-to-end Wave 1–2 pipeline test.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (49 passed), and `npm run build` all verified.

## 20261215-0949 (Pacific Time) — `ext.diff_guard` Writer Markers, `last_updated` Map, `micrologging` & Scoped Purging
- **Files Touched:**
  - `src/extensions/diffGuard.ts`: Added `REGISTERED_WRITERS`, `formatPacificSerial()`, `assertValidWriterId()`, `stampFieldBlame()` (`last_updated.by_extension` + `@anymd:<writerId>` + `bak`), `getFieldsByWriter()`, `getFieldBlame()`, and `restoreFieldFromBak()`.
  - `src/extensions/sidecarWriter.ts`, `entityLinker.ts`, `metadataAutofill.ts`: Wired mandatory `writerId` attribution.
  - `src/utils/qaLogger.ts`, `src/settings/SettingsDrawer.tsx`: Added `ip` + `client_info` Access Logs, `Micrologging (High-Verbosity Field Trace)` toggle (default `false`), and `Purge Micrologs Only` / `Purge >7d` / `Purge All Logs` (`[LOG-PURGED]` audit).
  - `docs/micro-extensions-blueprint.md`, `tests/milestone8.unit.test.ts`: Documented and tested all contracts.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (50 passed), and `npm run build` all verified.

## 20261215-1005 (Pacific Time) — `ext.yield_calculator` FEFO Expiration Cliffs & Bakery Stress Suite
- **Files Touched:**
  - `src/extensions/diffGuard.ts`: Registered `'ext.yield_calculator'` in `REGISTERED_WRITERS`.
  - `src/extensions/yieldCalculator.ts`: Implemented `evaluateFefoYield()` with `expires_at` / `target_production_at` filtering, `expiring_soon_units`, `urgent_salvage_score` ranking, and selective `affectedIngredients` invalidation.
  - `src/testing/monolithBundles.ts` & `tests/monolithBundles.stress.test.ts`: Added "All-Eggs-Expire-Tomorrow" bakery stress test verifying `<30ms` selective re-ranking (`custard -> brioche -> meringue -> pancakes`), next-week `0` buildable units, and `.bak` rollback.
  - `package.json`: Added `test:stress` script.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:stress`, and `npm run build` all verified.

## 20261215-1022 (Pacific Time) — Write-In Alert Fields & `money_flies` Inline SVG
- **Files Touched:**
  - `src/utils/stickyPrefs.ts`: Added `FUN_ICONS_KEY`, `loadFunIconsEnabled()`, and `saveFunIconsEnabled()`.
  - `src/security/vaultPermissions.ts`, `src/security/alertQueue.ts`, `src/extensions/itCrowdPlugin.ts`: Added `write_in_subject`, `write_in_message`, `alert_banner_variant` (`tp_roll` | `chronoshrimp` | `money_flies` | `default`), `projectSidecarForClient()` redaction, and safe token interpolation.
  - `src/components/AlertBannerIcon.tsx`: Added inline SVG `money_flies` banner icon gated by `funIcons`.
  - `tests/milestone8.unit.test.ts`: Added unit tests for write-in alert interpolation, sensitive-field redaction, and `AlertBannerIcon`.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (52 passed), `npm run test:stress`, and `npm run build` all verified.

## 20261215-1029 (Pacific Time) — Standalone Windows `.exe` Packaging & Smoke Test
- **Command:** `npm run package:exe` (`scripts/package_exe.ps1` + `scripts/anymd_launcher.cs` compiled via `csc.exe` with embedded `dist/` resource; zero PyInstaller, zero fork-bombs).
- **Artifact:** `C:\Scripts\anymd\release\anyMD-win-x64.exe` (`392192` bytes).
- **Automated Smoke Test:** Verified `--headless` startup, HTTP `200` on `/` and `/api/health`, `PUT` + `GET` `If-None-Match` `304` on `/api/v1/vaults/smoke/bucket`, and clean shutdown.

## 20261215-1036 (Pacific Time) — Admin Network Controls & `--server` CLI Flags
- **Files Touched:**
  - `src/security/serverConfig.ts`: Added `DEFAULT_SERVER_CONFIG` (`127.0.0.1:4173`), `isValidBindAddress()`, `isValidPort()`, `validateServerConfig()` (non-loopback warning), and `.anymd/server.yaml` serialization.
  - `.gitignore`: Added `.anymd/`.
  - `src/settings/SettingsDrawer.tsx`: Added **Server & Network Settings** card with `bind_address`, `port`, non-loopback warning, and **Apply & Rebind Listener**.
  - `scripts/anymd_launcher.cs`: Added `--server`, `--host <ip>`, `--port <num>`, and `--minimized` CLI flags.
  - `tests/milestone8.unit.test.ts`: Added unit tests for `serverConfig.ts`.
- **Checks:** `npm run typecheck`, `npm run lint`, `npm test` (53 passed), `npm run test:stress`, `npm run package:exe`, and `--server --host 127.0.0.1 --port 4179` smoke test all verified.

## 20261215-1048 (Pacific Time) — WinExe WebView2 + Tray Host & GitHub Pages Server Linkage
- Replaced console launcher with `desktop-host/AnyMdHost.csproj` + `desktop-host/Program.cs` (`WinExe`, `PE_Subsystem=2`): borderless purple loading splash -> native `WebView2` window (`1280x840`), `NotifyIcon` tray menu (`Open UI`, `Open in Browser`, `Logs`, `Run at Startup`, `Exit`), single-instance `Mutex`, and `--server` `Ctrl+Q` detach / `Ctrl+C` stop banner.
- Added `Server Endpoint URL` (`server_url`), `Test Connection` (`/api/health`), `static-offline` fallback, and safe CORS origin support (`127.0.0.1`, `localhost`, `https://*.github.io`) in `src/security/serverConfig.ts`, `src/settings/SettingsDrawer.tsx`, and `desktop-host/Program.cs`.
- Built `release/anyMD-win-x64.exe` (`406016` bytes, `PE_Subsystem=2`) and verified GUI launch (`BrowsersDelta=0`) + `--server` CORS (`HTTP 200`, `ACAO=https://t3hkitty.github.io`).

## 20261215-1109 (Pacific Time) — Always Open in GitHub & Fork-Ready Pages URL
- Added `always_open_github` (default `true`) and configurable `github_pages_url` (default `https://t3hkitty.github.io/anymd/`, fork-ready for any `*.github.io` URL) to `src/security/serverConfig.ts` and `src/settings/SettingsDrawer.tsx`.
- Updated `desktop-host/Program.cs` (`WinExe`, `PE_Subsystem=2`) to read `.anymd/server.yaml`, launch `<github_pages_url>?server=<encodedLocalUrl>` via `OpenUrlInDefaultBrowser` (`UserChoice` `ProgId`) when `always_open_github` is enabled, and keep `NotifyIcon` tray actions (`Open UI`, `Open in Browser`, `Open from GitHub`, `Logs`, `Run at Startup`, `Exit`) responsive.
- Added `?server=` auto-link, GitHub Pages pairing splash (`FREE` badges), and `Local Sandbox (Zero-Cloud)` graduate/full-wipe controls.

## 20261215-1113 (Pacific Time) — Per-WebDAV `accepts_http_requests` & Acknowledged `rclone.conf` Import
- Created `src/security/webdavRcloneStore.ts`: INI `rclone.conf` parser (`type = webdav`), mandatory security disclosure acknowledgement gate before import, WebCrypto AES-GCM credential encryption at rest (`anymd_webdav_remotes_enc_v1`), `Purge Imported Remotes`, per-remote `accepts_http_requests` (default `false`), and `probeWebdavHeadlessHttp` (`OPTIONS` / `PROPFIND` with CORS-blocked guidance).
- Wired **WebDAV & rclone.conf Secure Import (Headless HTTP)** in `src/settings/SettingsDrawer.tsx` and added unit tests in `tests/milestone8.unit.test.ts` (`57/57` passing).

## 20261215-1132 (Pacific Time) — Clean-Slate Onboarding, LAN Testing Bundle, Sharded Local Cache & Testing Mode
- Added `src/components/CleanSlateOnboardingModal.tsx`: launch-on-refresh when `onboarding_dont_show_again !== true` and `testing_mode !== true`, `Skip (Keep Existing Local Data)`, `Don't show again`, `Export All Data (.zip)`, `Import Data / LAN Testing Bundle (.zip)`, and `Clean the Slate (Wipe All Local Data & Re-Initialize)`.
- Added `src/testing/lanTestingBundle.ts`: deterministic `anymd-lan-testing-bundle.zip` generator/importer (`server.yaml` + `db-tp-roll`, `db-chronoshrimp`, `db-yield-calculator`, `db-duct-tape-governance`, `db-redaction-alerts`).
- Added `src/testing/localCacheScaleEngine.ts` & `src/testing/TestingMenuDrawer.tsx`: mandatory local cache folder gate, extension-scoped `10k` / `1M` / `1B` / `1T` sharded DB generator with progress + Abort, faster-than-human stress runner, and `testing_mode` popup suppressor.

## 20261215-1138 (Pacific Time) — Embedded WebView2 Default, Control Center Dashboard, LAN-Only Strict Mode & Folder ACLs
- Updated `desktop-host/Program.cs`: `always_open_github` defaults to `false` (native embedded `WebView2` Control Center Dashboard on launch, `BrowsersDelta=0`); `OpenUrlInDefaultBrowser` resolves `HKCU\...\UrlAssociations\https\UserChoice` (`ProgId`) or Firefox `App Paths` with zero `UseShellExecute = true` Edge fallback.
- Created `src/components/LaunchDashboard.tsx`: Control Center Dashboard with Recent Vaults, Network & Server Mode (`Headless Server Mode`, `LAN-Only Strict Mode (No-Cloud)`), `rclone` `HTTP` checkboxes (`Blocked by LAN-Only No-Cloud Mode` badge when active), and Headless Client Folder Access & Role Locks.
- Created `src/security/folderAclPolicy.ts`: `exposed_folders`, `client_folder_locks` (`accounting_client`, `inventory_client`, `admin_client`), and `evaluateFolderAccess` (`403 Forbidden` on traversal/`..` or out-of-scope folders).

## 20261215-1143 (Pacific Time) — On-Page `Admin Login` & Direct `anymdadmin` Route
- Added `src/components/AdminLoginModal.tsx` and header **Admin Login** / **Remote Admin • Active** / **Sign Out / Lock** controls in `src/components/VaultWorkspaceLayout.tsx`.
- Added `isDirectAdminRoute` (`?admin=1`, `?mode=admin`, `#admin`, `/anymdadmin`, `/admin`) and `buildDirectAdminLink` in `src/security/serverConfig.ts`, plus **Copy Direct Admin Link** in `src/components/LaunchDashboard.tsx`.
- Updated `desktop-host/Program.cs` to `302` redirect `GET /anymdadmin` and `GET /admin` to `/?admin=1`.

## 20261215-1146 (Pacific Time) — Full Remote Admin Console & Dual-Approval Temp Staging
- Expanded `src/security/folderAclPolicy.ts` with `R`/`RW` folder permissions (`setClientFolderPermission`, `evaluateFolderMutation`) and per-folder `.yaml` schema editor + `.bak` snapshot/revert.
- Created `src/security/remoteAdminAuth.ts` (multi-admin registry with last-`creator` lockout protection, `filterAdminLogs`) and `src/extensions/extensionSandboxRunner.ts` (AST host-escape guard + dry-run + `.bak` rollback).
- Created `src/security/dualApprovalQueue.ts` (`.pending.yaml` temp staging, `403` self-approval block, second-admin approve + `.bak` commit, solo-admin `< 2` deadlock safeguard) and wired all Admin Console panels into `src/components/LaunchDashboard.tsx`.

## 20261215-1150 (Pacific Time) — Live `/api/admin/*` Endpoints in `desktop-host/Program.cs`
- Wired `/api/admin/state`, `/api/admin/pending`, `/api/admin/config|folders|folder-schema|admins|extensions`, `/api/admin/pending/{id}/approve|reject` (with `403` self-approval block), `/api/admin/logs`, `/api/admin/backup-zip`, `/anymdadmin` (`302` -> `/?admin=1`), and `/api/vault/` `..` traversal guard (`403`) into `desktop-host/Program.cs`.
- Added `VaultWorkspaceLayout` render test (`62/62` tests passing), rebuilt `release/anyMD-win-x64.exe` (`429568` bytes, `PE_Subsystem=2`), and verified live HTTP smoke tests.

## 20261215-1202 (Pacific Time) — Host-Locked First-Time Admin Setup (FTS)
- Added `InitFtsHostIdentity()` in `desktop-host/Program.cs` (auto-capturing `Environment.MachineName`, `Environment.UserName`, active IPv4 NICs + `127.0.0.1`, and persisting `.anymd/fts-host.yaml` with `admin_count = 0` on fresh launch).
- Updated `GET /api/admin/state` to gate host identity behind `IPAddress.IsLoopback` and added `POST /api/admin/fts-claim` (`403` for non-loopback, `409` if already claimed, `200` on valid local claim).
- Added `captureFtsHostIdentity` / `evaluateFtsClaim` in `src/security/remoteAdminAuth.ts` and FTS UI in `src/components/AdminLoginModal.tsx`.

## 20261215-1209 (Pacific Time) — Zero-Typing One-Click FTS & Saved Keypair Export/Import
- Added `SavedLocalKeypair`, `generateAutoOperatorKeypair`, `exportKeypairBundleJson`, and `importKeypairBundleJson` in `src/security/remoteAdminAuth.ts`.
- Updated `src/components/AdminLoginModal.tsx` to auto-fetch `/api/admin/state`, hide manual Keypair ID / PIN inputs during local FTS (`Claim First Admin on This Machine`), show remote unclaimed notice when `!claim_allowed`, and provide a **Saved Local Keypairs** dropdown + **Copy / Export Keypair Bundle** + **Import Keypair** for returning/remote admins.
- Added **Admin Setup: Claim This Host (`<os_user> @ <hostname>`)** directly inside `src/components/CleanSlateOnboardingModal.tsx`.

## 20261215-1212 (Pacific Time) — Unify Duplicate Onboarding Modals on Refresh
- Stopped `CleanSlateOnboardingModal` from auto-opening on boot/refresh in `src/components/VaultWorkspaceLayout.tsx` (`isCleanSlateOpen` defaults to `false`; opens only on explicit user click).
- Unified `Continue with Existing Data`, `Don't show again`, `Admin Setup: Claim This Host`, and `Export All Data (.zip)` / `Import Data / LAN Testing Bundle (.zip)` / `Download LAN Testing Bundle (.zip)` inside `src/components/OnboardingModal.tsx`.

## 20261215-1231 (Pacific Time) — Guided Sandbox Builder & Unassigned Vault Fix
- Created `src/testing/sandboxBuilderEngine.ts` and `src/components/SandboxBuilderModal.tsx`: 3-step guided Sandbox Builder (`Pick Extension / Plugin` -> `Review & Toggle Permissions` -> `Generate Sample DB & Inspect`) with linked presets (`tp_roll`, `chronoshrimp`, `duct_tape`, `yield_calculator`, `creator_and_it`, `vaultr`, `anyzip`, `kittlibr`), `unlinked_demo` (`0 R / 0 RW` warning + multi-frame ASCII flower-egg bunny animation / Suit Mode `403 No R/RW Privileges Assigned` fallback), and live role permission preview.
- Updated `src/components/LiveVaultWorkspace.tsx` (`Unassigned Vault (No Folder Selected)` + `+ Name / Create Vault` + `Sandbox Builder` in `VAULTS` dropdown) and `src/components/VaultWorkspaceLayout.tsx`.


---

## `20261216-1559` (Pacific Time) — `Cliffi / Shakespeare's Blotter` & `@anymd/scout` Wiring
- **Scaffolded `C:\Scripts\anymd\src\extensions\cliffi\`:**
  - `contracts.ts`: Defined `CliffiDraftSpan`, `CliffiStanzaFragment`, `CliffiDraftRecord`, `CliffiGutterDecodeRequest`, `CliffiGutterAnnotation`, `CliffiSidecarPatch`, and `CliffiExtensionState`.
  - `index.ts`: Implemented `CliffiExtension` (`init`, `enable`, `disable`, `destroy`, `captureDraft`, `extractStanzas`, `decodeGutter`, `buildSidecarPatch`, `exportSidecarYaml`) requiring an initialized `@anymd/scout` `ScoutResearcher` and delegating gutter lookups under `caller: 'cliffi'`.
- **Tests (`tests/cliffi.test.ts` & `tests/scout.test.ts`):** 6/6 tests passing (3 `@anymd/scout` + 3 `cliffi`).


---

## `20261216-1603` (Pacific Time) — Xianxia Sect Hierarchy & `@anymd/anyzip`
- **Xianxia Sect Hierarchy & ID Conventions (`C:\Scripts\anymd\src\extensions\sectRoles.ts`):**
  - Roles: `Vault Master` (`VM`), `Elder` (`ELD`), `Librarian` (`LIB`), `Disciple` (`DSC`).
  - Canonical ID format: `<PREFIX>-<YYYYMMDD-HHMM>-<NNN>` paired with Pacific Time Zettelkasten anchors.
- **Scaffolded `C:\Scripts\anymd\src\extensions\anyzip\`:**
  - `contracts.ts` & `index.ts`: `AnyZipExtension` (`inspectMagicBytes` for `PK\x03\x04` + `no_good` quarantine, `packShards` with `<25 MB` splitting and `manifest.yaml`, `SectRole` permission guard, and `plugin_meta.anyzip` YAML export).
  - `tests/anyzip.test.ts`: Added Vitest coverage for sect roles, magic-byte quarantine, and shard packing.


---

## `20261216-1608` (Pacific Time) — `CloudZip` & `AnyZip` v1 + Telemetry
- **Xianxia Sect Reference:** `Vault Master`, `Elder`, `Librarian`, `Disciple`; `sect:<role>-<slug>`; `slip-YYYYMMDD-HHMM-<realm>`.
- **`CloudZip` (`C:\Scripts\anymd\src\extensions\cloudzip\`):** Virtual remote `cloudzip://<archiveId>#<entryPath>` with lazy central-directory indexing, targeted `statRemoteEntry`/`readRemoteEntry`, `planRemoteCompaction`, and `plugin_meta.cloudzip` sidecar export.
- **`AnyZip` v1 (`C:\Scripts\anymd\src\extensions\anyzip\`):** YAML wireframe parser & validator (canvas addresses, sketch-to-color layers, cycle detection), deterministic render-rule evaluator with Maidlibs `{{slot:name|prompt}}` placeholders, `reduceCanvasWireframe`, and `plugin_meta.anyzip` sidecar export.
- **Verification:** `npm run typecheck` passed; `npx vitest run tests/scout.test.ts tests/cliffi.test.ts tests/cloudzip.test.ts tests/anyzip.test.ts` passed **9/9** tests with size-reduction and `accessTimeMs` telemetry logged.


---

## `20261216-1611` (Pacific Time) — `CloudZip` (`AnyMD`) & `AnyZip` (`Vaultr`) Verification
- **`CloudZip` (`C:\Scripts\anymd\src\extensions\cloudzip\`):** `npm run typecheck` passed; `npx vitest run tests/scout.test.ts tests/cliffi.test.ts tests/cloudzip.test.ts` passed **7/7** tests (`mount: 3300B -> 94B (saved 3206B, 97.2%), accessTimeMs=19.503ms`; `compaction: 3300B -> 420B (saved 2880B, 87.3%), accessTimeMs=0.124ms`).
- **`AnyZip` (`C:\Scripts\vaultr\extensions\anyzip\`):** `npm run build` + `npm test` passed **54/54** tests.


---

## `20261216-1611` (Pacific Time) — `AnyZip` Mandelbrot Fractal-Nesting Hook
- **Architecture:** Added `fractalDepth`, `maxFractalDepth`, `nestedRef`, `boundaryHints`, and `resolveFractalZoom()` to `C:\Scripts\anymd\src\extensions\anyzip\` (`contracts.ts`, `index.ts`).
- **Boundary Exploration:** Enables exploring edge/boundary paths (`boundaryHints`) on demand up to `maxFractalDepth` with `CYCLIC_NESTED_REF` cycle guards, avoiding runaway recursion, compute spikes, or laptop heat.
- **Verification:** `npm run typecheck` passed; `npx vitest run tests/scout.test.ts tests/cliffi.test.ts tests/cloudzip.test.ts tests/anyzip.test.ts` passed **10/10** tests (including `fractal-zoom` and `fractal-cycle-guard` telemetry).


---

## `20261216-1618` (Pacific Time) — *Winnie-the-Pooh* (`pg67098-images.epub`) Benchmark
- **Fixture (Read-Only):** `M:\code-kun\pg67098-images.epub` (`5,039,516` bytes, `.epub`).
- **Benchmarks (`tests/pooh_benchmark.test.ts`):**
  - `CloudZip` (`cloudzip://pooh-1926#...`): `mount: 16126336B -> 10632B (saved 16115704B, 99.9%), accessTimeMs=11.312ms | stat=0.063ms | read=3.972ms`; `compaction: 16126336B -> 655135B (saved 15471201B, 95.9%), accessTimeMs=0.228ms`.
  - `AnyZip`: `parse=0.192ms | validate=0.052ms | reduce: 32752B -> 400B (saved 32352B, 98.8%), accessTimeMs=0.038ms | evaluate=0.152ms | fractalZoom=0.207ms`.
  - `Cliffi` + `@anymd/scout`: `stanzas=2, capturedAtPt=20261216-1618, accessTimeMs=0.347ms` (`preservedRaw: true`).
- **Verification:** `npm run typecheck` passed; `npx vitest run tests/scout.test.ts tests/cliffi.test.ts tests/cloudzip.test.ts tests/anyzip.test.ts tests/pooh_benchmark.test.ts` passed **11/11** tests across 5 test files.


---

## `20261216-1623` (Pacific Time) — *Winnie-the-Pooh* Real Per-Entry Benchmark (Supersedes `20261216-1618` Estimates)
- **Fixture (`M:\code-kun\pg67098-images.epub`):** `diskEpubBytes=5039516B`, `totalUncompressedBytes=5174216B`, `images=4947622B` (`4947622B` compressed).
- **Telemetry (`tests/pooh_benchmark.test.ts`):**
  - `[Pooh/CloudZip] index-vs-archive`: `indexBytes=10632B` vs `totalUncompressedBytes=5174216B` (TOC/header index only) | `mount=16.577ms` | `stat=0.075ms` | `read=6.506ms`.
  - `[Pooh/CloudZip] image-prune`: `5174216B -> 72896B` (saved `5101320B`, `98.6%`), `accessTimeMs=0.41ms`.
  - `[Pooh/AnyZip] wireframe-vs-chapter`: `chapterHtmlBytes=32752B -> wireframeBytes=400B` (saved `32352B`, `98.8%`), `accessTimeMs=0.083ms` | `parse=0.509ms` | `validate=0.103ms` | `evaluate=0.251ms` | `fractalZoom=0.278ms`.
  - `[Pooh/Cliffi]`: `stanzas=2`, `capturedAtPt=20261216-1623`, `accessTimeMs=0.51ms`.


---

## `20261216-1639` (Pacific Time) — Multi-Fixture Benchmark (`multibooks.zip` & `multiformats.zip`)
- **Fixtures (Read-Only):** `M:\code-kun\multibooks.zip` and `M:\code-kun\multiformats.zip` (`tests/multi_fixture_benchmark.test.ts`, **2/2** tests passing; total 13/13 across `scout`, `cliffi`, `cloudzip`, `anyzip`, `pooh_benchmark`, `multi_fixture_benchmark`).
- **`MultiFormats` (`multiformats.zip`):** `totalUncompressedBytes=25519699B`, `CloudZip/index-vs-archive`: `indexBytes=262B` | `mount=0.256ms` | `stat=0.014ms` | `read=2.086ms`; `CloudZip/prune`: `25519699B -> 24913267B` (`saved 606432B, 2.4%`), `accessTimeMs=0.157ms`; `AnyZip/wireframe-vs-source`: `32768B -> 381B` (`98.8%`), `accessTimeMs=0.024ms`; `Cliffi`: `stanzas=2, accessTimeMs=0.227ms`.


---

## `20261216-1723` (Pacific Time) — `@anymd/scout` → `@anymd/scribe` Rename & `@anymd/intern` Contract
- **Renamed `src/extensions/scout/` → `src/extensions/scribe/`:**
  - `ScribeExtension` (`createScribeExtension`, `SCRIBE_EXTENSION_ID = '@anymd/scribe'`, `SCRIBE_WRITER_ID = '@anymd:scribe'`) is 100% offline with zero network/HTTP imports.
  - Defined `ScribeFetchRequest` ↔ `InternFetchResponse` and `validateInternResponse(req, res)` (rejects empty body, non-2xx, HTML error/challenge pages when expecting `rss`/`atom`/`json`, and invalid JSON).
- **Scaffolded `src/extensions/intern/index.ts`:**
  - `runInternFetch(req)` using Node `fetch` with `AbortController` timeout and `maxBytes` cap (zero vault write logic).
- **Verification:** `npm run typecheck` passed; `npx vitest run tests/scribe.test.ts tests/cliffi.test.ts tests/cloudzip.test.ts tests/anyzip.test.ts tests/pooh_benchmark.test.ts tests/multi_fixture_benchmark.test.ts` passed **13/13** tests across 6 test files.


---

## `20261216-1734` (Pacific Time) — Scribe Triage Workflow & `discover-ux-pack`
- **`src/extensions/scribe/triage-builder.ts`:** Implemented `buildTriagePacket()` (`HOLD_FOR_TRIAGE`, `writeLocked: true`, `detectedFileType`, deduplicated `candidateTitles`, `headerHints` domain extraction, `suspectedPaths`).
- **`tests/scribe_triage.test.ts`:** Verified `validateInternResponse()`, `buildTriagePacket()`, and `buildMissingEntryReport()` (`PROBABLY_TRASHED`, `CHECK_RECYCLE_BIN`).
- **`C:\Scripts\google-suite-lsposed\`:** Added `discover-ux-pack` (6 sub-toggles + `dscvr` RSS 2.0 / Markdown emitter) to `mods-catalog.json` and `GoogleAppMod.kt`.
- **Verification:** `npm run typecheck` passed; `npx vitest run tests/scribe.test.ts tests/scribe_triage.test.ts tests/cliffi.test.ts` passed **8/8** tests across 3 test files.


---

## `20261219-1001` (Pacific Time) — 10-Milestone Local-Only Database Upgrade (`M1`–`M10`)
- **Spec:** `docs/ANYMD_10_MILESTONES_SPEC.md`
- **Modules Built / Upgraded:**
  - `M1`: `src/core/fractalIndex.ts`, `src/core/shard_indexer.ts` (3D Morton Z-order, 2D Hilbert curve, self-similar quadtree shards, golden-ratio compaction tiers, deterministic Merkle root hashes).
  - `M2`: `src/core/searchEngine.ts` (local inverted token index, BM25-lite ranking with title boost, trigram fuzzy fallback, field/size/recency/phrase/negation filters).
  - `M3`: `src/translators/query_translator.ts`, `src/core/recordAddress.ts` (recursive-descent SQL/boolean AST compiler with `GROUP BY`/aggregates/`ORDER BY`/`LIMIT`, unified `anymd://` + `@row` + `@id` + `A1`/range addressing).
  - `M4`: `src/core/relationsAndFormulas.ts` (reverse backlink graph, FK/wikilink/cycle integrity check, INNER/LEFT hash joins, zero-`eval()` sandboxed formula evaluator).
  - `M5`: `src/core/atomicJournal.ts`, `src/core/sidecar_store.ts` (WAL redo journal, OCC checksum rejection, crash recovery replay, snapshot restore, deterministic Bloom filter).
  - `M6`: `src/security/adminEngine.ts` (declarative constraint validator, dry-run migration planner, hash-chained tamper-evident audit log with `[REDACTED]` scrubbing, Pillar V-safe vault health report).
  - `M7`: `src/core/viewPresets.ts` (5 curated starter presets, `Basic`/`Power` complexity toggle, conditional accents, validated JSON preset export/import).
  - `M8`: `src/anymd-core/extensibilityV2.ts` (capability-gated custom query operators, formula UDFs, cell formatters, error-isolated hook runner, `describeExtensions()`).
  - `M9`: `src/components/DatabasePowerBar.tsx` wired into `src/components/LiveVaultWorkspace.tsx` (calm Basic mode; expanded Power mode with SQL query, multi-field sorting, fractal shard telemetry, `anymd://` copy chip).
  - `M10`: `tests/milestones_m1_m5.test.ts`, `tests/milestones_m6_m9.test.ts`, `scripts/installers/*` (`anymd-local-server.mjs`, `install-windows.ps1`, `install-linux.sh`, `install-macos.sh`), modernized `.github/workflows/release_builds.yml`, rebuilt `release/anyMD-win-x64.exe` (`446464` bytes), and `release/SHA256SUMS.txt`.
- **Verification:** `npm run typecheck` **PASS**, `npm run lint` **PASS** (345 files), `vitest run` **88/88 PASS** (10k-record query in `13ms`), `vite build` **PASS**, `anymd-local-server.mjs` smoke test **PASS** (`200` / `nosniff` / `403` traversal block), WSL `bash -n` **PASS**.
