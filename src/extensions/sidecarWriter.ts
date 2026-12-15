import { parseYamlFrontmatter, stringifyYamlFrontmatter } from '../utils/yamlFrontmatterParser';
import { logQaEvent } from '../utils/qaLogger';
import { assertValidWriterId, stampFieldBlame } from './diffGuard';

export function patchSidecarNamespace(
  rawYaml: string,
  namespace: string,
  patch: Record<string, unknown>,
  topLevelPatch?: Record<string, unknown>,
  writerId = 'ext.sidecar_writer'
): string {
  assertValidWriterId(writerId);
  const parsed = rawYaml ? parseYamlFrontmatter(rawYaml) : { metadata: {}, body: '' };
  const existingPluginMeta =
    parsed.metadata.plugin_meta && typeof parsed.metadata.plugin_meta === 'object'
      ? { ...(parsed.metadata.plugin_meta as Record<string, unknown>) }
      : {};
  const existingNs =
    existingPluginMeta[namespace] && typeof existingPluginMeta[namespace] === 'object'
      ? { ...(existingPluginMeta[namespace] as Record<string, unknown>) }
      : {};

  existingPluginMeta[namespace] = { ...existingNs, ...patch };

  const mergedMeta: Record<string, unknown> = {
    ...parsed.metadata,
    ...(topLevelPatch ?? {}),
    plugin_meta: {
      ...(topLevelPatch?.plugin_meta && typeof topLevelPatch.plugin_meta === 'object'
        ? (topLevelPatch.plugin_meta as Record<string, unknown>)
        : {}),
      ...existingPluginMeta,
    },
  };

  const stamped = stampFieldBlame(parsed.metadata, mergedMeta, writerId);

  logQaEvent('info', 'ext.sidecar_writer', `Patched plugin_meta.${namespace}`, {
    writerId,
    keys: Object.keys(patch),
  });

  return stringifyYamlFrontmatter(stamped, parsed.body);
}
