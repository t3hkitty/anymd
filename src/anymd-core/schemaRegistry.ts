import type { PickedVaultFile } from '../utils/localFilePicker';
import { getFileExtension } from '../utils/localFilePicker';
import { loadStickyPrefs, saveStickyPrefs } from '../utils/stickyPrefs';
import { parseYamlFrontmatter, stringifyYamlFrontmatter } from '../utils/yamlFrontmatterParser';
import type { YamlMetadataMap, YamlMetadataValue } from '../types/readerPlugins';

export const CORE_SCHEMA_ID = 'anymd/core_file';
export const CUSTOM_SCHEMAS_KEY = 'anymd_custom_schemas_v1';

export interface AnymdSchemaDefinition {
  id: string;
  namespace: string;
  name: string;
  label: string;
  fields: string[];
  isBuiltIn?: boolean;
}

export const PREBUILT_VAULTR_SCHEMAS: AnymdSchemaDefinition[] = [
  {
    id: 'vaultr/text',
    namespace: 'vaultr',
    name: 'text',
    label: 'Text / Markdown',
    fields: ['word_count', 'language', 'encoding'],
    isBuiltIn: true,
  },
  {
    id: 'vaultr/audio',
    namespace: 'vaultr',
    name: 'audio',
    label: 'Audio',
    fields: ['artist', 'album', 'duration_sec', 'bitrate'],
    isBuiltIn: true,
  },
  {
    id: 'vaultr/video',
    namespace: 'vaultr',
    name: 'video',
    label: 'Video',
    fields: ['resolution', 'duration_sec', 'codec'],
    isBuiltIn: true,
  },
  {
    id: 'vaultr/ebook',
    namespace: 'vaultr',
    name: 'ebook',
    label: 'Ebook',
    fields: ['author', 'series', 'isbn', 'publisher', 'reading_progress'],
    isBuiltIn: true,
  },
  {
    id: 'vaultr/image',
    namespace: 'vaultr',
    name: 'image',
    label: 'Image',
    fields: ['width', 'height', 'color_profile', 'asset_stem'],
    isBuiltIn: true,
  },
  {
    id: 'vaultr/archive',
    namespace: 'vaultr',
    name: 'archive',
    label: 'Archive',
    fields: ['entry_count', 'compression', 'archive_format'],
    isBuiltIn: true,
  },
];

export function loadCustomSchemas(): AnymdSchemaDefinition[] {
  return loadStickyPrefs<AnymdSchemaDefinition[]>(CUSTOM_SCHEMAS_KEY, []);
}

export function saveCustomSchema(schema: AnymdSchemaDefinition): AnymdSchemaDefinition[] {
  const current = loadCustomSchemas();
  const next = [schema, ...current.filter((s) => s.id !== schema.id)];
  saveStickyPrefs(CUSTOM_SCHEMAS_KEY, next);
  return next;
}

export function buildCoreRecordMetadata(
  file: PickedVaultFile,
  schemaId: string = CORE_SCHEMA_ID
): YamlMetadataMap {
  const ext = file.ext || getFileExtension(file.name);
  const nowIso = new Date().toISOString();
  return {
    schema: schemaId,
    file_name: file.name,
    file_type: ext.replace(/^\./, '') || 'unknown',
    ext,
    size: file.size ?? (file.content ? file.content.length : 0),
    created_at: new Date(file.lastModified || Date.now()).toISOString(),
    modified_at: nowIso,
    hash: `len-${file.size ?? file.content?.length ?? 0}`,
    source_path: file.relativePath,
    thumbnail: '',
  };
}

export function extractSampleFileSchemaFields(file: PickedVaultFile): string[] {
  const baseFields = [
    'file_name',
    'file_type',
    'ext',
    'size',
    'created_at',
    'modified_at',
    'hash',
    'source_path',
    'thumbnail',
  ];
  const { metadata } = parseYamlFrontmatter(file.content || '');
  const discovered = Object.keys(metadata).filter(
    (k) => k !== 'schema' && k !== 'plugin_meta' && !baseFields.includes(k)
  );
  return [...baseFields, ...discovered];
}

