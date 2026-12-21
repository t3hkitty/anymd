# (=^･ω･^=) AnyMD / Kittlibr: Words Are Magic Edition

```text
  /\_/\  
 ( ='.'= ) KITTLIBR: WORDS ARE MAGIC EDITION
 (")_(")  Pure Markdown Architecture • FOSS Archival Preservation • Kawaiianism v3.1
 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾 🐾
```

> *The decentralized metadata resolution, indexing, and vault pipeline for curated e-book libraries and open archival contribution.*

---

## 🌸 About This Project & Relationship to Full Edition
**Kittlibr (Words Are Magic Edition)** is a community-oriented, stripped-down public release of a larger personal reading, writing, and cognitive indexing system. Its primary mission is to **promote reading and writing**, lower barriers to personal library management, and facilitate open archival indexing.

> [!NOTE]
> 🐾 **Replication & Scaling Up to Full Edition:**
> This repository contains the complete lite contribution architecture. By pairing **Google Antigravity (AGV)** with this repository and the master prompt instructions below, you can expand this lite edition back up toward the full personalized edition (complete with advanced webnovel continuous MTL translation, local Tasker webhooks, and automated multi-vault WebDAV replication).

---

## 🤖 AI Token Contribution Statement
**This dataset, metadata structure, and associated tooling were generated, refined, and organized utilizing AI assistant tokens as a personal contribution to the world's most complete directory of written artifacts.** 

Every structured schema, parsing script, and mapping index represents an effort to bring clarity, discoverability, and accessibility to open-source archival preservation under FOSS/MIT licensing guidelines.

---

## 🐾 Release Artifacts & Downloads (EXE & APK)

Pre-built binaries are generated via the integrated GitHub Actions CI/CD pipeline and local build scripts:

