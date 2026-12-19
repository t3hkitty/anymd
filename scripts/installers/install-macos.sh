#!/usr/bin/env bash
set -euo pipefail

# AnyMD Portable macOS Local-Only Installer
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
APP_DIR="${HOME}/Applications/AnyMD"
BIN_DIR="${HOME}/.local/bin"

if [[ ! -d "${REPO_ROOT}/dist" ]]; then
  echo "Error: dist/ not found in ${REPO_ROOT}. Run 'npm run build' first." >&2
  exit 1
fi

mkdir -p "${APP_DIR}" "${BIN_DIR}"
rm -rf "${APP_DIR}/dist"
cp -r "${REPO_ROOT}/dist" "${APP_DIR}/dist"
cp "${SCRIPT_DIR}/anymd-local-server.mjs" "${APP_DIR}/anymd-local-server.mjs"

cat > "${APP_DIR}/Launch-AnyMD.command" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
APP_DIR="${HOME}/Applications/AnyMD"
PORT="${ANYMD_PORT:-4173}"
(sleep 1 && open "http://127.0.0.1:${PORT}") &
if command -v node >/dev/null 2>&1; then
  exec node "${APP_DIR}/anymd-local-server.mjs" --host 127.0.0.1 --port "${PORT}" --dist "${APP_DIR}/dist"
elif command -v python3 >/dev/null 2>&1; then
  exec python3 -m http.server "${PORT}" --bind 127.0.0.1 --directory "${APP_DIR}/dist"
else
  echo "Error: Node.js 18+ or Python 3 is required to run AnyMD locally." >&2
  exit 1
fi
EOF
chmod +x "${APP_DIR}/Launch-AnyMD.command"
ln -sf "${APP_DIR}/Launch-AnyMD.command" "${BIN_DIR}/anymd"

echo "Installed AnyMD to ${APP_DIR}"
echo "Double-click ${APP_DIR}/Launch-AnyMD.command or run 'anymd'."
