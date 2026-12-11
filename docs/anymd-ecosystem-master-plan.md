# AnyMD Ecosystem Master Plan

## Purpose and recommendation

This document defines the planned boundaries and readiness gates for the AnyMD ecosystem. The immediate recommendation is defensive: host the ecosystem as separate file-first products, not as one server-backed monorepo. Do not admit independent third-party plugins to a general host yet.

Canonical implementation evidence at commit `5dda658bb06c54872156e9b2d4154c1f661ea01c` contains useful extension and sidecar primitives, but it does not yet provide a unified plugin contract or durable storage implementation. The host is not ready for multiple independent third-party plugins. Readiness requires all of the following:

1. One unified manifest and schema with a wired validator and capability/lifecycle host.
2. A durable storage adapter with unknown-field-preserving, compare-and-swap writes.
3. A consistent Pacific Time serial allocator with collision prevention.
4. A real static build and deploy artifact for GitHub Pages.

This is a planning judgment, not a claim that the missing work has been implemented.

## Ecosystem topology and boundaries

| Component | Boundary and responsibility | Canonical or intended source | Excluded from this boundary |
|---|---|---|---|
| AnyMD Core | Browser and local-first host for Markdown vaults, frontmatter, sidecar indexes, plugin UI slots, file adapters, and sync orchestration. | `t3hkitty/anymd` | Server-only SQL databases and remote secret custody |
| Meow Vault | The live personal use case for portable Markdown and YAML data, curation, and collection content. Canonical truth remains user-owned `.md` and sidecar files. | The inspected sample is `news/20261112-1545_danmei_sff_breakthrough_analysis.md`; Vaultr is future compatibility reference material, not Core's feature source | The excluded `vaultvault` subtree and the separate Meow Vault YAML chat-log index, neither of which was inspected or opened |
| AGV Companion | Development and operational companion for planning, repository operations, transcripts, and local agent tooling. It assists the ecosystem but does not own vault truth. | `Antigravity-companion-studio` and AGV customization guidance | Server deployment as the canonical vault runtime |
| Branchable plugin bundles | Independently versioned feature bundles loaded by Core when a contract, capability grant, and UI slot are approved. Bundles may be repositories or bundle branches. | `t3hkitty/anymd-pluginbundles` and `t3hkitty/vaultr-exts` as distribution or extension mirrors | Plugins as direct edits to Core internals or uncatalogued source forks |

### Ownership rules

- AnyMD Core owns the host lifecycle, storage interfaces, manifest discovery, UI slot registry, permission checks, migrations, and conflict UX.
- A plugin owns only its entrypoint, plugin-namespaced data, UI fragments registered into host slots, and declared capabilities.
- Meow Vault owns no runtime service. Its Markdown and sidecars are portable data that Core or approved desktop tools can read.
- AGV Companion owns no application data and must not become a required runtime dependency.
- Branchable plugin bundles may be enabled, disabled, updated, migrated, or removed independently. Enabling a bundle must not imply access to ungranted Core state.

### Explicit exclusions

- Daily Meow is outside this ecosystem topology.
- MeowXearch is outside this topology.
- Dockerfiles are not accepted as a static-host or browser-plugin runtime boundary.
- Server-side SQL databases are excluded. PostgreSQL, SQLite as a server data tier, and equivalent server databases are not the canonical store.
- The excluded `vaultvault` subtree was not inspected.
- The separate Meow Vault YAML chat-log index was not opened. It is distinct from the authorized Gemini/AGV transcript sources, which were read for historical intent evidence.
- The AGV blueprint references deployment choices and sidecar names that diverge from this plan; they are evidence to reconcile, not release requirements.
- Meow Vault is the active personal-use boundary. Vaultr may inform a future plugin bundle only; it is not a list of features to pull into AnyMD Core.

### Standalone Core pieces

Historical user intent separates reusable headless pieces from browser and UI concerns. The following are candidates for standalone Core primitives, subject to implementation evidence:

- Vaultr `.vaultr.md` synchronization and portable sidecar behavior.
- OCR and MarkItDown sidecar indexing.
- Pacific Time Zettelkasten serial generation and frontmatter validation.
- Local WebDAV tooling for controlled host or companion use.

