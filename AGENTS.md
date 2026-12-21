# AnyMD Agent Rules

Read [docs/decisions.md](docs/decisions.md) before changing architecture, auth, storage, or onboarding.

## Execution
- Execute live by default (no dry-run modes or preview toggles unless requested).
- Prefer move-over-copy when archiving or reorganizing; verify before clearing staging paths.
- No Docker / containers for app hosting. Run natively via `systemd` (VPS) or local binaries.
- Never commit or print private IPs, SSH keys, tokens, or `.env` secrets.

## Verification
- Run `npm run typecheck`, `npm run lint`, `npm run build`, and relevant Python `unittest` suites.
- Verify live HTTP status codes (e.g., `200`/`401`/`403`) and UI state before declaring done.
- Keep VPS idle RAM compact (`kittzlow` is a 1 GB RAM / 1 vCPU / 20 GB SSD box).

## Code & Communication Style
- Lead with direct answers first; keep formatting compact and scannable.
- Put runnable scripts in complete fenced code blocks.
- Preserve mandatory FOSS attributions (`izoreal/OpenlibExtended` AGPL-3.0, `dteviot/WebToEpub` GPL-3.0, `lnreader/lnreader-plugins` MIT, `LagradOst/QuickNovel` GPL-3.0).
- Use `localhost` (not `127.0.0.1`) in WebAuthn Passkey instructions and browser URLs.

## Pay It Forward (For Forks & Future Maintainers)

If you fork this repo, make it your own! A few small favors help whoever picks it up next:

- **Keep the context:** Leave `AGENTS.md` and `docs/decisions.md` intact, and append your own settled choices (`YYYY-MM-DD · Decision · Why · Rejected`) so future contributors—human or tooling—know what changed and why.
- **Keep the credit:** Preserve existing `LICENSE` notices and FOSS attributions when rebranding or remixing.
- **Share back if you can:** If you fix a bug, smooth out onboarding, or find a cleaner pattern, feel free to open a PR or drop a quick note upstream—even a small fix helps the next person who forks it.
