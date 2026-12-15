import type { PickedVaultFile } from './localFilePicker';
import { loadStickyPrefs, saveStickyPrefs } from './stickyPrefs';
import {
  parseYamlFrontmatter,
  stringifyYamlFrontmatter,
} from './yamlFrontmatterParser';

export const MR_SAN_SQL_EXPORT_MESSAGE =
  "It's open source—don't abandon this WIP, Mr. San! Please help improve the tool with suggestions or by donating your expertise to the repo";

export type SidecarStorageMode = 'folder' | 'inline' | 'anymdz';

export const SIDECAR_STORAGE_MODE_KEY = 'anymd_sidecar_storage_mode_v1';

export function loadSidecarStorageMode(): SidecarStorageMode {
  return loadStickyPrefs<SidecarStorageMode>(SIDECAR_STORAGE_MODE_KEY, 'folder');
}

export function saveSidecarStorageMode(mode: SidecarStorageMode): boolean {
  return saveStickyPrefs(SIDECAR_STORAGE_MODE_KEY, mode);
}

function splitSqlValues(raw: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inSingle = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "'" && raw[i + 1] === "'") {
      cur += "'";
      i++;
      continue;
    }
    if (ch === "'") {
      inSingle = !inSingle;
      continue;
    }
    if (ch === ',' && !inSingle) {
      out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim().length > 0 || out.length > 0) {
    out.push(cur.trim());
  }
  return out;
}

export type SqlFieldRoute = 'yaml' | 'file' | 'md_body';

export interface ExtractedSqlAsset {
  path: string;
  sourceValue: string;
}

const FILE_COL_RE = /^(thumbnail|thumb|cover|image|avatar|icon|attachment|file_path)$/i;
const BODY_COL_RE = /^(description|body|content|summary|notes|text)$/i;
const MEDIA_EXT_RE = /\.(png|jpe?g|webp|gif|svg|pdf|epub)$/i;

export function classifySqlField(colName: string, sampleValue: string): SqlFieldRoute {
  const val = String(sampleValue ?? '');
  if (FILE_COL_RE.test(colName) || val.startsWith('data:') || MEDIA_EXT_RE.test(val)) {
    return 'file';
  }
  if (BODY_COL_RE.test(colName) || val.includes('\n') || val.length > 160) {
    return 'md_body';
  }
  return 'yaml';
}

export function resolveThumbnailPlaceholder(value: string, vaultRoot = '.'): string {
  if (!value || typeof value !== 'string') return '';
  return value.replace(/\{\{vault_root\}\}/g, vaultRoot.replace(/\/+$/, ''));
}

/**
 * Pure browser-safe SQL INSERT converter (zero SQLite runtime dependency).
 * Supports three-way field routing (`yaml` | `file` | `md_body`) and `assets/` extraction.
 */
export function importSqlToAnymdRecords(
  sqlText: string,
  options?: { columnRoutes?: Record<string, SqlFieldRoute>; extractAssets?: boolean }
): {
  tableNames: string[];
  records: PickedVaultFile[];
  columnRoutes: Record<string, SqlFieldRoute>;
  extractedAssets: ExtractedSqlAsset[];
} {
  if (!sqlText || typeof sqlText !== 'string') {
    return { tableNames: [], records: [], columnRoutes: {}, extractedAssets: [] };
  }

  const tables = new Set<string>();
  const records: PickedVaultFile[] = [];
  const columnRoutes: Record<string, SqlFieldRoute> = {};
  const extractedAssets: ExtractedSqlAsset[] = [];
  const extractAssets = options?.extractAssets !== false;
  const insertRe =
    /INSERT\s+INTO\s+[`"']?([A-Za-z0-9_]+)[`"']?\s*\(([^)]+)\)\s*VALUES\s*\(([\s\S]*?)\)\s*;/gi;

  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = insertRe.exec(sqlText)) !== null) {
    const table = match[1];
    tables.add(table);
    const cols = match[2].split(',').map((c) => c.trim().replace(/^[`"']|[`"']$/g, ''));
    const vals = splitSqlValues(match[3]);

    const rowIdx = ++idx;
    const meta: Record<string, string | number | boolean | null> = {
      id: `sql-${table}-${rowIdx}`,
      source_table: table,
    };
    const bodyParts: string[] = [];

    cols.forEach((col, i) => {
      const val = vals[i] ?? '';
      const route = options?.columnRoutes?.[col] ?? classifySqlField(col, val);
      columnRoutes[col] = route;

      if (route === 'file') {
        const baseName = val.startsWith('data:')
          ? `${table}_${rowIdx}_${col}.bin`
          : val.split(/[\\/]/).pop() || `${table}_${rowIdx}_${col}`;
        const assetPath = `./assets/${baseName}`;
        meta[col] = assetPath;
        if (extractAssets && val) {
          extractedAssets.push({ path: assetPath, sourceValue: val });
        }
      } else if (route === 'md_body') {
        if (val && val !== 'NULL') bodyParts.push(val);
      } else {
        meta[col] = val === 'NULL' ? null : val;
      }
    });

    const title = String(meta.title ?? meta.name ?? meta.id);
    meta.title = title;
    const body =
      bodyParts.length > 0
        ? bodyParts.join('\n\n')
        : `Imported from SQL table \`${table}\`.`;
    const content = stringifyYamlFrontmatter(meta, body);
    const fileName = `${meta.id}.md`;

    records.push({
      name: fileName,
      relativePath: `sql-import/${fileName}`,
      content,
      lastModified: Date.now(),
      size: content.length,
      ext: '.md',
      isAnymdDb: true,
    });
  }

  return { tableNames: Array.from(tables), records, columnRoutes, extractedAssets };
}

function escapeSql(val: string): string {
  return val.replace(/'/g, "''");
}

/**
 * Exports current AnyMD records to a downloadable `.sql` script with the Mr. San WIP notice.
 */
export function exportAnymdRecordsToSql(files: PickedVaultFile[]): string {
  const lines: string[] = [
    `-- 😢 ${MR_SAN_SQL_EXPORT_MESSAGE}`,
    'CREATE TABLE IF NOT EXISTS anymd_records (',
    '  relative_path TEXT PRIMARY KEY,',
    '  title TEXT,',
    '  status TEXT,',
    '  body TEXT',
    ');',
    '',
  ];

  for (const f of files || []) {
    const { metadata, body } = parseYamlFrontmatter(f.content || '');
    const title = String(metadata.title ?? f.name);
    const status = String(metadata.status ?? 'active');
    lines.push(
      `INSERT INTO anymd_records (relative_path, title, status, body) VALUES ('${escapeSql(f.relativePath)}', '${escapeSql(title)}', '${escapeSql(status)}', '${escapeSql(body)}');`
    );
  }

  return lines.join('\n');
}
