# UI Audit & Missing Hooks Report (Fresh Audit — 2026-12-23)

Generated directly against `t3hkitty/anymd` (`src/anymd-core/AnymdHooks.ts`, `src/anymd-core/moduleRegistry.ts`, `src/settings/`, `src/components/`, `src/plugins/`, `src/core/`, and `scripts/`).

---

## 1. Hook Registries & Lifecycle Wiring

| Hook / Component | Location | Pre-Cleanup Status | Action Taken |
| :--- | :--- | :--- | :--- |
| `AnymdHookRegistry` | `src/anymd-core/AnymdHooks.ts` | Only `trigger()` (sync), no per-callback `try/catch`, missing `onPreBake` / `onDocumentSaved` | Added per-listener error isolation (`lastErrors`), `triggerAsync()`, `listRegisteredHooks()`, and `'onPreBake' \| 'onDocumentSaved'` event names |
| `ExtensionHookRegistry` | `src/translators/extension_hook_registry.ts` | Duplicate standalone registry unconnected to `AnymdHookRegistry` | Bridged to wrap `AnymdHookRegistryClass` (default singleton `AnymdHookRegistry`) so both APIs share one registry |
| `onFileDiscovered` | `src/utils/localFilePicker.ts` | Defined in manifest, never triggered after folder scan | Wired `AnymdHookRegistry.trigger('onFileDiscovered', ...)` after file reads and directory scans |
| `onSidecarWrite` | `src/core/sidecar_store.ts`, `src/components/PretentiousBujoWorkspace.tsx`, `src/extensions/atomicFlatFile.ts` | Defined in manifest, never triggered on write | Wired on `SidecarStore.atomicWriteSidecar`, Bujo save, and `atomicUpsertVaultFile` / `atomicBulkCommit` |
| `onNoteCreated` | `src/components/PretentiousBujoWorkspace.tsx` | Declared in `HookEventName`, never emitted | Wired on Bujo page creation and `writr` journal note creation |
| `onCloudSync` | `src/utils/offlineBridge.ts` | Defined in manifest, never triggered in `syncJournalFolderViaRcloneRc` | Wired inside `syncJournalFolderViaRcloneRc` (reports `remote`, `direction`, `ok`) |
| `onShardCompact` / `onQueryTranslate` | `src/anymd-core/extensionManifest.ts` | Declared for extensions; no runtime emission in core UI yet | Kept intact in `REGISTERED_LIFECYCLE_HOOKS` for manifest compatibility |
| `onSidecarExport` / `onPreBake` | `src/extensions/scrollScript.ts` | `onSidecarExport` declared, never emitted | Emitted by `bakeScrollScriptDocument` before/after baking ScrollScript output |
| `monetizerHook.ts` (`onCrmGiftUrlGenerated`) | `src/plugins/monetizerHook.ts` | Side-effect module never imported anywhere in `src/` | Documented as opt-in only; kept decoupled from core runtime |

---

## 2. Module Registry & Lazy-Loading Audit

| Area | Finding | Resolution |
| :--- | :--- | :--- |
| Registry path mismatch | Canonical registry lives at `src/anymd-core/moduleRegistry.ts` (`src/settings/moduleRegistry.ts` did not exist) | Extended `src/anymd-core/moduleRegistry.ts` with `locked`, `category`, `lazy`, and 5 packs (`writr-core`, `excalidraw-board`, `rnote-bridge`, `runner-queue`, `flying-carpet-qa`); added barrel re-export at `src/settings/moduleRegistry.ts` |
| Eager workspace imports | `PretentiousBujoWorkspace` was statically imported in `src/components/LiveVaultWorkspace.tsx` and `src/components/VaultWorkspaceLayout.tsx` | Converted to `React.lazy()` + `<Suspense>` so initial bundle stays lean |
| Reactive module toggles | `LiveVaultWorkspace.tsx` read `loadModuleStates()` inline without subscribing to `anymd:prefs-updated` | Added `useEffect` listener for `anymd:prefs-updated` so toggling modules in `SettingsDrawer` immediately updates tabs and lazy mounts |
| Zero-cost disabled packs | Optional creative/runner/worldbuilding tools had no lazy pack boundary | All optional packs live under `src/extensions/` and load exclusively via dynamic `import()` inside `React.lazy()` |

---

