import type { PickedVaultFile } from '../utils/localFilePicker';
import { parseYamlFrontmatter, stringifyYamlFrontmatter } from '../utils/yamlFrontmatterParser';
import { stampFieldBlame } from './diffGuard';

export function assignEntityGroup(
  records: PickedVaultFile[],
  groupId: string
): PickedVaultFile[] {
  const allPaths = records.map((r) => r.relativePath);
  return records.map((rec) => {
    const parsed = rec.content ? parseYamlFrontmatter(rec.content) : { metadata: {}, body: '' };
    const linkedAlt = allPaths.filter((p) => p !== rec.relativePath);
    const nextMeta = stampFieldBlame(
      parsed.metadata,
      {
        ...parsed.metadata,
        entity_group_id: parsed.metadata.entity_group_id || groupId,
        linked_alt_files: linkedAlt,
      },
      'ext.entity_linker'
    );
    const nextContent = stringifyYamlFrontmatter(nextMeta, parsed.body);
    return {
      ...rec,
      content: nextContent,
      size: nextContent.length,
    };
  });
}

export function resolveLinkedAltFiles(
  records: PickedVaultFile[],
  groupId: string
): PickedVaultFile[] {
  return records.filter((rec) => {
    const parsed = rec.content ? parseYamlFrontmatter(rec.content) : { metadata: {}, body: '' };
    return parsed.metadata.entity_group_id === groupId;
  });
}
