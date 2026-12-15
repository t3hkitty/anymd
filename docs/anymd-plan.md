# anyMD Product-Completion Blueprint (Milestones 6–8)

This blueprint defines the remaining sequential milestones for `anymd` (`C:\Scripts\anymd`), with copy-pasteable **Agent Prompts** for each milestone. Every agent prompt requires reading `docs/plan-scratchpad.md` before starting and appending completion notes with a `YYYYMMDD-HHMM` (Pacific Time) timestamp when finished.

---

## Milestone 6: Core Hardening, Conflict Safety & Static/Live Parity

### Scope (Completed `20261214-1340`)
- [x] **Nullish Guards:** Add defensive nullish guards across core views and parsers.
- [x] **Nested-Safe YAML Round-Trip:** Upgrade `src/utils/yamlFrontmatterParser.ts` to preserve all unknown keys and nested objects on every read/write round-trip.
- [x] **Non-Destructive Conflict Diff & Resolution UI:** Wire conflict detection, dual-version preservation, diff viewer, and explicit user resolution into `src/sync/SyncStatusIndicator.tsx` and `src/sync/conflictStore.ts`.
- [x] **Sticky Settings, FAQ & Changelog Modals:** Persist user settings reliably (`src/utils/stickyPrefs.ts`) and surface accessible FAQ and changelog modals (`src/components/AccessibleInfoModals.tsx`).
- [x] **WCAG 2.2 AA Focus & Contrast Audit:** Ensure visible focus rings and compliant contrast across the Kawaiian theme (`src/index.css`).
- [x] **Static/Live Parity:** Replace the placeholder `build` script in `package.json` with `vite build`, add `typecheck` and `lint` scripts, verify `.nojekyll` (`vite.config.ts` `ensure-nojekyll`) and relative `./` asset paths, and ensure graceful offline/static fallback (`src/utils/offlineBridge.ts`).
- [x] **Code-Kun Guardrails & Legacy Reconciliation:** Reconcile legacy `meow-vault` defaults to `anymd-local`, enforce zero credentials/secrets (`redactSensitiveYamlKeys`), and enforce zero banned terms (`local-first`, `KawaiiNeko`) via `scripts/check_guardrails.mjs`.

### Copy-Paste Agent Prompt (Milestone 6)
```text
Read `docs/plan-scratchpad.md` first to load all locked-in decisions and baseline gaps.

Implement Milestone 6 (Core Hardening, Conflict Safety & Static/Live Parity):
1. Add nullish guards across core views and parsers.
2. Upgrade `src/utils/yamlFrontmatterParser.ts` so read/write round-trips strictly preserve unknown keys and nested YAML objects.
3. Implement non-destructive sync conflict handling: preserve both local and remote versions, surface a diff UI, and require explicit user resolution wired to `src/sync/SyncStatusIndicator.tsx` and sync engines.
4. Ensure sticky settings persistence and add accessible FAQ and changelog modals.
5. Audit and fix WCAG 2.2 AA focus rings and contrast across the Kawaiian palette.
6. Update `package.json` with real `build` (`vite build`), `typecheck`, and `lint` scripts; verify `docs/.nojekyll` and relative `./` paths; ensure graceful offline/static fallback when local bridges are absent.

Run `npm run typecheck`, `npm run lint`, and `npm run build` to verify zero errors.
Append your completion summary and `YYYYMMDD-HHMM` (Pacific Time) timestamp to `docs/plan-scratchpad.md`.
```

---

## Milestone 7: Extension Host & AnyZip Docking Contract

### Scope (Completed `20261214-1356`)
- [x] **Formalize `anymd-ext.json` & YAML Manifest Schema:** Define and validate `anymd-ext.json` (`schema/anymd-ext.schema.json`, `src/anymd-core/extensionManifest.ts`) alongside the `code-kun` YAML manifest contract.
- [x] **`.anymdz` Container Alignment:** Align the `AnyZip` docking contract (`src/anymd-core/anyzipDock.ts`) with the `.anymdz` plain-text ZIP-compatible container and `static-offline` fallback.
- [x] **Lifecycle Hooks & Clean Teardown:** Implement `init(hostApi)` and `destroy()` lifecycle hooks with clean resource/listener teardown in `src/anymd-core/AnymdHooks.ts` (`AnymdExtensionHost`), preserving the 5 registered hooks (`onFileDiscovered`, `onSidecarWrite`, `onShardCompact`, `onQueryTranslate`, `onCloudSync`).
- [x] **Sidecar Namespace Isolation:** Enforce `plugin_meta.<namespace>` isolation in `.yaml` sidecars (`src/anymd-core/pluginMetaStore.ts`) so upcoming plugins like `AnyZip` can store metadata without colliding with core or other plugins.

