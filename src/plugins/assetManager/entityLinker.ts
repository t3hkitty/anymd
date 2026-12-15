import type { PickedVaultFile } from '../../utils/localFilePicker';

export type AssetMedium = 'digital' | 'physical';
export type LinkedEditionRole = 'physical_edition' | 'digital_file' | 'soundtrack_companion';

export interface AssetManagerMeta {
  asset_medium: AssetMedium;
  entity_group_id?: string;
  edition_label?: string;
  role?: LinkedEditionRole;
  physical_location?: string;
  barcode_or_catalog_id?: string;
  condition?: string;
  photo_sidecar?: string;
  linked_editions?: string[];
}

export interface PhysicalAssetInput {
  title: string;
  physical_location: string;
  edition_label?: string;
  barcode_or_catalog_id?: string;
  condition?: string;
  entity_group_id?: string;
  photo_sidecar?: string;
}

export function createPhysicalAssetSidecar(input: PhysicalAssetInput): PickedVaultFile {
  const slug = input.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'physical-asset';
  const fileName = `${slug}.agv-sidecar.yaml`;
  const relativePath = `physical/${fileName}`;

  const lines = [
    `schema: "anymd/core_file"`,
    `title: "${input.title.replace(/"/g, '\\"')}"`,
    `asset_medium: "physical"`,
    `physical_location: "${input.physical_location.replace(/"/g, '\\"')}"`,
    input.edition_label ? `edition_label: "${input.edition_label.replace(/"/g, '\\"')}"` : '',
    input.barcode_or_catalog_id
      ? `barcode_or_catalog_id: "${input.barcode_or_catalog_id.replace(/"/g, '\\"')}"`
      : '',
    input.condition ? `condition: "${input.condition.replace(/"/g, '\\"')}"` : '',
    input.entity_group_id ? `entity_group_id: "${input.entity_group_id}"` : '',
    input.photo_sidecar ? `photo_sidecar: "${input.photo_sidecar}"` : '',
    `plugin_meta:`,
    `  asset_manager:`,
    `    asset_medium: "physical"`,
    `    role: "physical_edition"`,
    input.entity_group_id ? `    entity_group_id: "${input.entity_group_id}"` : '',
    input.edition_label ? `    edition_label: "${input.edition_label.replace(/"/g, '\\"')}"` : '',
    '',
  ].filter(Boolean);

  const content = lines.join('\n');
  return {
    name: fileName,
    relativePath,
    content,
    lastModified: Date.now(),
    size: content.length,
    ext: '.yaml',
    isAnymdDb: true,
  };
}

/**
 * vaultr.dupe_smasher protection: items sharing an entity_group_id with
 * distinct edition_label or asset_medium (physical vs digital) are
 * intentional linked editions and excluded from duplicate quarantine.
 */
export function isIntentionalLinkedEditionPair(
  a: Partial<AssetManagerMeta>,
  b: Partial<AssetManagerMeta>
): boolean {
  if (!a.entity_group_id || !b.entity_group_id) return false;
  if (a.entity_group_id !== b.entity_group_id) return false;
  return a.edition_label !== b.edition_label || a.asset_medium !== b.asset_medium;
}

export function groupLinkedEditions(
  files: PickedVaultFile[],
  entityGroupId: string
): {
  physicalEditions: PickedVaultFile[];
  digitalFiles: PickedVaultFile[];
  soundtracks: PickedVaultFile[];
} {
  const physicalEditions: PickedVaultFile[] = [];
  const digitalFiles: PickedVaultFile[] = [];
  const soundtracks: PickedVaultFile[] = [];

  if (!entityGroupId) return { physicalEditions, digitalFiles, soundtracks };

  for (const f of files) {
    if (!f.content || !f.content.includes(entityGroupId)) continue;
    if (/role:\s*["']?soundtrack_companion["']?/i.test(f.content)) {
      soundtracks.push(f);
    } else if (/asset_medium:\s*["']?physical["']?/i.test(f.content)) {
      physicalEditions.push(f);
    } else {
      digitalFiles.push(f);
    }
  }

  return { physicalEditions, digitalFiles, soundtracks };
}