| Platform | Target Artifact | Build Script / Source | Release Artifact Location |
| --- | --- | --- | --- |
| **Windows 64-bit EXE** | `OpenlibExtended.exe` | `build_exe.py` (PyInstaller) | [GitHub Actions Artifacts](https://github.com/t3hkitty/anymd/actions) |
| **Android APK** | `kittlibr_v1.0.11_release.apk` | Gradle Native (`assembleRelease`) | [GitHub Actions Artifacts](https://github.com/t3hkitty/anymd/actions) / GDrive |

---

## 🛠️ Build Instructions

### 1. Building Windows Executable (`OpenlibExtended.exe`)
Prerequisites: Python 3.11+, PyInstaller

```powershell
# Install PyInstaller
pip install pyinstaller

# Run standalone compiler
python build_exe.py
# Outputs: dist/OpenlibExtended.exe
```

### 2. Building Native Android APK (`kittlibr_v*.apk`)
Prerequisites: JDK 17, Android SDK (API 34)

```bash
# Set execute permissions
chmod +x gradlew

# Assemble Release APK (outputs to app/build/outputs/apk/release/)
./gradlew assembleRelease

# Optional: Run automated Google Drive sync task
./gradlew copyApkToDrive
```

### 3. Automated GitHub Actions Workflow
Every push to `main` triggers `.github/workflows/release_builds.yml` which automatically compiles both the Windows one-file executable and the release APK, publishing them directly as downloadable workflow run artifacts.

---

## 🐾 Full-Edition AGV Replication Prompt

Use the following prompt in **Google Antigravity (AGV)** to bootstrap and expand this repository into the full multi-engine edition:

```markdown
# Antigravity (AGV) Master Workspace Directive: Kittlibr Words Are Magic Full Edition

## 1. Unified SQLite Master Architecture (Z:\kittlib\metadata.db)
Hydrate and link all 9 master tables:
* books: stem, title, author, extension, primary_tag, major_category (Fiction/Non-Fiction), pristine_status (pristine/broken/ai_identified/index_only), description, cover_path, md_path.
* rss_feeds & rss_entries: Offline-first stream caching.
* custom_lists: Custom curation groupings and stems.
* acquisition_queue: Web serials, NovelUpdates, FanFicFare queue.
* reading_lists: TBR, In Progress, Read, DNF progress tracking.
* taste_profile: Google Play Books Thumbs Up super-liked scoring.
* master_zettelkasten_index: Pacific Time anchors (YYYYMMDD-HHMM) with FIFO serials.
* torrent_file_mapping: TorBox / torrent dump indexing.
* directory_profiles: Heuristic author/genre classifier.

## 2. Reading Engine & Contrast Themes
* Dynamic RGB extraction with WCAG-compliant contrast modes (Solar Sunlight #FFF8DC/#281E0A, Night, High Contrast).

## 3. Automation & Sidecar Watchers
* Calibre CLI sync hooks, YAML frontmatter sidecar generator, and universal seedbox watcher.
```

---

## 🏛️ Master Architecture & SQLite Vault (`Z:\kittlib\metadata.db`)

### Unified Table Definitions

```sql
-- 1. Vault Catalog & Books
CREATE TABLE IF NOT EXISTS books (
    stem TEXT PRIMARY KEY,
    title TEXT,
    author TEXT,
    extension TEXT,
    primary_tag TEXT,
    major_category TEXT CHECK(major_category IN ('Fiction', 'Non-Fiction')) DEFAULT 'Fiction',
    pristine_status TEXT CHECK(pristine_status IN ('pristine', 'broken', 'ai_identified', 'index_only')) DEFAULT 'pristine',
    description TEXT,
    cover_path TEXT,
    md_path TEXT
);

-- 2. Offline-First Stream & RSS Cache
CREATE TABLE IF NOT EXISTS rss_feeds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    feed_url TEXT UNIQUE NOT NULL,
    title TEXT,
    site_url TEXT,
    category TEXT,
    last_fetched TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS rss_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    feed_id INTEGER,
    entry_id TEXT UNIQUE,
    title TEXT,
    link TEXT,
    author TEXT,
    content TEXT,
    published_date TIMESTAMP,
    is_read INTEGER DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(feed_id) REFERENCES rss_feeds(id) ON DELETE CASCADE
);

-- 3. Custom Curation Lists
CREATE TABLE IF NOT EXISTS custom_lists (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    list_name TEXT NOT NULL,
    stem TEXT NOT NULL,
    curation_notes TEXT,
    added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(stem) REFERENCES books(stem) ON DELETE CASCADE
);

-- 4. Acquisition Queue (Raw links, NovelUpdates, FanFicFare)
CREATE TABLE IF NOT EXISTS acquisition_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    target_url TEXT UNIQUE NOT NULL,
    source_type TEXT CHECK(source_type IN ('novelupdates', 'fanficfare', 'direct_url', 'rss', 'manual')) DEFAULT 'manual',
    status TEXT CHECK(status IN ('pending', 'downloading', 'completed', 'failed')) DEFAULT 'pending',
    notes TEXT,
    added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 5. Reading Status & Progress Lists
CREATE TABLE IF NOT EXISTS reading_lists (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    stem TEXT NOT NULL,
    status TEXT CHECK(status IN ('tbr', 'in_progress', 'read', 'dnf')) DEFAULT 'tbr',
    progress_percentage REAL DEFAULT 0.0,
    current_chapter TEXT,
    last_read_date TIMESTAMP,
    FOREIGN KEY(stem) REFERENCES books(stem) ON DELETE CASCADE
);

-- 6. Taste Profile Preferences (Super-liked & Thumbs Up)
CREATE TABLE IF NOT EXISTS taste_profile (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    stem TEXT,
    title TEXT,
    author TEXT,
    source_platform TEXT DEFAULT 'google_play_books',
    rating_type TEXT CHECK(rating_type IN ('thumbs_up', 'super_liked', 'favorite')) DEFAULT 'thumbs_up',
    genre_tags TEXT,
    captured_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(stem) REFERENCES books(stem) ON DELETE SET NULL
);

-- 7. Master Zettelkasten Temporal Index
CREATE TABLE IF NOT EXISTS master_zettelkasten_index (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    zettel_id TEXT UNIQUE NOT NULL,
    temporal_anchor TEXT NOT NULL,
    title TEXT NOT NULL,
    category TEXT,
    file_path TEXT,
    yaml_sidecar_path TEXT,
    content_hash TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 8. Torrent File Mapping & Contribution Engine
CREATE TABLE IF NOT EXISTS torrent_file_mapping (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    torrent_hash TEXT NOT NULL,
    file_path TEXT NOT NULL,
    file_size INTEGER,
    extracted_title TEXT,
    extracted_author TEXT,
    confidence_score REAL,
    matched_genre TEXT,
    status TEXT DEFAULT 'indexed',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 9. Directory Profiler & Heuristic Classifier
CREATE TABLE IF NOT EXISTS directory_profiles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    file_path TEXT UNIQUE NOT NULL,
    filename TEXT,
    inferred_author TEXT,
    inferred_title TEXT,
    detected_genre TEXT,
    file_size_mb REAL,
    status TEXT DEFAULT 'unprocessed'
);
```

---

## 🐾 Cat Paw Sign-off & Community Guarantee
Every line of code and schema is permissive, FOSS/MIT licensed, and intended to keep words, stories, and wisdom decentralized and accessible.

```text
       _                        
       \`*-.                    
        )  _`-.                 
       .  : `. .                
       : _   '  \               
       ; *` _.   `*-._          
       `-.-'          `-.       
         ;       `       `.     
         :.       .        \    
         . \  .   :   .-'   .   
         '  `+.;  ;  '      :   
         :  '  |    ;       ;-. 
         ; '   : :`-:     _.`* ;
      .*' /  .*' ; .*`- +'  `*' 
      `*-*   `*-*  `*-*'        
   🐾 🐾 🐾 WORDS ARE MAGIC 🐾 🐾 🐾
```

## 📄 License
Distributed under the MIT License. See `LICENSE` for more information.


---

## Deployment & Setup Guide (Local `.exe`/`.dmg`, WSL2, Self-Hosted VPS, GitHub Pages)

Choose the setup that matches where your vault lives. No Docker is required for any mode.

| Mode | Best For | Default URL | Tunnel Needed? |
| :--- | :--- | :--- | :--- |
| **Local Windows (`.exe`)** | Fast desktop UI + local vault folders | Native WebView2 window or `http://localhost:4173` | No |
| **Local macOS (`.dmg` / `.command`)** | Portable Mac app/server | `http://localhost:4173` | No |
| **WSL2 (Ubuntu on Windows)** | Linux CLI workflow + Windows browser | `http://localhost:4173` | No (WSL2 auto-forwards `localhost`) |
| **Self-Hosted VPS (Debian/Ubuntu)** | Always-on canary + remote monitoring | `http://localhost:4173` & `http://127.0.0.1:4190` | Yes (SSH tunnel or Tailscale/Caddy HTTPS) |
| **GitHub Pages (Fork)** | Zero-backend static browser app | `https://<you>.github.io/anymd/` | No |

### 1. Local Windows (`.exe`)
```powershell
powershell -ExecutionPolicy Bypass -File scripts\installers\install-windows.ps1
```
- Verifies SHA-256 against `release/SHA256SUMS.txt`, installs `anyMD-win-x64.exe` into `%LOCALAPPDATA%\AnyMD`, and adds a Start Menu shortcut.
- For loopback server mode: `"$env:LOCALAPPDATA\AnyMD\anyMD-win-x64.exe" --server --host 127.0.0.1 --port 4173` → open **`http://localhost:4173`**.

### 2. Local macOS (`.dmg` / `.command`)
```bash
bash scripts/installers/install-macos.sh
```
- Installs the portable local-only server to `~/Applications/AnyMD` and creates `Launch-AnyMD.command` + `~/.local/bin/anymd`.
- Double-click `Launch-AnyMD.command` (or run `anymd`) → open **`http://localhost:4173`**. *(On Gatekeeper prompts for downloaded `.dmg`/`.command` bundles: right-click → Open.)*

### 3. WSL2 (Ubuntu on Windows)
```bash
bash scripts/installers/install-linux.sh
~/.local/bin/anymd
```
- Binds strictly to `127.0.0.1:4173` (override with `ANYMD_PORT=4180`).
- Because WSL2 auto-forwards `localhost`, open **`http://localhost:4173`** directly from your Windows browser — no SSH tunnel required.

### 4. Self-Hosted VPS (Bare-Metal, No Docker)
```bash
scp -r scripts/vps-canary <your-vps-alias>:/tmp/anymd-vps
ssh <your-vps-alias> 'sudo bash /tmp/anymd-vps/install.sh'
```
- Customize `/etc/default/kittzlow-dashboard` (`KITZ_SSH_ALIAS`, `KITZ_DEFAULT_PORTS`, `KITZ_WATCH_UNITS`, `KITZ_MOUNTS`, optional `KITZ_AUTH_TOKEN`).
- Tunnel from your laptop:
  ```bash
  ssh -N -L 4173:127.0.0.1:4173 -L 4190:127.0.0.1:4190 <your-vps-alias>
  ```
- Open **`http://localhost:4173`** for the AnyMD Canary *(use `localhost`, not `127.0.0.1`, so WebAuthn Passkeys work)* and **`http://127.0.0.1:4190`** for the VPS monitor dashboard.

### 5. GitHub Pages (Fork — Zero Backend)
1. Fork `t3hkitty/anymd` on GitHub.
2. Enable **Settings → Pages → Source: GitHub Actions**.
3. Open `https://<you>.github.io/anymd/` — AnyMD auto-detects `*.github.io` and defaults to **Direct Folder (FSA / SAF)** and **GitHub Vault Link** (hiding VPS-only prompts).

## Authentication Architecture (Auth-Adapter Boundary)

AnyMD keeps authentication strictly decoupled from vault storage, indexing, and sync. Core `.md` and `.yaml` files carry no auth logic—authentication lives behind a single adapter boundary so personal setups stay zero-bloat while enterprise teams can swap in their own identity provider later.

| Mode | Target Audience | Identity Provider | Storage / Enforcement |
| :--- | :--- | :--- | :--- |
| **Static / Local** | GitHub Pages fork, desktop Direct Folder | None (client-only) | OS filesystem permissions / browser sandbox |
| **Personal Self-Hosted** | Solo VPS (`kittzlow` / `kittzy`) | Built-in WebAuthn Passkeys (`python3-fido2`) + `keypair_pin` fallback | `.anymd/devices.yaml` (`0600`, atomic writes) |
| **Enterprise / Team** *(Future)* | Orgs & multi-user deployments | External SSO (Okta, Entra ID / AD, OIDC, SAML) | Identity-aware reverse proxy in front of AnyMD |

### Personal Mode (Default — Built-In)
- **WebAuthn / FIDO2 Passkeys:** Per-device keypairs via `python3-fido2` (`rpId="localhost"` for SSH tunnels, or an HTTPS domain via `ANYMD_RP_ID` / `ANYMD_ORIGIN` for public or Tailscale Serve access).
- **Mobile & Headless Fallback:** `keypair_pin` (`PBKDF2-HMAC-SHA256`) for CLI automation and de-Googled Android browsers without Credential Manager.
- **Per-Device Lifecycle:** Enforced in `.anymd/devices.yaml` with `credential_id`, `public_key`, `sign_count`, `role` (`viewer | editor | admin`), Pacific Time `created_pt`, and instant session purge on `revoked: true`.
- **No Reusable Secrets in URLs:** Single-use 60s challenges, SHA-256 hashed 5-minute pairing codes, and `HttpOnly; SameSite=Strict` session cookies.

### Enterprise SSO Boundary (Not Built In — Proxy-Ready)
AnyMD intentionally **does not** bundle SAML, OIDC, LDAP, or SCIM clients. Organizations requiring centralized SSO, Windows domain permissions, or automated offboarding should place an identity-aware proxy in front of AnyMD:
- **Supported Pattern:** Terminate auth at a reverse proxy (e.g., `oauth2-proxy`, Authentik, Caddy, or Cloudflare Access) connected to Okta, Entra ID, or Google Workspace.
- **Integration Seam:** Keep AnyMD bound to loopback (`127.0.0.1:4173`) and configure the auth adapter (`ANYMD_AUTH_MODE=proxy`, future) to trust a signed identity/role header from the proxy instead of checking `.anymd/devices.yaml`.
- **Clean Ownership:** Platform/IT teams manage SSO policies, MFA, and group-to-role mapping in their existing IdP without modifying AnyMD's core codebase or vault format.

## The $22/Year 1 GB VPS Story (Headless Streaming, Lighter Than Jellyfin)

**AnyMD**'s headless VPS setup started with a simple goal: **HTTP-only, streaming-capable access from anywhere in a browser**, backed by `rclone`/WebDAV mounts�without the RAM footprint, transcoding overhead, or database bloat of Jellyfin or Nextcloud.

RackNerd's smallest promo box on the [RackNerd VPS Specials page](https://www.racknerd.com/specials/) (**1 GB KVM VPS � $21.99/year**: 1 vCPU core, 1 GB RAM, 20 GB SSD, 3 TB monthly transfer, 1 Gbps port) handles it easily. Instead of hoarding raw media on the VPS, `rclone` mounts your cloud storage on demand, the indexer leaves only tiny `.yaml` sidecars on local disk, and `/api/vault/payload` streams files directly to the browser with HTTP `Range` (`206`) support.

> **Browser auth note:** WebAuthn Passkeys work on `http://localhost` and HTTPS (e.g., Tailscale Serve). Over plain remote HTTP, sign in with the PIN session cookie flow.

### SSH Getting Started (Ubuntu / Debian, No Docker)

1. **SSH in and install `rclone` + `fuse3`:**

```bash
ssh root@YOUR_VPS_IP
apt update && apt install -y rclone fuse3
sed -i 's/#user_allow_other/user_allow_other/' /etc/fuse.conf
```

2. **Configure your WebDAV remote and mount it:**

```bash
rclone config          # add your WebDAV remote (e.g. koofr, filejump)
mkdir -p /mnt/remote
rclone mount yourremote: /mnt/remote --allow-other --vfs-cache-mode writes --vfs-cache-max-size 1G --daemon
```

3. **Run the AnyMD bare-metal installer:**

```bash
bash scripts/vps-canary/install.sh
```

## Gratitude

Beyond formal licenses and attributions: thank you—from a coder on a tight budget—to **Linus Torvalds** and the pioneers of modern free and open-source software who proved that sharing knowledge beats locking it behind impossible license fees.

Without that "sharing is caring, pay it forward" foundation, the modern computing landscape—including the runtimes, libraries, Linux servers, and even the AI tools like Google Antigravity, Gemini, and NotebookLM that helped build **AnyMD**—wouldn't be within reach of independent builders.

### Origin Story

**AnyMD** started from a simple question asked while staring at Zettlr: *"If Markdown is so capable, why do we have Firebase fees and SQL databases everywhere?"* Building a text-based database utility is a classic rite of passage for new developers—and this one was completed by **t3hkitty** alongside a small stack of Gemini-powered helpers (Google Antigravity, Gemini, and NotebookLM). Next stop: a game engine, and eventually a Linux-based OS. Thanks again, Linus.

## Pay It Forward (For Forks & Future Maintainers)

If you fork this repo, make it your own! A few small favors help whoever picks it up next:

- **Keep the context:** Leave `AGENTS.md` and `docs/decisions.md` intact, and append your own settled choices (`YYYY-MM-DD · Decision · Why · Rejected`) so future contributors—human or tooling—know what changed and why.
- **Keep the credit:** Preserve existing `LICENSE` notices and FOSS attributions when rebranding or remixing.
- **Share back if you can:** If you fix a bug, smooth out onboarding, or find a cleaner pattern, feel free to open a PR or drop a quick note upstream—even a small fix helps the next person who forks it.

### Mandatory FOSS Attributions
- **`izoreal/OpenlibExtended` (AGPL-3.0)** — derivative license & full source availability retained.
- **`dteviot/WebToEpub` (GPL-3.0)** — DOM parser selector profiles (`plugin/js/parsers/`).
- **`lnreader/lnreader-plugins` (MIT)** — plugin manifest & JS scraper bridge interfaces.
- **`LagradOst/QuickNovel` (GPL-3.0)** — provider retry / EPUB packaging patterns.