## 3. Canvas Separation (Excalidraw vs. Rnote)

- **Legacy coupling found:** `src/plugins/themeEnginePlugin.ts` (`plugin-pretentious-leather-journal`) previously described Excalidraw as a *"sketching/drawing board"*.
- **Fix applied:** Re-scoped the description and architecture strictly:
  - **Excalidraw Layout Board (`src/extensions/excalidrawBoard.tsx`):** Optional client-side layout & diagramming board (MS Publisher counter — flyers, page mockups, plot boards, structured shapes/frames/arrows/text). **Zero freehand/stylus drawing-input hooks.**
  - **Rnote Bridge (`src/extensions/rnoteBridge.tsx`):** Optional freehand/ink sketching bridge backed by `rnote-cli` and `scripts/rnote_save_as_sticker.mjs`. Exports `.rnote` → `.svg`/`.pdf` (docs) and `.png`/`.jpg` (pages/selections), auto-saving a companion `.svg`/`.pdf` beside each `.rnote`.

---

## 4. Write-Path Atomic `.bak` Snapshot + `.tmp` Rename Audit

| Write Path | Pre-Cleanup Behavior | Hardened Behavior |
| :--- | :--- | :--- |
| `scripts/rnote_save_as_sticker.mjs` | Direct `fs.writeFileSync` / `fs.copyFileSync` | Routed all writes/copies through `scripts/atomic_fs.mjs` (`writeFileAtomicWithBak` / `copyFileAtomicWithBak`) with `.bak` + `.tmp` rename |
| `vault-webhook-server.cjs` | Direct `fs.writeFile` / `fs.appendFile` | Atomic `.bak` snapshot + `.tmp` write + `fs.rename` (for append, reads existing, saves `.bak`, writes combined `.tmp`, renames) |
| `src/plugins/geminiSparkPlugin.ts` | Generated MCP server used `fs.writeFileSync(target, ...)` | Generated server now snapshots existing file to `.bak`, writes `.tmp`, and `fs.renameSync` |
| `src/core/sidecar_engine.py` | Atomic `os.replace`, no `.bak` snapshot | Creates atomic `.bak` snapshot (`shutil.copyfileobj` → temp → `os.replace`) before replacing target |
| `src/daemon/anymd_daemon.py` | Atomic `os.replace`, no `.bak` snapshot | Creates atomic `.bak` snapshot before `os.replace`; exposes `/api/runner/*` on-demand endpoints |
| `src/core/sidecar_store.ts` | WAL `stagePut` without `.bak` record | Stages `${sidecarPath}.bak` with prior content before writing updated sidecar and emits `onSidecarWrite` |
| `src/extensions/atomicFlatFile.ts` | New browser FSA + virtual vault writer | Enforces `.bak` snapshot + `.tmp` write/rename (FSA handle), `localStorage` mirror, manual `/snap`, and pre-commit `atomicBulkCommit` |
| `src/components/PretentiousBujoWorkspace.tsx` | Direct `upsertVaultFiles` without `.bak` | Routes page + sidecar saves through `atomicUpsertVaultFile` and emits `onNoteCreated` / `onSidecarWrite` |

---

## 5. `--dry-run` & External CDN Audit

- **Removed live `--dry-run` CLI toggle:**
  - `src/plugins/rsyncEngine.ts`: `generateRsyncCommand()` no longer appends `--dry-run`.
  - `src/components/RsyncSyncModal.tsx`: removed the `Dry Run (--dry-run)` checkbox from the UI.
- **Test-locked legacy APIs left untouched:** `src/security/adminEngine.ts`, `src/extensions/feedIngester.ts`, and `src/core/md-vault-engine/vaultEngine.ts` retain their existing optional `dryRun` parameters solely to preserve compatibility with `tests/milestone8.unit.test.ts` and `tests/milestones_m6_m9.test.ts`. No new code adds `--dry-run` flags or preview-only toggles.
- **Zero external CDNs verified:** `rg` across `index.html`, `src/`, and `public/` found zero `fonts.googleapis.com`, `fonts.gstatic.com`, `unpkg.com`, `jsdelivr`, or `cdnjs` references. Phase 4 editor surface (`src/extensions/editorSurface.ts` + `editorSurface.css`) uses pure CSS/SVG and local font stacks / optional local `.woff2`/`.ttf` file loading via `FontFace`.
