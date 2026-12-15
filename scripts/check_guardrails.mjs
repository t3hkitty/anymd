import fs from 'node:fs';
import path from 'node:path';

const SCAN_ROOTS = ['index.html', 'public', 'src', 'docs'];
const TEXT_EXTS = new Set(['.ts', '.tsx', '.js', '.mjs', '.html', '.css', '.json', '.webmanifest', '.md', '.yaml', '.yml']);
const BANNED_TERMS = [/\bsovereign\b/i, /\baura\b/i];
const SECRET_PATTERNS = [/ghp_[A-Za-z0-9]{20,}/, /AIza[0-9A-Za-z\-_]{30,}/];

function collectFiles(targetPath, out) {
  const full = path.resolve(process.cwd(), targetPath);
  if (!fs.existsSync(full)) return;
  const stat = fs.statSync(full);
  if (stat.isFile()) {
    out.push(targetPath);
    return;
  }
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const rel = path.join(targetPath, entry.name);
    if (entry.isDirectory()) {
      collectFiles(rel, out);
    } else if (TEXT_EXTS.has(path.extname(entry.name).toLowerCase())) {
      out.push(rel);
    }
  }
}

const filesToCheck = [];
for (const root of SCAN_ROOTS) {
  collectFiles(root, filesToCheck);
}

let failures = 0;

for (const rel of filesToCheck) {
  const full = path.resolve(process.cwd(), rel);
  const content = fs.readFileSync(full, 'utf8');
  for (const pat of BANNED_TERMS) {
    if (pat.test(content)) {
      console.error(`BANNED TERM (${pat}) in ${rel}`);
      failures++;
    }
  }
  for (const pat of SECRET_PATTERNS) {
    if (pat.test(content)) {
      console.error(`HARDCODED SECRET (${pat}) in ${rel}`);
      failures++;
    }
  }
}

if (failures > 0) {
  console.error(`Guardrail check failed with ${failures} issue(s).`);
  process.exit(1);
}

console.log(`Guardrail check passed across ${filesToCheck.length} repo files.`);