export function applySchemaToRecord(
  file: PickedVaultFile,
  schema: AnymdSchemaDefinition
): string {
  const { metadata, body } = parseYamlFrontmatter(file.content || '');
  const core = buildCoreRecordMetadata(file, schema.id);
  const merged: YamlMetadataMap = {
    ...core,
    ...metadata,
    schema: schema.id,
  };

  const existingPluginMeta =
    merged.plugin_meta &&
    typeof merged.plugin_meta === 'object' &&
    !Array.isArray(merged.plugin_meta)
      ? ({ ...(merged.plugin_meta as Record<string, YamlMetadataValue>) })
      : {};

  const existingNs =
    existingPluginMeta[schema.namespace] &&
    typeof existingPluginMeta[schema.namespace] === 'object' &&
    !Array.isArray(existingPluginMeta[schema.namespace])
      ? ({ ...(existingPluginMeta[schema.namespace] as Record<string, YamlMetadataValue>) })
      : {};

  for (const field of schema.fields) {
    if (!(field in existingNs)) {
      existingNs[field] = '';
    }
  }
  existingPluginMeta[schema.namespace] = existingNs;
  merged.plugin_meta = existingPluginMeta;

  return stringifyYamlFrontmatter(merged, body);
}

export const BUILTIN_FILETYPE_SCHEMAS = [
  'anymd/core_file',
  'anymd/book_media',
  'anymd/note_doc',
  'anymd/visual_asset',
  'anymd/archive_bundle',
  'anymd/code_script',
] as const;

export const DEFAULT_EXT_SCHEMA_MAP: Record<string, string> = {
  '.epub': 'anymd/book_media',
  '.pdf': 'anymd/book_media',
  '.md': 'anymd/note_doc',
  '.txt': 'anymd/note_doc',
  '.png': 'anymd/visual_asset',
  '.jpg': 'anymd/visual_asset',
  '.jpeg': 'anymd/visual_asset',
  '.webp': 'anymd/visual_asset',
  '.gif': 'anymd/visual_asset',
  '.svg': 'anymd/visual_asset',
  '.zip': 'anymd/archive_bundle',
  '.gz': 'anymd/archive_bundle',
  '.tar': 'anymd/archive_bundle',
  '.cbz': 'anymd/archive_bundle',
  '.py': 'anymd/code_script',
  '.ps1': 'anymd/code_script',
  '.vbs': 'anymd/code_script',
  '.ts': 'anymd/code_script',
  '.js': 'anymd/code_script',
};

export function resolveSchemaForExtension(
  ext: string,
  overrides?: Record<string, string>
): string {
  const norm = (ext || '').toLowerCase();
  return overrides?.[norm] || DEFAULT_EXT_SCHEMA_MAP[norm] || CORE_SCHEMA_ID;
}

export function applyFiletypeTemplatesToBatch(
  files: PickedVaultFile[],
  overrides?: Record<string, string>
): { nextFiles: PickedVaultFile[]; assignedCount: number } {
  const existingMap = new Map<string, PickedVaultFile>();
  for (const f of files) {
    existingMap.set(f.relativePath, f);
  }
  let assignedCount = 0;
  for (const f of files) {
    if (f.isAnymdDb) continue;
    const schemaId = resolveSchemaForExtension(f.ext || '', overrides);
    const sidecarPath = `${f.relativePath.replace(/\\/g, '/')}.agv-sidecar.yaml`;
    const prev = existingMap.get(sidecarPath);
    const prevParsed = prev?.content ? parseYamlFrontmatter(prev.content) : { metadata: {}, body: '' };
    const nextContent = stringifyYamlFrontmatter(
      {
        ...prevParsed.metadata,
        schema: schemaId,
        file_name: f.name,
        ext: f.ext || '',
        source_path: f.relativePath,
      },
      prevParsed.body
    );
    existingMap.set(sidecarPath, {
      name: `${f.name}.agv-sidecar.yaml`,
      relativePath: sidecarPath,
      content: nextContent,
      lastModified: Date.now(),
      size: nextContent.length,
      ext: '.yaml',
      isAnymdDb: true,
    });
    assignedCount += 1;
  }
  return { nextFiles: Array.from(existingMap.values()), assignedCount };
}

export function setSchemaForFolder(
  files: PickedVaultFile[],
  targetFolder: string,
  schemaId: string
): { nextFiles: PickedVaultFile[]; updatedCount: number } {
  const safeSchema = (schemaId || '').trim() || CORE_SCHEMA_ID;
  const cleanFolder = (targetFolder || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const scopeAll = !cleanFolder || cleanFolder === 'all';
  let updatedCount = 0;

  const nextFiles = files.map((f) => {
    if (!f.isAnymdDb) return f;
    const normPath = (f.relativePath || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!scopeAll && !normPath.startsWith(`${cleanFolder}/`) && normPath !== cleanFolder) {
      return f;
    }
    const parsed = f.content ? parseYamlFrontmatter(f.content) : { metadata: {}, body: '' };
    const nextContent = stringifyYamlFrontmatter(
      {
        ...parsed.metadata,
        schema: safeSchema,
      },
      parsed.body
    );
    updatedCount += 1;
    return {
      ...f,
      content: nextContent,
      size: nextContent.length,
    };
  });

  return { nextFiles, updatedCount };
}
