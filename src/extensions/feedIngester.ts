import type { ExtractedMetadata } from './metadataAutofill';

export interface FeedCandidateRecord extends ExtractedMetadata {
  id: string;
  dryRun: boolean;
}

export function ingestFeedPayload(
  raw: string,
  options: { source?: 'rss' | 'atom' | 'catalog_json'; dryRun?: boolean } = {}
): FeedCandidateRecord[] {
  const dryRun = Boolean(options.dryRun);
  const trimmed = (raw || '').trim();
  if (!trimmed) return [];

  if (options.source === 'catalog_json' || trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      return arr.map((item: Record<string, unknown>, idx: number) => ({
        id: String(item.id || `feed-${idx + 1}`),
        title: item.title ? String(item.title) : undefined,
        author: item.author ? String(item.author) : undefined,
        source_url: item.source_url || item.url ? String(item.source_url || item.url) : undefined,
        published_at: item.published_at ? String(item.published_at) : undefined,
        tags: Array.isArray(item.tags) ? item.tags.map(String) : undefined,
        dryRun,
      }));
    } catch {
      return [];
    }
  }

  // Lightweight RSS <item> / Atom <entry> parser
  const blocks = Array.from(trimmed.matchAll(/<(?:item|entry)[^>]*>([\s\S]*?)<\/(?:item|entry)>/gi));
  return blocks.map((m, idx) => {
    const block = m[1];
    const tag = (name: string) => {
      const hit = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`, 'i'));
      return hit ? hit[1].trim() : undefined;
    };
    return {
      id: tag('guid') || tag('id') || `feed-${idx + 1}`,
      title: tag('title'),
      author: tag('author') || tag('dc:creator'),
      source_url: tag('link'),
      published_at: tag('pubDate') || tag('updated'),
      dryRun,
    };
  });
}
