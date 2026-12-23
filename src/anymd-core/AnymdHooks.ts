import type { YamlMetadataValue } from '../types/readerPlugins';
import {
  validateExtensionManifest,
  type ExtensionCapability,
  type ExtensionManifest,
  type RegisteredHookName,
} from './extensionManifest';
import { readPluginMeta, writePluginMeta } from './pluginMetaStore';

export type HookEventName =
  | RegisteredHookName
  | 'onCrmGiftUrlGenerated'
  | 'onNoteCreated'
  | 'onSidecarExport'
  | 'onPreBake'
  | 'onDocumentSaved';

export interface HookPayload {
  originalUrl?: string;
  affiliateId?: string;
  provider?: string;
  [key: string]: unknown;
}

export interface HookErrorRecord {
  event: HookEventName;
  message: string;
  timestamp: string;
}

export type HookCallback = (payload: HookPayload) => unknown;

export class AnymdHookRegistryClass {
  private hooks: Map<HookEventName, HookCallback[]> = new Map();
  public lastErrors: HookErrorRecord[] = [];

  register(event: HookEventName, callback: HookCallback): void {
    if (!this.hooks.has(event)) {
      this.hooks.set(event, []);
    }
    this.hooks.get(event)!.push(callback);
  }

  unregister(event: HookEventName, callback: HookCallback): void {
    const list = this.hooks.get(event);
    if (!list) return;
    this.hooks.set(
      event,
      list.filter((cb) => cb !== callback)
    );
  }

  trigger(event: HookEventName, payload: HookPayload): HookPayload {
    const callbacks = this.hooks.get(event) || [];
    let current = { ...payload };
    for (const cb of callbacks) {
      try {
        const res = cb(current);
        if (res && typeof res === 'object' && !(res instanceof Promise)) {
          current = { ...current, ...(res as Record<string, unknown>) };
        }
      } catch (err) {
        this.recordError(event, err);
      }
    }
    return current;
  }

  async triggerAsync(event: HookEventName, payload: HookPayload): Promise<HookPayload> {
    const callbacks = this.hooks.get(event) || [];
    let current = { ...payload };
    for (const cb of callbacks) {
      try {
        const res = await cb(current);
        if (res && typeof res === 'object') {
          current = { ...current, ...(res as Record<string, unknown>) };
        }
      } catch (err) {
        this.recordError(event, err);
      }
    }
    return current;
  }

  listRegisteredHooks(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [event, callbacks] of this.hooks.entries()) {
      out[event] = callbacks.length;
    }
    return out;
  }

  clearErrors(): void {
    this.lastErrors = [];
  }

  private recordError(event: HookEventName, err: unknown): void {
    const message = err instanceof Error ? err.message : String(err);
    this.lastErrors.push({
      event,
      message,
      timestamp: new Date().toISOString(),
    });
    if (this.lastErrors.length > 50) {
      this.lastErrors.shift();
    }
  }
}

export const AnymdHookRegistry = new AnymdHookRegistryClass();

export interface ScopedHostApi {
  readonly namespace: string;
  readonly capabilities: readonly ExtensionCapability[];
  registerHook: (event: RegisteredHookName, cb: HookCallback) => void;
  readPluginMeta: (markdown: string) => Record<string, YamlMetadataValue>;
  writePluginMeta: (
    markdown: string,
    patch: Record<string, YamlMetadataValue>
  ) => string;
  registerCleanup: (fn: () => void) => void;
}

export interface AnymdExtensionModule {
  manifest: ExtensionManifest;
  init: (hostApi: ScopedHostApi) => void | Promise<void>;
  destroy: () => void | Promise<void>;
}

interface MountedExtensionRecord {
  module: AnymdExtensionModule;
  registeredHooks: Array<{ event: RegisteredHookName; cb: HookCallback }>;
  cleanups: Array<() => void>;
}

/**
 * Extension host managing manifest validation, scoped hostApi injection,
 * and deterministic teardown on `unmount()` / `destroy()`.
 */
export class AnymdExtensionHost {
  private mounted = new Map<string, MountedExtensionRecord>();
  private registry: AnymdHookRegistryClass;

  constructor(registry: AnymdHookRegistryClass = AnymdHookRegistry) {
    this.registry = registry;
  }

  async mount(ext: AnymdExtensionModule): Promise<void> {
    const validation = validateExtensionManifest(ext.manifest);
    if (!validation.valid || !validation.manifest) {
      throw new Error(
        `Invalid extension manifest: ${validation.errors.join('; ')}`
      );
    }

    const manifest = validation.manifest;
    if (this.mounted.has(manifest.id)) {
      await this.unmount(manifest.id);
    }

    const record: MountedExtensionRecord = {
      module: ext,
      registeredHooks: [],
      cleanups: [],
    };

    const hostApi: ScopedHostApi = {
      namespace: manifest.namespace,
      capabilities: manifest.capabilities ?? [],
      registerHook: (event, cb) => {
        if (!manifest.hooks.includes(event)) {
          throw new Error(
            `Extension "${manifest.id}" attempted to register undeclared hook "${event}"`
          );
        }
        this.registry.register(event, cb);
        record.registeredHooks.push({ event, cb });
      },
      readPluginMeta: (markdown) => readPluginMeta(markdown, manifest.namespace),
      writePluginMeta: (markdown, patch) =>
        writePluginMeta(markdown, manifest.namespace, patch),
      registerCleanup: (fn) => {
        if (typeof fn === 'function') {
          record.cleanups.push(fn);
        }
      },
    };

    this.mounted.set(manifest.id, record);
    await ext.init(hostApi);
  }

  async unmount(id: string): Promise<void> {
    const record = this.mounted.get(id);
    if (!record) return;

    try {
      await record.module.destroy();
    } finally {
      for (const { event, cb } of record.registeredHooks) {
        this.registry.unregister(event, cb);
      }
      for (const cleanup of record.cleanups) {
        try {
          cleanup();
        } catch {
          // Ensure all cleanups run even if one throws
        }
      }
      this.mounted.delete(id);
    }
  }

  async unmountAll(): Promise<void> {
    const ids = Array.from(this.mounted.keys());
    for (const id of ids) {
      await this.unmount(id);
    }
  }

  listMounted(): ExtensionManifest[] {
    return Array.from(this.mounted.values()).map((r) => r.module.manifest);
  }
}
