#!/usr/bin/env bash
set -euo pipefail

# AnyMD Portable Linux Local-Only Installer
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
INSTALL_DIR="${HOME}/.local/share/anymd"
BIN_DIR="${HOME}/.local/bin"
DESKTOP_DIR="${HOME}/.local/share/applications"

if [[ ! -d "${REPO_ROOT}/dist" ]]; then
  echo "Error: dist/ not found in ${REPO_ROOT}. Run 'npm run build' first." >&2
  exit 1
fi

mkdir -p "${INSTALL_DIR}" "${BIN_DIR}" "${DESKTOP_DIR}"
rm -rf "${INSTALL_DIR}/dist"
cp -r "${REPO_ROOT}/dist" "${INSTALL_DIR}/dist"
cp "${SCRIPT_DIR}/anymd-local-server.mjs" "${INSTALL_DIR}/anymd-local-server.mjs"

cat > "${BIN_DIR}/anymd" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
APP_DIR="${HOME}/.local/share/anymd"
PORT="${ANYMD_PORT:-4173}"
if command -v node >/dev/null 2>&1; then
  exec node "${APP_DIR}/anymd-local-server.mjs" --host 127.0.0.1 --port "${PORT}" --dist "${APP_DIR}/dist"
elif command -v python3 >/dev/null 2>&1; then
  exec python3 -m http.server "${PORT}" --bind 127.0.0.1 --directory "${APP_DIR}/dist"
else
  echo "Error: Node.js 18+ or Python 3 is required to run AnyMD locally." >&2
  exit 1
fi
EOF
chmod +x "${BIN_DIR}/anymd"

cat > "${DESKTOP_DIR}/anymd.desktop" <<EOF
[Desktop Entry]
Name=AnyMD (Local-Only)
Comment=Secure Local-Only Flat-File Markdown/YAML Database
Exec=${BIN_DIR}/anymd
Terminal=false
Type=Application
Categories=Office;Database;Utility;
EOF

echo "Installed AnyMD to ${INSTALL_DIR}"
echo "Launch command: ${BIN_DIR}/anymd (http://127.0.0.1:4173)"