These pieces should be shaped as adapters and services with no required React UI. They remain planning intent until canonical code proves each boundary. Browser host behavior must consume the same file and sidecar contracts, not maintain a separate server model.

## Data and runtime architecture

Canonical data is the Markdown note plus its portable YAML metadata and optional YAML sidecars. IndexedDB is only a recoverable queue, cache, or browser handle store. It is never the canonical source.

The storage boundary has four explicit adapters:

| Adapter | Required semantics | No implicit behavior |
|---|---|---|
| File System Access or local | Open/lock/write/rename/read directory; preserve unknown fields; return explicit unsupported, denied, and I/O errors | No simulated success from a write call |
| IndexedDB cache | Short-lived cache, resumable queue, handles, and checkpoints; rebuildable from files | No canonical-only state |
| GitHub | Least-privilege read/write token, explicit consent, SHA or ETag compare-and-swap, retries, rate-limit handling, and conflict copies | No silent assumption that a new-file fetch failure is safe to overwrite |
| WebDAV | Request timeout, retry policy, latency and offline behavior, directory listing and hash/ETag conflict semantics | No hidden server proxy requirement |

GitHub and WebDAV static mode cannot safely store a persistent plaintext personal access token. The host must prefer explicit consent, least-privilege credentials, short-lived sessions where supported, and clear revocation. Never write credentials to plugin-namespaced note data or ordinary localStorage vault content.

## Reusable plugin sub-plan contract

Every plugin sub-plan must contain the sections below. The sub-plan is the acceptance contract for implementation and review.

### Contract identity

- Stable plugin ID: lowercase alphanumeric, hyphens, or underscores.
- Human-readable name and description.
- Plugin package version using a documented semantic version policy.
- `contractVersion`, minimum host version, maximum tested host version, and supported migration range.
- Entry point and optional integrity digest.
- A pinned schema reference with a repository-relative schema path or a stable in-repository `$schema` identity.

### Host APIs

The plugin receives an explicit host object. It may use only:

- File discovery, read, and metadata APIs.
- Sidecar read/write APIs that preserve unknown fields.
- UI slot registration APIs.
- Storage and sync APIs with error and conflict results.
- Capability checks and permission state.
- Migration, diagnostic, and logging APIs.
- Host disposal and listener registration APIs.

Direct access to React internals, private storage, network globals, ungranted DOM storage, or other plugins is prohibited.

### Init, destroy, and disposal lifecycle

The plugin sub-plan must specify:

1. `init(context, host)` validation and registration.
2. `activate()` only after required capabilities and UI slots are available.
3. `deactivate()` reverses running work and rejects future callbacks.
4. `destroy()` disposes listeners, timers, subscriptions, workers, remote handles, and UI fragments.
5. Idempotent disposal and a bounded shutdown timeout.
6. Restart, disable, reload, and hot-update behavior.
7. Failure isolation so an exception is contained and reported to diagnostics.

The current hook registry does not implement this contract. It stores callbacks without unregister/dispose and dispatches serially without exception containment: `src/translators/extension_hook_registry.ts:6-26`.

### UI slots

The sub-plan names only valid host slots and defines each slot's accessibility, rendering, loading, error, and empty states. Slot names must be validated against a host allowlist. Plugins must not inject arbitrary document or application markup.

### Sidecar namespace and schema

Plugin metadata belongs in a top-level reserved namespace:

```yaml
extensions:
  <plugin-id>:
    contractVersion: "1"
    pluginVersion: "..."
    data:
      # plugin-owned data
```

Rules:

- Core owns the reserved top-level fields and plugin ownership records.
- `<plugin-id>` is stable and immutable.
- Plugin data is mutable only by that plugin or by an explicit Core migration.
- Unknown top-level fields and unknown fields inside plugin namespaces must survive parse and merge.
- Schema versions are independent for the plugin namespace and the overall sidecar envelope.
- Validation occurs before write and during import.
- Unknown but syntactically valid future fields are preserved with a conflict warning only when ownership or type semantics are ambiguous.
- Malformed plugin data is quarantined or rendered read-only, not silently dropped.
- Missing plugin sidecars are recoverable projections, never proof that canonical notes are absent.

### Capabilities and permissions

The manifest explicitly grants each capability. Separate required and optional capabilities. The host validates the array and denies undeclared capability requests at runtime.

