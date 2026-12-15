# Micro-Extensions Blueprint (`Gettr` → `Vaultr` → `CloudZip` → `Shlv`)

## Architecture & Isolation Rules
- **Registry Contract:** Modular micro-extensions live under `src/extensions/` and communicate via `plugin_meta.<namespace>` (`plugin_meta.gettr`, `plugin_meta.vaultr`, `plugin_meta.cloudzip`, `plugin_meta.shlv`, `plugin_meta.metadata_autofill`).
- **Non-Destructive Round-Trips:** All writes go through `ext.sidecar_writer`, preserving unknown YAML keys, user-edited fields, and sibling `plugin_meta` namespaces.
- **Shared Sidecar Bucket Contract:** Updates to `.yaml` sidecars flow into `compileVolumeSidecarBucket` (`anymd/sidecar_bucket`) for sub-10ms local reads by `Gettr`, `Vaultr`, `CloudZip`, and `Shlv`.

## Wave 1 — Core Sidecar & Entity Plumbing
- **`ext.sidecar_writer`** (`src/extensions/sidecarWriter.ts`): Atomic, non-destructive `.yaml` sidecar read/patch/write under `plugin_meta.<namespace>`.
- **`ext.entity_linker`** (`src/extensions/entityLinker.ts`): Assigns and resolves `entity_group_id` and `linked_alt_files` across `.epub`, `.md`, `.yaml`, and multi-edition assets.

## Wave 2 — Extraction, Ingestion & Autofill
- **`ext.text_extractor`** (`src/extensions/textExtractor.ts`): Read-only extractor pulling clean text snippets, Markdown frontmatter, EPUB OPF/DC XML metadata, and structured filename tokens.
- **`ext.feed_ingester`** (`src/extensions/feedIngester.ts`): Normalizes RSS/Atom/catalog/local acquisition exports into candidate sidecar records with `dryRun` preview support (`Gettr` and `Shlv` compatible).
- **`ext.metadata_autofill`** (`src/extensions/metadataAutofill.ts`): Combines signals from `ext.text_extractor` and `ext.feed_ingester` into `title`, `author`, `series`, `series_index`, `tags`, `isbn`, `published_at`, and `source_url`, defaulting strictly to `fillMissingOnly: true` and recording provenance under `plugin_meta.metadata_autofill`.

## Mandatory Writer Attribution (`ext.diff_guard`) & `last_updated` Footer
- Every sidecar write/patch requires a registered `writerId` (`@anymd:<writerId>`); unregistered writes are rejected and logged.
- Top-level YAML fields remain clean native values while `last_updated` stores `at`, `by`, `by_extension` (`<extensionId>: "<YYYYMMDD-HHMM>"`), and `fields` (`written_by`, `marker`, `updated_at`, `bak`, `sensitive`).
- Access Logs capture `ip` + `client_info`; `micrologging` defaults to `false` and supports scoped purging (`purgeMicrologsOnly`, `purgeLogsBefore`, `purgeAllLogsWithAudit`).

## `ext.yield_calculator` (FEFO Expiration-Window Filtering)
- Evaluates lot-level `expires_at` (`YYYYMMDD-HHMM`) against `target_production_at` (`YYYYMMDD-HHMM`), excluding expired lots, computing `expiring_soon_units`, and ranking eligible recipes by `urgent_salvage_score`.

## Write-In Alert Fields & `AlertBannerIcon`
- `AlertSubscriptionRule` supports `write_in_subject`, `write_in_message`, and `alert_banner_variant` (`tp_roll`, `chronoshrimp`, `money_flies`, `default`) with `projectSidecarForClient()` redacting `salary`, `ssn`, `bank_routing`, and `alert_email`.
