import { parseYamlFrontmatter } from '../utils/yamlFrontmatterParser';
import { stampFieldBlame } from './diffGuard';

export interface ExtractedMetadata {
  title?: string;
  author?: string;
  series?: string;
  series_index?: string;
  tags?: string[];
  isbn?: string;
  published_at?: string;
  source_url?: string;
}

export function extractMetadataFromFilename(fileName: string): ExtractedMetadata {
  const base = (fileName.split(/[\\/]/).pop() ?? fileName).replace(/\.[^.]+$/, '').trim();
  const out: ExtractedMetadata = {};

  // Strip optional Zettelkasten YYYYMMDD-HHMM prefix
  const withoutSerial = base.replace(/^\d{8}-\d{4}\s*[-_ ]?\s*/, '').trim();

  // Pattern: Author Name - [Series Name 02] - Book Title (2025)
  const fullMatch = withoutSerial.match(
    /^(.+?)\s*-\s*\[(.+?)\s+(\d+(?:\.\d+)?)\]\s*-\s*(.+?)(?:\s*\((\d{4})\))?$/
  );
  if (fullMatch) {
    out.author = fullMatch[1].trim();
    out.series = fullMatch[2].trim();
    out.series_index = fullMatch[3].trim();
    out.title = fullMatch[4].trim();
    if (fullMatch[5]) out.published_at = fullMatch[5].trim();
    return out;
  }

  // Pattern: Author - Title (Year)
  const simpleMatch = withoutSerial.match(/^(.+?)\s*-\s*(.+?)(?:\s*\((\d{4})\))?$/);
  if (simpleMatch) {
    out.author = simpleMatch[1].trim();
    out.title = simpleMatch[2].trim();
    if (simpleMatch[3]) out.published_at = simpleMatch[3].trim();
    return out;
  }

  if (withoutSerial) {
    out.title = withoutSerial;
  }
  return out;
}

export function extractMetadataFromOpfXml(xml: string): ExtractedMetadata {
  const out: ExtractedMetadata = {};
  const matchTag = (tag: string): string | undefined => {
    const m = xml.match(new RegExp(`<dc:${tag}[^>]*>([\\s\\S]*?)<\\/dc:${tag}>`, 'i'));
    return m ? m[1].trim() : undefined;
  };
  const title = matchTag('title');
  const author = matchTag('creator');
  const isbn = matchTag('identifier');
  const published = matchTag('date');
  if (title) out.title = title;
  if (author) out.author = author;
  if (isbn) out.isbn = isbn;
  if (published) out.published_at = published;

  const subjects = Array.from(xml.matchAll(/<dc:subject[^>]*>([\s\S]*?)<\/dc:subject>/gi)).map(
    (m) => m[1].trim()
  ).filter(Boolean);
  if (subjects.length > 0) out.tags = subjects;
  return out;
}

export function autofillSidecarMetadata(
  existing: Record<string, unknown>,
  sources: {
    fileName?: string;
    markdownText?: string;
    opfXml?: string;
    feedPayload?: Partial<ExtractedMetadata>;
  },
  options: { fillMissingOnly?: boolean; overwrite?: boolean } = {}
): { merged: Record<string, unknown>; filledFields: string[] } {
  const fillMissingOnly = options.overwrite ? false : options.fillMissingOnly ?? true;
  const fromFile = sources.fileName ? extractMetadataFromFilename(sources.fileName) : {};
  const fromMd = sources.markdownText
    ? (parseYamlFrontmatter(sources.markdownText).metadata as Partial<ExtractedMetadata>)
    : {};
  const fromOpf = sources.opfXml ? extractMetadataFromOpfXml(sources.opfXml) : {};
  const fromFeed = sources.feedPayload ?? {};

  const candidate: ExtractedMetadata = {
    ...fromFile,
    ...fromMd,
    ...fromOpf,
    ...fromFeed,
  };

  const merged: Record<string, unknown> = { ...existing };
  const filledFields: string[] = [];

  const keys: Array<keyof ExtractedMetadata> = [
    'title',
    'author',
    'series',
    'series_index',
    'tags',
    'isbn',
    'published_at',
    'source_url',
  ];

  for (const key of keys) {
    const val = candidate[key];
    if (val === undefined || val === '' || (Array.isArray(val) && val.length === 0)) continue;
    const cur = merged[key];
    const isEmpty = cur === undefined || cur === null || cur === '' || (Array.isArray(cur) && cur.length === 0);
    if (!fillMissingOnly || isEmpty) {
      merged[key] = val;
      filledFields.push(key);
    }
  }

  const extractedFrom: string[] = [];
  if (sources.fileName) extractedFrom.push('filename');
  if (sources.markdownText) extractedFrom.push('markdown_frontmatter');
  if (sources.opfXml) extractedFrom.push('epub_opf');
  if (sources.feedPayload) extractedFrom.push('feed_payload');

  const existingPluginMeta =
    merged.plugin_meta && typeof merged.plugin_meta === 'object'
      ? { ...(merged.plugin_meta as Record<string, unknown>) }
      : {};
  existingPluginMeta.metadata_autofill = {
    filled_fields: filledFields,
    confidence: extractedFrom.length >= 2 ? 0.95 : 0.75,
    extracted_from: extractedFrom,
    updated_at: new Date().toISOString(),
  };
  merged.plugin_meta = existingPluginMeta;

  const stamped = stampFieldBlame(existing, merged, 'ext.metadata_autofill');

  return { merged: stamped, filledFields };
}
