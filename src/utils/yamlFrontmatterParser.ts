import type { YamlMetadataMap, YamlMetadataValue } from '../types/readerPlugins';

const SENSITIVE_KEY_PATTERN = /^(token|password|passwd|secret|cookie|pat|api_?key|auth_?token|private_?key)$/i;

function parseScalar(raw: string): YamlMetadataValue {
  const valStr = raw.trim();
  if (valStr === '' || valStr === 'null' || valStr === '~') return null;
  if (valStr === 'true') return true;
  if (valStr === 'false') return false;

  if (
    (valStr.startsWith('"') && valStr.endsWith('"')) ||
    (valStr.startsWith("'") && valStr.endsWith("'"))
  ) {
    return valStr.slice(1, -1);
  }

  if (valStr.startsWith('[') && valStr.endsWith(']')) {
    const inner = valStr.slice(1, -1).trim();
    if (!inner) return [];
    return inner
      .split(',')
      .map((item) => parseScalar(item))
      .filter((item): item is YamlMetadataValue => item !== null && item !== '');
  }

  if (!Number.isNaN(Number(valStr)) && valStr !== '') {
    return Number(valStr);
  }

  return valStr;
}

function getIndent(line: string): number {
  let count = 0;
  while (count < line.length && line[count] === ' ') count++;
  return count;
}

function parseYamlBlock(
  lines: string[],
  startIndex: number,
  baseIndent: number
): { value: Record<string, YamlMetadataValue>; nextIndex: number } {
  const result: Record<string, YamlMetadataValue> = {};
  let i = startIndex;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed || trimmed.startsWith('#')) {
      i++;
      continue;
    }

    const indent = getIndent(line);
    if (indent < baseIndent) {
      break;
    }

    const colonIdx = trimmed.indexOf(':');
    if (colonIdx === -1) {
      i++;
      continue;
    }

    const key = trimmed.slice(0, colonIdx).trim();
    const rest = trimmed.slice(colonIdx + 1).trim();

    if (rest === '') {
      // Check if next non-empty line is a nested block or list
      let nextIdx = i + 1;
      while (nextIdx < lines.length && (!lines[nextIdx].trim() || lines[nextIdx].trim().startsWith('#'))) {
        nextIdx++;
      }
      if (nextIdx < lines.length && getIndent(lines[nextIdx]) > indent) {
        const nextTrimmed = lines[nextIdx].trim();
        if (nextTrimmed.startsWith('- ')) {
          const arr: YamlMetadataValue[] = [];
          const listIndent = getIndent(lines[nextIdx]);
          while (nextIdx < lines.length) {
            const l = lines[nextIdx];
            const lt = l.trim();
            if (!lt || lt.startsWith('#')) {
              nextIdx++;
              continue;
            }
            if (getIndent(l) < listIndent || !lt.startsWith('- ')) break;
            arr.push(parseScalar(lt.slice(2)));
            nextIdx++;
          }
          result[key] = arr;
          i = nextIdx;
          continue;
        } else {
          const nested = parseYamlBlock(lines, nextIdx, getIndent(lines[nextIdx]));
          result[key] = nested.value;
          i = nested.nextIndex;
          continue;
        }
      } else {
        result[key] = null;
        i++;
        continue;
      }
    }

    result[key] = parseScalar(rest);
    i++;
  }

  return { value: result, nextIndex: i };
}

/**
 * Parses raw Markdown file content and extracts YAML frontmatter as a nested-safe metadata map.
 * Strictly preserves unknown and nested keys.
 */
export function parseYamlFrontmatter(markdown: string): { metadata: YamlMetadataMap; body: string } {
  if (!markdown || typeof markdown !== 'string') {
    return { metadata: {}, body: '' };
  }

  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { metadata: {}, body: markdown };
  }

  const yamlStr = match[1] ?? '';
  const body = match[2] ?? '';
  const lines = yamlStr.split(/\r?\n/);
  const { value: metadata } = parseYamlBlock(lines, 0, 0);

  return { metadata, body };
}

function serializeYamlValue(value: YamlMetadataValue, indentLevel: number): string {
  const pad = '  '.repeat(indentLevel);
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    const scalars = value.map((item) => serializeYamlValue(item, 0));
    return `[${scalars.join(', ')}]`;
  }
  const entries = Object.entries(value);
  if (entries.length === 0) return '{}';
  return (
    '\n' +
    entries
      .map(([k, v]) => {
        if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
          return `${pad}${k}:${serializeYamlValue(v, indentLevel + 1)}`;
        }
        return `${pad}${k}: ${serializeYamlValue(v, indentLevel + 1)}`;
      })
      .join('\n')
  );
}

/**
 * Stringifies a YamlMetadataMap back into standard Markdown frontmatter,
 * preserving nested objects, arrays, and unknown keys.
 */
export function stringifyYamlFrontmatter(metadata: YamlMetadataMap, body: string): string {
  const safeMeta = metadata && typeof metadata === 'object' ? metadata : {};
  const safeBody = typeof body === 'string' ? body : '';

  const lines: string[] = ['---'];
  for (const [k, v] of Object.entries(safeMeta)) {
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      lines.push(`${k}:${serializeYamlValue(v, 1)}`);
    } else {
      lines.push(`${k}: ${serializeYamlValue(v, 1)}`);
    }
  }
  lines.push('---', '');

  const cleanBody = safeBody.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim();
  return `${lines.join('\n')}\n${cleanBody}`;
}

/**
 * Recursively redacts sensitive credential-like keys from a YAML metadata map.
 */
export function redactSensitiveYamlKeys(metadata: YamlMetadataMap): YamlMetadataMap {
  const out: YamlMetadataMap = {};
  for (const [k, v] of Object.entries(metadata || {})) {
    if (SENSITIVE_KEY_PATTERN.test(k)) {
      out[k] = '[REDACTED]';
    } else if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = redactSensitiveYamlKeys(v as YamlMetadataMap);
    } else {
      out[k] = v;
    }
  }
  return out;
}

/**
 * Updates or sets a single custom YAML key in a Markdown sidecar string.
 */
export function updateYamlFrontmatterKey(
  markdown: string,
  key: string,
  value: YamlMetadataValue
): string {
  const { metadata, body } = parseYamlFrontmatter(markdown);
  metadata[key] = value;
  metadata['updated_at'] = new Date().toISOString();
  return stringifyYamlFrontmatter(metadata, body);
}
