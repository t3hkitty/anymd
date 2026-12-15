# AnyMD Windows Heavy-Compute Worker (`anymd-win-worker`)
**Timestamp:** `2026-11-30T14:58:00-08:00`  
**License:** AGPL-3.0

The **AnyMD Windows Heavy-Compute Worker** provides native multi-core ingestion, cryptographic deduplication, and atomic archive compilation for Zettelkasten-structured digital libraries across Windows, Android (`openlib-extended-kitt`), and KOReader (`koreader-kitt-plugins`).

---

## 1. Architecture Overview

1. **Multi-Core Ingestion (`build_zettel_vault.py`)**:
   - Uses Python `concurrent.futures.ProcessPoolExecutor` to distribute cryptographic MD5 hashing, perceptual difference hashing (`dHash`), and file discovery across all host CPU cores (e.g. 20 logical threads on ASUS Zenbook).
   - Scans library roots (`M:\meow-vault`, `Z:\kittlib`), deduplicating content by binary MD5 and merging duplicate relative paths (`rel_paths`).
   - Compiles deterministic Zettelkasten sort keys (`similarity` e.g. `04a.02b`, `temporal` formatted to `-08:00` Pacific Time, and `catalog` taxonomy).
   - Formats sidecar metadata conforming strictly to Vaultr's schema (`extensions/vaultr/sidecar.ts`) and OpenLib's `SidecarFirstImporter`.

2. **Atomic Archive Packaging**:
   - Compiles `manifest/object_db.json`, `manifest/likr.yaml`, and individual `sidecars/<md5>.yaml` files into `<root>/.vaultr/zettel_sidecars.zip`.
   - Uses atomic swap (`.tmp` -> `os.replace`) to eliminate partial archive corruptions or race conditions with reading devices.

3. **Desktop Console & Integration**:
   - **`worker_cli.ts`**: Node.js/TypeScript execution bridge wrapping the Python runner with progress streaming.
   - **`dashboard_panel.tsx`**: React Kawaiian-themed desktop management widget displaying CPU worker state, indexed MD5 entity counts, and one-click build and export triggers.

---

## 2. CLI Usage

### Build Vault Archive
```bash
# Scan default M:\meow-vault
python build_zettel_vault.py M:\meow-vault

# Scan multiple roots with explicit worker count
python build_zettel_vault.py M:\meow-vault Z:\kittlib --workers 16 --output M:\meow-vault\.vaultr\zettel_sidecars.zip
```

---

## 3. Mandatory FOSS Attribution & License Compliance

In accordance with global agent guidelines and open-source license requirements, this module references, derives from, or interoperates with the following projects:

* **[KOReader](https://github.com/koreader/koreader) (AGPL-3.0)**:
  - Interoperates with KOReader plugin infrastructure and `zettel_zip.lua`. Retains full AGPL-3.0 compatibility for downstream mobile e-reader sidecar browsing.
* **[Vaultr](https://github.com/t3hkitty/vaultr) (AGPL-3.0)**:
  - Adopts Vaultr sidecar specifications (`sidecar.ts`), virtual folder schemas, and `identity_disambiguation.schema.json`.
* **[AnyMD](https://github.com/t3hkitty/anymd) (AGPL-3.0)**:
  - Native Windows backend for AnyMD database acquisitions and Zettelkasten taxonomy compiler.
* **[PyYAML](https://github.com/yaml/pyyaml) (MIT)**:
  - Used for YAML sidecar emission and parsing.
* **[ImageHash](https://github.com/JohannesBuchner/imagehash) (BSD-2-Clause)**:
  - Perceptual hash and difference hash algorithms referenced for Creator Art-Guard.
