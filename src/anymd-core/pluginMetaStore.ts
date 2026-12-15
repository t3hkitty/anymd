import type { YamlMetadataMap, YamlMetadataValue } from '../types/readerPlugins';
import {
  parseYamlFrontmatter,
  stringifyYamlFrontmatter,
  redactSensitiveYamlKeys,
} from '../utils/yamlFrontmatterParser';
import { NAMESPACE_PATTERN } from './extensionManifest';

export function assertValidNamespace(namespace: string): void {
  if (!namespace || typeof namespace !== 'string' || !NAMESPACE_PATTERN.test(namespace)) {
    throw new Error(`Invalid plugin_meta namespace: "${String(namespace)}"`);
  }
}

/**
 * Reads metadata scoped strictly to `plugin_meta.<namespace>` from a Markdown sidecar.
 * Returns `{}` safely if `plugin_meta` or the namespace is absent.
 */
export function readPluginMeta(
  markdown: string,
  namespace: string
): Record<string, YamlMetadataValue> {
  assertValidNamespace(namespace);
  const { metadata } = parseYamlFrontmatter(markdown);
  const pluginMeta = metadata.plugin_meta;
  if (!pluginMeta || typeof pluginMeta !== 'object' || Array.isArray(pluginMeta)) {
    return {};
  }
  const nsData = (pluginMeta as Record<string, YamlMetadataValue>)[namespace];
  if (!nsData || typeof nsData !== 'object' || Array.isArray(nsData)) {
    return {};
  }
  return { ...(nsData as Record<string, YamlMetadataValue>) };
}

/**
 * Writes a metadata patch strictly under `plugin_meta.<namespace>` without clobbering
 * core frontmatter fields, unknown keys, or sibling `plugin_meta.*` namespaces.
 * Sensitive credential-like keys are automatically redacted.
 */
export function writePluginMeta(
  markdown: string,
  namespace: string,
  patch: Record<string, YamlMetadataValue>
): string {
  assertValidNamespace(namespace);
  const { metadata, body } = parseYamlFrontmatter(markdown);

  const safePatch = redactSensitiveYamlKeys(patch as YamlMetadataMap);
  const existingPluginMeta =
    metadata.plugin_meta && typeof metadata.plugin_meta === 'object' && !Array.isArray(metadata.plugin_meta)
      ? ({ ...(metadata.plugin_meta as Record<string, YamlMetadataValue>) })
      : {};

  const existingNs =
    existingPluginMeta[namespace] &&
    typeof existingPluginMeta[namespace] === 'object' &&
    !Array.isArray(existingPluginMeta[namespace])
      ? (existingPluginMeta[namespace] as Record<string, YamlMetadataValue>)
      : {};

  existingPluginMeta[namespace] = {
    ...existingNs,
    ...safePatch,
  };

  metadata.plugin_meta = existingPluginMeta;
  return stringifyYamlFrontmatter(metadata, body);
}
