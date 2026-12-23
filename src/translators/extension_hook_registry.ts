/**
 * AnyMD Extension Hook Registry (`extension_hook_registry.ts`)
 * Unified facade delegating pluggable lifecycle hooks (onFileDiscovered, onSidecarWrite,
 * onShardCompact, onQueryTranslate, onCloudSync) to `AnymdHookRegistry`.
 */

import {
  AnymdHookRegistry,
  type AnymdHookRegistryClass,
  type HookCallback,
  type HookPayload,
} from '../anymd-core/AnymdHooks';

export type HookEvent =
  | 'onFileDiscovered'
  | 'onSidecarWrite'
  | 'onShardCompact'
  | 'onQueryTranslate'
  | 'onCloudSync';

export class ExtensionHookRegistry {
  private readonly registry: AnymdHookRegistryClass;

  constructor(registry: AnymdHookRegistryClass = AnymdHookRegistry) {
    this.registry = registry;
  }

  public registerHook(event: HookEvent, callback: HookCallback): void {
    this.registry.register(event, callback);
  }

  public unregisterHook(event: HookEvent, callback: HookCallback): void {
    this.registry.unregister(event, callback);
  }

  public async triggerHook(event: HookEvent, payload: HookPayload): Promise<HookPayload> {
    return this.registry.triggerAsync(event, payload ?? {});
  }

  public listRegisteredHooks(): Record<string, number> {
    return this.registry.listRegisteredHooks();
  }
}