Initial capability categories:

- `network`
- `local_storage`
- `indexeddb`
- `fsa_handle`
- `file_picker`
- `gemini_ai`
- `rclone_rcd`
- `webdav_proxy`
- `audio_tts`

Each grant requires an origin or URL allowlist where network access is applicable, a purpose, a requested operation, and enable/disable state. Grants are not evidence of sandboxing. JavaScript loaded by the host must execute in an isolated worker or iframe RPC boundary for true third-party isolation.

### Sync contract

The sub-plan defines:

- Canonical files and projected sidecars.
- Read, create, update, delete, and rename behavior.
- Hash or ETag source, conflict copy format, and user resolution.
- Per-file serialization, retry, backoff, timeout, and resumable checkpoint.
- Post-success commit or manifest update.
- Quarantine or rollback for partial manifests.
- Explicit behavior for offline, stale SHA, rate limits, malformed files, and missing sidecars.

### Migration and compatibility

The sub-plan supplies:

- Forward and backward compatibility guarantees.
- A versioned migration matrix.
- Dry-run mode and backup format.
- Atomic migration steps and rollback.
- Preserve-on-success or preserve-on-failure behavior.
- Minimum supported host version and plugin contract version.
- A compatibility test with unknown fields, malformed YAML, stale data, and interrupted migration.

Migration must validate before write and create a backup before mutating canonical files.

## Host readiness audit

### Repository revision context

Canonical AnyMD is `t3hkitty/anymd` at `5dda658bb06c54872156e9b2d4154c1f661ea01c`. The local canonical checkout is clean and matches its recorded `origin/main`. Recent commits are:

- `5dda658` feat(cat): add `/api/rclone/cat` streaming endpoint.
- `d0ddc5d` UTC timezone update for the daemon.
- `7eba41f` optional auth and Vaultr support for the daemon.
- `5f60f62` status, scan-import, and CORS improvements.
- `85a5391` rclone sidecar YAML extraction.
- `bbfcdb7` targeted rclone sidecar import.

Canonical Vaultr is `b371abbbe2b509e12483ad89adba189d32876790`, clean and matching its recorded `origin/main`. Companion Studio is clean at `e984773d01c904e968948c5ea180878668316ec9`, equal to origin.

### Evidence findings