### Copy-Paste Agent Prompt (Milestone 7)
```text
Read `docs/plan-scratchpad.md` first to load all locked-in decisions and Milestone 6 completion notes.

Implement Milestone 7 (Extension Host & AnyZip Docking Contract):
1. Formalize the `anymd-ext.json` JSON schema and add manifest validation.
2. Implement `init(hostApi)` and `destroy()` lifecycle hooks with clean teardown in `src/anymd-core/AnymdHooks.ts` (or `ExtensionHost`).
3. Enforce `plugin_meta.<namespace>` sidecar isolation in the YAML frontmatter layer, ready for `AnyZip` and future plugins.

Run `npm run typecheck`, `npm run lint`, and `npm run build` to verify zero errors.
Append your completion summary and `YYYYMMDD-HHMM` (Pacific Time) timestamp to `docs/plan-scratchpad.md`.
```

---

## Milestone 8: Automated Testing Gate

### Scope (Completed `20261214-1402`)
- [x] **Repair `npm test` Runner:** Fix `package.json` `test` script (`vitest run`) and run the Vitest suite cleanly.
- [x] **Unit Tests:** Add unit tests (`tests/milestone8.unit.test.ts`) for YAML frontmatter round-trips (preserving unknown and nested keys, plus `plugin_meta.<namespace>`), `YYYYMMDD-HHMM` Pacific Time calendar/DST validation + `-001`/`-002` collision suffixing, Pillar V `asset_stem` rendition immunity, manifest validation, and `init`/`destroy` hook teardown.
- [x] **Integration Tests:** Add integration tests (`tests/milestone8.integration.test.ts`) for mocked GitHub, WebDAV, and IndexedDB sync, verifying non-destructive conflict preservation and `static-offline` fallback.

### Copy-Paste Agent Prompt (Milestone 8)
```text
Read `docs/plan-scratchpad.md` first to load all locked-in decisions and Milestone 7 completion notes.

Implement Milestone 8 (Automated Testing Gate):
1. Repair `npm test` in `package.json` so it runs the test suite cleanly.
2. Add unit tests for YAML frontmatter round-trips (unknown keys, nested objects, `plugin_meta.<namespace>`) and `YYYYMMDD-HHMM` Zettelkasten IDs.
3. Add integration tests for mocked GitHub, WebDAV, and IndexedDB sync, verifying non-destructive conflict preservation.

Run `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build` and confirm all pass.
Append your completion summary and `YYYYMMDD-HHMM` (Pacific Time) timestamp to `docs/plan-scratchpad.md`.
```

---

## Batched Human-Only Action Gate

All human-only verification steps are batched here at the end of the roadmap:

1. **Live Hot-Reload Verification:**
   - **Windows Desktop:** Run `npm run dev` (auto-spawns `rclone rcd` on `:5572` with `/rclone-rc` proxy) and verify core views, Visual-Preview Onboarding (Spreadsheet default, miniature wireframes, **Vaultr** & **AnyZip** pre-installed checkboxes + **Kittlibr** downloadable module, Direct to Settings), **LiveVaultWorkspace** (zero mock seed data, live local/`rclone` `operations/list` files, mounted **Vaultr** & **AnyZip** tabs), **4-state accessible indexing badge**, **rclone Host & Added Servers**, **Open Folder Chooser** / **Open Cache Folder Chooser** / **Pick Files (`.md` / `.yaml`)**, sticky settings, FAQ/changelog modals, and the Conflict Diff UI.
   - **Android Physical Device (OnePlus 11 `a6768371`):** Forward local bridge port with `adb -s a6768371 reverse tcp:8080 tcp:8080` and verify live sync/bridge behavior.
2. **GitHub Pages Static Deployment Check:**
   - Confirm `docs/` static build loads with relative `./` assets, `docs/.nojekyll` is respected, and the app falls back gracefully when local bridges (`/api/webdav-proxy`, `anymd_daemon`) are offline.
3. **Final Visual & Accessibility Sign-Off:**
   - Spot-check Kawaiian theme contrast, keyboard focus rings (WCAG 2.2 AA), and conflict resolution modal UX.

## Standalone Windows `.exe` Packaging
- **Build Command:** `npm run package:exe`
- **Output Artifact:** `release/anyMD-win-x64.exe`
