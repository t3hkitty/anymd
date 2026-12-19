# AnyMD 10-Milestone Database Upgrade Specification

**Date:** `20261219` (Pacific Time)
**Goal:** Evolve **AnyMD** into a faster, safer, strictly local-only flat-file Markdown/YAML database inspired by the strongest features and top user requests across SQL/SQLite, Spreadsheets (Excel/Sheets/Airtable), MS Access, and Oracle — using **fractal math**, **improved extensibility**, and **calm, non-overwhelming progressive customization**.

---

## Summary Matrix

| Milestone | Module(s) | Inspiration (SQL / Sheets / Access / Oracle) | Core Innovation |
| :--- | :--- | :--- | :--- |
| **M1** | `src/core/fractalIndex.ts`, `src/core/shard_indexer.ts` | Oracle partitioning, SQLite B-tree/R-tree locality | 3D Morton Z-order keys, 2D Hilbert curve clustering, self-similar quadtree shard splitting, golden-ratio compaction tiers, deterministic Merkle root hashes |
| **M2** | `src/core/searchEngine.ts` | SQLite FTS5, Oracle Text, Excel instant filter | Inverted token index, BM25-lite relevance with title boost, trigram fuzzy typo fallback, field/size/recency/negation/phrase filters |
| **M3** | `src/translators/query_translator.ts`, `src/core/recordAddress.ts` | SQL `SELECT/WHERE/GROUP BY/ORDER BY/LIMIT`, MS Access bookmarks, Spreadsheet `A1` ranges | Recursive-descent AST query compiler + unified `anymd://vault/path#id@field`, `@row:N`, `@id:...`, `C3`, `B2:D10` addressing |
| **M4** | `src/core/relationsAndFormulas.ts` | MS Access relationships/FKs, SQL `JOIN`, Spreadsheet formulas | Reverse `[[wikilink]]`/FK backlink graph, orphan/cycle checker, INNER/LEFT hash joins, zero-`eval()` sandboxed formula evaluator |
| **M5** | `src/core/atomicJournal.ts`, `src/core/sidecar_store.ts` | SQLite WAL, Oracle redo/flashback, Excel AutoRecover | Write-Ahead Delta Journal (`BEGIN/PUT/DELETE/COMMIT/ROLLBACK`), OCC checksum conflict rejection, crash recovery replay, snapshot restore, deterministic Bloom filter |
| **M6** | `src/security/adminEngine.ts` | Oracle Enterprise Manager / RBAC, MS Access validation rules, SQLite `CHECK`/`UNIQUE` | Declarative field constraint validator, dry-run batch migration planner, hash-chained tamper-evident audit log with secret scrubbing, Pillar V-safe vault health report |
| **M7** | `src/core/viewPresets.ts` | Airtable Views, Excel Filter Views & Conditional Formatting | 5 curated built-in presets, `Basic` vs `Power` complexity toggle, conditional accent rules, validated JSON preset export/import |
| **M8** | `src/anymd-core/extensibilityV2.ts` | SQLite loadable UDFs, Oracle packages, Excel add-ins | Capability-gated custom query operators, formula UDFs, cell formatters, error-isolated hook runner with timing metrics, `describeExtensions()` |
| **M9** | `src/components/DatabasePowerBar.tsx`, `src/components/LiveVaultWorkspace.tsx` | Progressive disclosure UX | Calm Kawaiian obsidian-violet bar keeping Basic mode uncluttered; Power mode expands SQL/filter bar, multi-field sorting, fractal shard telemetry, and `anymd://` URI copy chip |
| **M10** | `tests/milestones_*.test.ts`, `scripts/installers/*`, `.github/workflows/release_builds.yml`, `release/anyMD-win-x64.exe` | Cross-platform portability & integrity | Comprehensive tests + 10k-row benchmark, Windows `.exe` rebuild, Linux/macOS/Windows local-only installers, SHA-256 checksums, modernized CI release pipeline |

---

## Fractal Math Foundations (M1)

1. **3D Morton (Z-Order) Interleaving:** Interleaves 10-bit normalized `(mtimeBucket, tagBucket, sizeBucket)` coordinates into a 30-bit integer key preserving multi-dimensional proximity.
2. **2D Hilbert Space-Filling Curve:** Maps `(mtimeBucket, tagBucket)` onto a continuous 1D ordering without diagonal jumps, maximizing shard cache locality during linear scans.
3. **Self-Similar Quadtree Shards:** Leaf shards recursively subdivide once record count exceeds `splitThreshold`, storing deterministic **Merkle hashes** at every internal node so diffing two snapshots skips unchanged subtrees completely.
4. **Box-Counting Dimension Estimate:** Reports `D = log(N_occupied) / log(2^depth)` to surface clustering skew in the Power Bar.
5. **Golden-Ratio Compaction Tiers:** Tier thresholds grow by $\phi \approx 1.618034$ (`64, 104, 168, 272, ...`) to avoid sudden cliff rebalances.

---

## Security & Local-Only Guarantees

- **Zero `eval()` / `new Function()`:** Both SQL query translation and spreadsheet formula evaluation use strict recursive-descent parsers.
- **Prototype-Pollution Defense:** Rejects `__proto__`, `constructor`, and `prototype` keys across query fields, formula lookups, record addresses, migrations, and constraint checks.
- **Path-Traversal Defense:** Rejects `..` and null bytes in `recordAddress.ts`, `SidecarStore`, and `anymd-local-server.mjs`.
- **Tamper-Evident Logs & WAL:** Both `TamperEvidentAuditLog` and `AtomicWalStore` chain every entry hash against its predecessor and scrub secrets with `[REDACTED]`.
- **Loopback-Only Portable Server:** `anymd-local-server.mjs` defaults to `127.0.0.1` with strict CSP, `nosniff`, `SAMEORIGIN`, and `no-referrer` headers.

---

## Cross-Platform Installers

- **Windows:** `release/anyMD-win-x64.exe` + `scripts/installers/install-windows.ps1` (verifies `release/SHA256SUMS.txt` and installs to `%LOCALAPPDATA%\AnyMD`).
- **Linux:** `scripts/installers/install-linux.sh` + `scripts/installers/anymd-local-server.mjs` (installs to `~/.local/share/anymd` with `~/.local/bin/anymd` and `.desktop` launcher).
- **macOS:** `scripts/installers/install-macos.sh` + `scripts/installers/anymd-local-server.mjs` (installs to `~/Applications/AnyMD` with `Launch-AnyMD.command`).
- **Android:** Capacitor build via `.github/workflows/release_builds.yml` (`android/gradlew assembleDebug`).
