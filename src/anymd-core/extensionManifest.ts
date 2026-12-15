export const REGISTERED_LIFECYCLE_HOOKS = [
  'onFileDiscovered',
  'onSidecarWrite',
  'onShardCompact',
  'onQueryTranslate',
  'onCloudSync',
] as const;

export type RegisteredHookName = (typeof REGISTERED_LIFECYCLE_HOOKS)[number];

export const ALLOWED_CAPABILITIES = [
  'vault.read',
  'vault.write',
  'search',
  'editor.view',
  'editor.insert',
  'asset.index',
  'ocr',
  'sync.remote',
  'automation.dispatch',
  'audit',
  'presentation.badge',
] as const;

export type ExtensionCapability = (typeof ALLOWED_CAPABILITIES)[number];

export const NAMESPACE_PATTERN = /^[a-z][a-z0-9_-]{1,31}$/;
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

export interface ExtensionManifest {
  id: string;
  extensionName: string;
  version: string;
  namespace: string;
  minHostVersion?: string;
  capabilities?: ExtensionCapability[];
  hooks: RegisteredHookName[];
}

export interface ManifestValidationResult {
  valid: boolean;
  errors: string[];
  manifest?: ExtensionManifest;
}

/**
 * Validates an extension manifest against the anyMD extension contract
 * (compatible with anymd-ext.json and YAML extension/bundle manifests).
 */
export function validateExtensionManifest(raw: unknown): ManifestValidationResult {
  const errors: string[] = [];

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['Manifest must be a non-null object'] };
  }

  const obj = raw as Record<string, unknown>;

  if (typeof obj.id !== 'string' || !/^[a-z][a-z0-9-]{1,47}$/.test(obj.id)) {
    errors.push('Invalid or missing "id" (must match ^[a-z][a-z0-9-]{1,47}$)');
  }

  if (typeof obj.extensionName !== 'string' || obj.extensionName.trim().length === 0) {
    errors.push('Invalid or missing "extensionName"');
  }

  if (typeof obj.version !== 'string' || !SEMVER_PATTERN.test(obj.version)) {
    errors.push('Invalid or missing "version" (must be semver e.g. 1.0.0)');
  }

  if (typeof obj.namespace !== 'string' || !NAMESPACE_PATTERN.test(obj.namespace)) {
    errors.push('Invalid or missing "namespace" (must match ^[a-z][a-z0-9_-]{1,31}$)');
  }

  if (obj.capabilities !== undefined) {
    if (!Array.isArray(obj.capabilities)) {
      errors.push('"capabilities" must be an array');
    } else {
      for (const cap of obj.capabilities) {
        if (typeof cap !== 'string' || !(ALLOWED_CAPABILITIES as readonly string[]).includes(cap)) {
          errors.push(`Unsupported capability: ${String(cap)}`);
        }
      }
    }
  }

  if (!Array.isArray(obj.hooks)) {
    errors.push('"hooks" must be an array of registered lifecycle hook names');
  } else {
    for (const hook of obj.hooks) {
      if (typeof hook !== 'string' || !(REGISTERED_LIFECYCLE_HOOKS as readonly string[]).includes(hook)) {
        errors.push(`Unregistered lifecycle hook: ${String(hook)}`);
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    manifest: {
      id: obj.id as string,
      extensionName: (obj.extensionName as string).trim(),
      version: obj.version as string,
      namespace: obj.namespace as string,
      minHostVersion: typeof obj.minHostVersion === 'string' ? obj.minHostVersion : undefined,
      capabilities: Array.isArray(obj.capabilities)
        ? (obj.capabilities as ExtensionCapability[])
        : [],
      hooks: obj.hooks as RegisteredHookName[],
    },
  };
}