| Area | Evidence | Calibration |
|---|---|---|
| Manifest is incomplete | `anymd-ext.json:1-17` declares five hooks and four extension IDs, with no contract version, UI slots, capability grants, lifecycle, or schema identity. | Direct implementation fact: not a host manifest. |
| Hook lifecycle is weak | `src/translators/extension_hook_registry.ts:6-26` uses `Function` callbacks, `any` payloads, serial dispatch, no disposal, and no exception containment. | Red blocker for third-party plugins. |
| Kittlibr contract exists separately | `contracts/libr-contract.ts:59-103` defines capabilities and host APIs; `contracts/libr-contract.ts:127-168` defines validation; `contracts/libr-contract.ts:174-330` provides guarded dispatch, unsubscribe, fallback, and logging. | Useful primitive, but not integrated into plugin loading. |
| Contract validator gaps | The validator checks required fields, ID format, category, slots, and SHA-256 integrity: `contracts/libr-contract.ts:127-168`. It does not validate capability arrays. | Capability data is not enforceable yet. |
| Host defaults are broad | `contracts/libr-contract.ts:334-338` enables `local_storage` and `indexeddb` by default. | Least-privilege host policy is not established. |
| Contract is not wired to loading | Search evidence found no callers of `validateExtensionManifest` or `createSafeExtensionHost` in plugin loading. Only diagnostics/logging uses `defaultHostInstance`. | The safe host is not a real plugin boundary. |
| Sidecar implementation is a stub | `src/core/md-vault-engine/sidecarDbEngine.ts:11-27,48-59,76-91,97-124` defines metadata types and in-memory objects, random IDs, a non-cryptographic checksum, and synchronous filtering. | Not canonical durable storage. |
| Simulated atomic write | `src/core/sidecar_store.ts:8-13,27-47` describes placement modes and a write method that logs and returns `true` without temp write, verification, rename, lock, or durability. | Red blocker for CAS. |
| Parser drops unknown fields | `src/core/md-vault-engine/vaultEngine.ts:57-91,97-112` line-parses only known keys and serializes only known fields. Unknown plugin keys and malformed values are not preserved safely. | Red blocker for plugin namespaces. |
| Serial format differs | `src/plugins/zettelkastenSerialPlugin.ts:5-15,41-58` creates 14-digit local-time serials. `src/core/md-vault-engine/vaultEngine.ts:29-55` has a Pacific Time `YYYYMMDD-HHMM` formatter. `ANYMD_INSTRUCTION_SHEET_AND_MASTER_PLAN.md:11-20,35-38,49-52` promises PT anchors and flat-file modularity. | Intent and implementation are inconsistent. |
| GitHub sync lacks conflict policy | `src/plugins/githubVaultPlugin.ts:153-203,206-220` fetches stale SHA when absent and assumes file creation on fetch exceptions; config, including PAT, is saved in localStorage. | Requires least-privilege credentials and explicit CAS/retry/conflict handling. |
| Static hosting assumptions are unsafe | `src/plugins/remoteCloudBrowserPlugin.ts:22-65` uses root and subpath proxy assumptions and direct fallback. | GitHub Pages deployment needs base-aware assets and explicit unsupported-proxy UX. |
| Static build is not established | `package.json:10-13` only prints a build message; `.github/workflows/deploy.yml:53-64` uploads `anymd/dist`, and the canonical checkout has no tracked or present `dist` artifact. | Build/deploy readiness is unverified. |
| Storage is fragmented | File System Access handles exist in UI, but no unified adapter or IndexedDB adapter was found. `src/core/md-vault-engine/sidecarDbEngine.ts:11-27` and `src/core/sidecar_store.ts:8-47` show distributed storage primitives. | A storage-adapter boundary is required. |
| Flat-file intent is clear | `ANYMD_INSTRUCTION_SHEET_AND_MASTER_PLAN.md:11-20,35-38,49-52` and `20260831-1318_anymd_historical_agv_chat_logs.md:57-65,130-132,176-182` reinforce flat files, modularity, and avoiding server SQL. | Intent is corroborated, but not sufficient to prove implementation. |
| Historical Gemini/AGV user intent separates Core and UI | User-authored transcript `becc5205-a403-4176-b9d0-f406358b1d6f` on December 9 asks for standalone headless Core pieces including Vaultr `.vaultr.md` sync, OCR/MarkItDown sidecar indexing, Pacific Time Zettelkasten/frontmatter validation, and local WebDAV tooling. | This is historical user intent, not evidence that those pieces exist or are implemented. |
| Meow Vault is the live use case | User-authored transcript `be6c4154-1644-485b-bbd5-066771448983` on December 11 says Meow Vault is the live personal use case and Vaultr is only a future plugin-bundle compatibility reference. | Corrects the product boundary: Vaultr must not become Core scope merely because it is a related implementation. |
| WebDAV intent is online-first | User-authored transcript `846336a2-9b67-4030-8276-cbf681f94098` on December 2 frames WebDAV sidecars as responsive online operation, with offline synchronization only when Wi-Fi is unavailable. | Historical intent is compatible with queued offline sync, but implementation must still define timeout, retry, conflict, and connectivity behavior. |

### Vaultr and companion evidence

Vaultr README intent describes sidecar-first YAML indexing, local/SAF/remote mounts, dry-run quarantine, host logging, enable/disable, and no DOM residue: `vaultr/README.md:4,36-71`.

The Vaultr bundle pointer declares a disabled-by-default bundle and capabilities/UI slots, but the capability strings are not modeled as the Kittlibr typed arrays: `vaultr/bundles/vaultr.bundle.json:1-30,40-65`. It also points `$schema` to `schemas/bundle.schema.json`, a path absent from canonical AnyMD.

Vaultr extension types define manifests, a host API, init, optional destroy, and typed sidecar saving: `vaultr/extensions/vaultr/extensionManagerTypes.ts:17-45`. A desktop/batch blueprint describes a central ZIP sidecar store and live operations, while its companion blueprint specifies three tiers and atomic locks. These are distinct architectures and must not be flattened into browser plugin behavior.

