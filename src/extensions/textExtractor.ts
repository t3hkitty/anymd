import { parseYamlFrontmatter } from '../utils/yamlFrontmatterParser';
import {
  extractMetadataFromFilename,
  extractMetadataFromOpfXml,
  type ExtractedMetadata,
} from './metadataAutofill';

export interface TextExtractionResult {
  snippet: string;
  filenameMeta: ExtractedMetadata;
  frontmatterMeta: Record<string, unknown>;
  opfMeta: ExtractedMetadata;
}

export function extractReadOnlySignals(input: {
  fileName?: string;
  markdownText?: string;
  opfXml?: string;
  plainText?: string;
}): TextExtractionResult {
  const filenameMeta = input.fileName ? extractMetadataFromFilename(input.fileName) : {};
  const parsedMd = input.markdownText
    ? parseYamlFrontmatter(input.markdownText)
    : { metadata: {}, body: '' };
  const opfMeta = input.opfXml ? extractMetadataFromOpfXml(input.opfXml) : {};
  const rawText = (parsedMd.body || input.plainText || '').replace(/\s+/g, ' ').trim();

  return {
    snippet: rawText.slice(0, 240),
    filenameMeta,
    frontmatterMeta: parsedMd.metadata,
    opfMeta,
  };
}
