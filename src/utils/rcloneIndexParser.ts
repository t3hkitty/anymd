import { getFileExtension, isAnymdDbFile, type PickedVaultFile } from './localFilePicker';

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

export function parseRcloneIndexText(raw: string): {
  files: PickedVaultFile[];
  dirs: string[];
} {
  const trimmed = (raw || '')
    .replace(/\u0000/g, '')
    .replace(/^[\uFEFF\uFFFD]+/, '')
    .trim();
  if (!trimmed) return { files: [], dirs: [] };

  const files: PickedVaultFile[] = [];
  const dirSet = new Set<string>();

  if (trimmed.startsWith('[')) {
    try {
      const arr = JSON.parse(trimmed) as Array<{
        Path?: string;
        Name?: string;
        IsDir?: boolean;
        Size?: number;
        ModTime?: string;
      }>;
      if (Array.isArray(arr)) {
        for (const item of arr) {
          const rel = (item.Path || item.Name || '').replace(/\\/g, '/').replace(/^\/+/, '');
          if (!rel) continue;
          if (item.IsDir) {
            dirSet.add(rel.replace(/\/+$/, ''));
            continue;
          }
          const name = rel.split('/').pop() || rel;
          files.push({
            name,
            relativePath: rel,
            content: '',
            lastModified: item.ModTime ? Date.parse(item.ModTime) || Date.now() : Date.now(),
            size: typeof item.Size === 'number' ? item.Size : undefined,
            ext: getFileExtension(name),
            isAnymdDb: isAnymdDbFile(name),
          });
        }
        return { files, dirs: Array.from(dirSet) };
      }
    } catch {
      // Fall through to CSV / line parser
    }
  }

  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    const cols = line.includes(',') ? splitCsvLine(line) : line.split(';');
    const rawPath = (cols[0] ?? '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!rawPath || rawPath.toLowerCase() === 'path') continue;
    if (rawPath.endsWith('/')) {
      dirSet.add(rawPath.replace(/\/+$/, ''));
      continue;
    }
    const name = rawPath.split('/').pop() || rawPath;
    const sizeNum = cols[1] !== undefined ? Number(cols[1]) : NaN;
    const modMs = cols[2] ? Date.parse(cols[2]) : NaN;
    const parts = rawPath.split('/');
    if (parts.length > 1) {
      dirSet.add(parts.slice(0, -1).join('/'));
    }
    files.push({
      name,
      relativePath: rawPath,
      content: '',
      lastModified: !Number.isNaN(modMs) ? modMs : Date.now(),
      size: !Number.isNaN(sizeNum) ? sizeNum : undefined,
      ext: getFileExtension(name),
      isAnymdDb: isAnymdDbFile(name),
    });
  }

  return { files, dirs: Array.from(dirSet) };
}

export function selectFolderCanarySamples(folderFiles: PickedVaultFile[]): {
  smallestNonEmpty: PickedVaultFile | null;
  oldestAccessed: PickedVaultFile | null;
} {
  const nonEmpty = folderFiles
    .filter((f) => (f.size ?? 0) > 0)
    .sort((a, b) => (a.size ?? 0) - (b.size ?? 0));
  const byAge = [...folderFiles].sort((a, b) => {
    const aTime = (a as { lastAccessed?: number }).lastAccessed ?? a.lastModified ?? Number.MAX_SAFE_INTEGER;
    const bTime = (b as { lastAccessed?: number }).lastAccessed ?? b.lastModified ?? Number.MAX_SAFE_INTEGER;
    return aTime - bTime;
  });
  return {
    smallestNonEmpty: nonEmpty[0] ?? null,
    oldestAccessed: byAge[0] ?? null,
  };
}