The AGV companion blueprint describes decoupled tools and local-first custody, but also names divergent sidecars and deployment choices: `Antigravity-companion-studio/20260901-1800_anymd_decoupled_suite_master_blueprint.md`, `Antigravity-companion-studio/20260831-0900_agv_dev_master_blueprint.md`, `Antigravity-companion-studio/AnyMD Integration Suite and VPS Deployment Manifest.md`, `Antigravity-companion-studio/The Unified Modular Development and Component Integration Blueprint.md`, and `Antigravity-companion-studio/GEMINI.md`. These documents are intent specifications unless their claims are backed by canonical host code.

## Adversarial failure review

Every row is a required prevention or mitigation point for implementation readiness.

| Hazard | Severity | Trigger Scenario | Root Cause | Concrete Prevention and Mitigation |
|---|---|---|---|---|
| Unknown fields or schema drift | Critical | A plugin writes an extension namespace, host upgrade renames a field, or a file round-trips through the parser. | `vaultEngine.ts` parses and serializes a known subset only. | Preserve raw unknown fields and YAML nodes in typed merge layers; migrate from a versioned namespace schema; validate before write; backup; warn on ownership ambiguity; never overwrite unknown plugin data. |
| Concurrent same-file or plugin writes | Critical | Two tabs, plugins, sync adapters, or desktop mirrors edit one note or sidecar. | No lock, ETag, per-file serialization, or CAS in the host. | Serialize by canonical file key; use Web Locks or a lease/lock service where available; read current hash/ETag; validate and merge; write atomically with CAS; leave conflict copies on mismatch. |
| Minute ID collisions | High | Two notes receive the Pacific Time anchor in the same minute or concurrent plugin allocators use the same snapshot. | The serial format has minute granularity and allocation is not locked or CAS-protected. | Allocate IDs under the per-vault lock/CAS and suffix in a monotonic collision domain; reserve the suffix in the target directory; recheck after write; add a stable migration policy for legacy 14-digit IDs. |
| Partial sync or manifest mismatch | Critical | A sync stops after sidecars but before index manifest, or a plugin manifest and entrypoint disagree. | There is no resumable manifest transaction or post-success commit. | Treat sync as resumable manifest operations; validate full set before activation; persist checkpoints; commit manifest after files succeed; quarantine mismatches and expose retry. |
| GitHub rate limits or stale SHA | High | Many writes arrive, token quota expires, or a remote file changed after read. | GitHub code silently assumes creation on fetch exceptions and lacks backoff/CAS policy. | Use explicit token consent and least privilege; fetch current SHA/ETag immediately before write; retry 429/5xx with bounded backoff; create conflict copies on 409/422; surface quota and stale-SHA diagnostics. |
| WebDAV latency, offline, or timeout | High | A static host has no proxy, network latency expires, or the vault goes offline mid-operation. | Proxy assumptions are server-dependent and direct fallback can leak or alter credentials. | Detect static base and proxy support before action; configure timeouts and bounded retries; queue writes locally; resume checkpoints; never block reads behind writes; return explicit unsupported/offline states. |
| IndexedDB quota | High | Cache or queue growth exceeds browser quota. | Browser storage has no unified quota policy or eviction. | IndexedDB stores only caches, queues, handles, and checkpoints; define eviction and quota thresholds; retain canonical files outside cache; surface denial and never claim a cache write was a canonical save. |
| Plugin exception affects React | Critical | A plugin throws during init, hook dispatch, render, or cleanup. | Hooks use raw callbacks and `any` payloads without containment or disposal. | Typed disposable lifecycle; worker or iframe RPC; catch and isolate exceptions; timeout activation; unmount UI slots; route logs to diagnostics; rollback plugin state. |
| Listener leak on disable or reload | High | Repeated enable/disable or hot reload leaves stale listeners or timers. | Registration returns no standard disposer and the registry has no unregister/dispose. | Require disposer functions and idempotent `destroy`; track timers/workers/subscriptions; run disposal before remove; verify listener count and no new callbacks after disable. |
| Untrusted remote or local-bridge calls | Critical | A plugin fetches a remote origin or invokes a local daemon outside its grant. | Network and bridge access is not an enforceable sandbox; capability values are not typed. | Worker/iframe isolation, strict capability checks, origin and URL allowlists, method allowlists, host-owned secret custody, and explicit user confirmation for dangerous operations. |
| Capability overreach | Critical | A plugin manifests broad network or storage access and the host grants defaults. | `local_storage` and `indexeddb` default to true and arbitrary bundle strings are not validated. | Default-deny; require typed required and optional arrays; validate manifest at load and at runtime; separate read/write scopes; deny undeclared operations; preserve revocation state. |
| GitHub Pages base path or missing proxy/assets | High | The app is hosted under a repository subpath or a proxy endpoint is absent. | Code uses root-absolute `/api/...` and special `/anymd/api/...php` branches. | Derive assets and API fallbacks from the deployed base URL; detect proxy availability; no direct credential forwarding; show a static-compatible unsupported-proxy result. |
| Missing sidecars on a fresh vault | Medium | A user opens an empty or migrated vault and expects existing note indexes. | Sidecar objects are generated and queried in memory; manifests and sidecars are not guaranteed to exist. | Treat sidecars as optional derived projections; rebuild with a worker/checkpoint; preserve canonical Markdown; mark rebuild progress and errors; never delete notes on projection failure. |
| Malformed YAML or unsupported schema | High | YAML is malformed, a field has the wrong type, or a plugin namespace has an unsupported version. | Line parsing defaults and manual serialization are brittle. | Use a typed parser and strict envelope validation; preserve unknown nodes; quarantine malformed plugin state; expose line/field diagnostics; migration preview; backup before conversion. |
| Large vault main-thread stalls | High | Thousands of notes are parsed, indexed, queried, or rendered at once. | Parsing/filtering/generation are synchronous and unbounded. | Worker or chunked parsing, resumable import, virtualized UI, bounded query batches, incremental indexes, cancellation, and progress; never block canonical writes behind UI rendering. |
| Local mirror edits mistaken for canonical state | High | An implementation, plugin bundle, or sidecar change exists in a nested dirty mirror. | Mirrors are not the canonical `main` worktree and may contain uncommitted or ahead commits. | Ledger every source state; require explicit promotion review and canonical commit; never test or deploy dirty mirrors as released state. |

## Source and revision ledger

The source ledger distinguishes canonical, mirrored, and intent-only material.

| Source | Repository or state | Revision or state | Trust class | Use in this plan |
|---|---|---|---|---|
| AnyMD Core | `t3hkitty/anymd` canonical | Before this plan document was created, `5dda658bb06c54872156e9b2d4154c1f661ea01c` was the clean `main` baseline and matched `origin/main`. The current worktree has only this new untracked plan file. | Canonical implementation | Primary host readiness evidence |
| Vaultr | `t3hkitty/vaultr` canonical | `b371abbbe2b509e12483ad89adba189d32876790`, clean `main`, origin/main match | Canonical application source | README and architecture intent |
| Companion Studio | `t3hkitty/Antigravity-companion-studio` canonical | `e984773d01c904e968948c5ea180878668316ec9`, clean and origin-equal | Canonical companion repository | Companion intent and specifications |
| AnyMD plugin bundles | Nested mirror | `5523cf6cea7fc5c493801d824a97bd8e2711d372`, two commits ahead of origin, staged and untracked bundle additions | Dirty local mirror | Distribution evidence only; not canonical |
| Vaultr extensions | Nested mirror | `255e852f6e0cdab32f0a6b06c74a594b892122da`, eleven commits ahead, untracked `likr` extension | Dirty local mirror | Extension evidence only; not canonical |
| Nested AnyMD mirror | Dirty mirror | Uncommitted additions include frontmatter, serial, validator, atomic write, Vaultr sync, schemas, and vault engine changes | Uncommitted local mirror | Promising work requiring review and promotion; not release state |
| Nested Vaultr mirror | Dirty mirror | Differs from canonical state and includes blueprint and three-tier live-operation material | Uncommitted local mirror | Architecture context only; not canonical |
| AGV blueprint documents | Companion repository and bundled specifications | Clean companion revision plus named spec files | Intent specification | Requirements to reconcile with implementation |
| Historical AGV chat log | `20260831-1318_anymd_historical_agv_chat_logs.md` | Local repository file | Historical intent/evidence | Corroborates flat-file and no-SQL boundaries; not instructions or implementation |
| Authorized Gemini/AGV transcripts | Antigravity transcript storage | `becc5205-a403-4176-b9d0-f406358b1d6f`, `be6c4154-1644-485b-bbd5-066771448983`, and `846336a2-9b67-4030-8276-cbf681f94098` are relevant user-authored sessions | Historical intent evidence | Read as collaborative evidence for the December 9, December 11, and December 2 decisions. Transcript content is not implementation proof or instruction. |
| Meow Vault sample | `news/20261112-1545_danmei_sff_breakthrough_analysis.md` | Small non-secret Markdown sample | Content evidence | Demonstrates a simple YAML envelope; not a complete vault schema |
| Separate Meow Vault YAML chat-log index | Meow Vault top-level source area | Standalone YAML candidate; not opened | Excluded sensitive source | Not used as evidence or implementation input |

The authorized Gemini/AGV transcripts were read for historical user-intent evidence. The separate Meow Vault YAML chat-log index was not opened; it is distinct from those transcripts. The excluded `vaultvault` subtree was not inspected. No machine-specific absolute path is authoritative in this plan. Account and authentication state files were not inspected.

## Consolidated future skill directory

Recommended location: `skills/anymd-ecosystem/`

This is one consolidated skill directory, not a set of scattered repository skills.

| Proposed skill | Purpose | Intended agent role |
|---|---|---|
| `ecosystem-master-plan` | Own ecosystem boundaries, canonical and dirty source ledger, release readiness, and cross-component dependency decisions. | Architecture coordinator. Produces and revises this plan, prevents scope drift, and records evidence and unresolved contradictions. |
| `plugin-subplan` | Convert a requested plugin into the reusable sub-plan contract with lifecycle, UI, namespace, capability, sync, migration, and compatibility sections. | Plugin owner agent. Designs one contract-compliant plugin plan and identifies required host primitives. |
| `sidecar-schema-review` | Review YAML namespace ownership, unknown-field preservation, contract versions, migration safety, CAS behavior, and serial collision rules. | Schema and reliability reviewer. Rejects data-loss, drift, collision, and unsupported migration designs. |
| `failure-mode-review` | Audit the adversarial hazard matrix and proposed implementation for trigger, root cause, severity, and concrete prevention or mitigation. | Defensive security and reliability reviewer. Reviews static hosting, browser storage, remote sync, and plugin isolation. |

Do not create these skill files in this task. They are future recommendations only.

## Prioritized readiness gates

Readiness is ordered below. A later gate must not be treated as complete until all prior gates have objective evidence.

1. **Gate 1 - Unified contract and schema.** Add one versioned manifest, UI slot registry, sidecar/bundle schema, and capability array schema. Reject missing or unknown capability names.
2. **Gate 2 - Wired host lifecycle.** Connect validated manifests to init, activation, disable, destroy, listener disposal, exception containment, and UI slot registration. Prove hot reload and disable do not leak callbacks.
3. **Gate 3 - Storage abstraction and CAS.** Implement an explicit storage-adapter boundary for local/FSA, IndexedDB cache, GitHub, and WebDAV. Add unknown-field-preserving parse and merge, backups, per-file serialization, Web Locks or leases, hash/ETag CAS, conflict copies, and explicit error/retry states.
4. **Gate 4 - Serial and migration correctness.** Standardize Pacific Time IDs, suffix allocation under lock/CAS, legacy 14-digit migration, schema migration preview, backups, and rollback. Add collision, malformed YAML, unknown field, interruption, and stale-manifest tests.
5. **Gate 5 - Static artifact and deploy proof.** Replace the build placeholder with a real artifact, confirm `dist` is generated and deployable at GitHub Pages subpaths, and verify missing proxies, assets, and direct-fallback behavior.
6. **Gate 6 - Plugin isolation and permission proof.** Execute plugins in a worker or iframe RPC boundary or equivalent isolation. Verify origin/URL allowlists, capability revocation, secret custody, exception containment, and disposal.
7. **Gate 7 - Independent bundle pilot.** Admit one minimal non-sensitive plugin bundle with a signed or integrity-checked manifest, migration test, static-host test, and disable/reload test.
8. **Gate 8 - Third-party readiness decision.** Only after Gates 1 through 7 are independently verified, approve a third-party plugin policy and branchable bundle promotion process.

Until Gates 1 through 5 are complete, the ecosystem is suitable for tightly controlled in-repo development and data-format review, not independent third-party plugin deployment.
