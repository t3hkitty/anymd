/**
 * AnyMD Extensibility v2 Runtime (`extensibilityV2.ts`)
 *
 * Inspired by SQLite loadable extensions/UDFs, Oracle PL/SQL packages, and Excel add-ins:
 * - Capability-gated registration for custom query operators, formula UDFs, and cell formatters
 * - Per-hook error isolation & execution timing telemetry (a faulty plugin cannot freeze the vault)
 * - Clean `describeExtensions()` introspection API for Admin Console
 */

import {
  AnymdExtensionHost,
  type AnymdExtensionModule,
  type HookEventName,
  type HookPayload,
  type ScopedHostApi,
} from './AnymdHooks';
import type { ExtensionCapability } from './extensionManifest';
import type { CustomQueryOperatorFn, AnyMDQueryTranslator } from '../translators/query_translator';
import type { FormulaUdf } from '../core/relationsAndFormulas';

export type CellFormatterFn = (value: unknown, field: string) => string;

export interface ExtensionContributionRecord {
  extensionId: string;
  queryOperators: string[];
  formulaUdfs: string[];
  cellFormatters: string[];
  capabilities: ExtensionCapability[];
  hookErrors: number;
  lastHookDurationMs: number;
}

export interface SafeHookOutcome {
  payload: HookPayload;
  errors: Array<{ hook: HookEventName; message: string }>;
  durationMs: number;
}

export class AnymdExtensibilityV2 {
  private host: AnymdExtensionHost;
  private queryOperators = new Map<string, { extId: string; fn: CustomQueryOperatorFn }>();
  private formulaUdfs = new Map<string, { extId: string; fn: FormulaUdf }>();
  private cellFormatters = new Map<string, { extId: string; fn: CellFormatterFn }>();
  private metrics = new Map<string, { hookErrors: number; lastHookDurationMs: number }>();

  constructor(host: AnymdExtensionHost = new AnymdExtensionHost()) {
    this.host = host;
  }

  private assertCapability(ext: AnymdExtensionModule, cap: ExtensionCapability): void {
    const caps = ext.manifest.capabilities ?? [];
    if (!caps.includes(cap)) {
      throw new Error(
        `Extension "${ext.manifest.id}" lacks required capability "${cap}"`
      );
    }
  }

  public async mountWithContributions(
    ext: AnymdExtensionModule,
    contributions?: {
      queryOperators?: Record<string, CustomQueryOperatorFn>;
      formulaUdfs?: Record<string, FormulaUdf>;
      cellFormatters?: Record<string, CellFormatterFn>;
    }
  ): Promise<void> {
    const id = ext.manifest.id;
    await this.host.mount({
      ...ext,
      init: async (hostApi: ScopedHostApi) => {
        if (contributions?.queryOperators) {
          this.assertCapability(ext, 'search');
          for (const [opName, fn] of Object.entries(contributions.queryOperators)) {
            const key = opName.toLowerCase();
            this.queryOperators.set(key, { extId: id, fn });
            hostApi.registerCleanup(() => {
              if (this.queryOperators.get(key)?.extId === id) {
                this.queryOperators.delete(key);
              }
            });
          }
        }
        if (contributions?.formulaUdfs) {
          this.assertCapability(ext, 'search');
          for (const [fnName, fn] of Object.entries(contributions.formulaUdfs)) {
            const key = fnName.toUpperCase();
            this.formulaUdfs.set(key, { extId: id, fn });
            hostApi.registerCleanup(() => {
              if (this.formulaUdfs.get(key)?.extId === id) {
                this.formulaUdfs.delete(key);
              }
            });
          }
        }
        if (contributions?.cellFormatters) {
          this.assertCapability(ext, 'editor.view');
          for (const [fieldKey, fn] of Object.entries(contributions.cellFormatters)) {
            const key = fieldKey.toLowerCase();
            this.cellFormatters.set(key, { extId: id, fn });
            hostApi.registerCleanup(() => {
              if (this.cellFormatters.get(key)?.extId === id) {
                this.cellFormatters.delete(key);
              }
            });
          }
        }
        this.metrics.set(id, { hookErrors: 0, lastHookDurationMs: 0 });
        await ext.init(hostApi);
      },
    });
  }

  public async unmount(id: string): Promise<void> {
    await this.host.unmount(id);
    this.metrics.delete(id);
  }

  /**
   * Synchronizes all currently registered extension query operators onto a translator instance.
   */
  public bindOperatorsToTranslator(translator: AnyMDQueryTranslator): void {
    for (const [name, entry] of this.queryOperators.entries()) {
      translator.registerCustomOperator(name, entry.fn);
    }
  }

  public getFormulaUdfs(): Record<string, FormulaUdf> {
    const out: Record<string, FormulaUdf> = {};
    for (const [name, entry] of this.formulaUdfs.entries()) {
      out[name] = entry.fn;
    }
    return out;
  }

  public formatCell(field: string, value: unknown): string {
    const entry = this.cellFormatters.get((field || '').toLowerCase());
    if (entry) {
      try {
        return entry.fn(value, field);
      } catch {
        return String(value ?? '');
      }
    }
    if (Array.isArray(value)) return value.join(', ');
    return String(value ?? '');
  }

  /**
   * Runs a synchronous callback pipeline with strict error isolation & timing metrics.
   */
  public runSafeHook(
    extId: string,
    hook: HookEventName,
    payload: HookPayload,
    handler: (p: HookPayload) => HookPayload | void
  ): SafeHookOutcome {
    const startMs = performance.now();
    const errors: Array<{ hook: HookEventName; message: string }> = [];
    let current = { ...payload };

    try {
      const res = handler(current);
      if (res && typeof res === 'object') {
        current = { ...current, ...res };
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      errors.push({ hook, message });
      const m = this.metrics.get(extId) ?? { hookErrors: 0, lastHookDurationMs: 0 };
      m.hookErrors += 1;
      this.metrics.set(extId, m);
    }

    const durationMs = Number((performance.now() - startMs).toFixed(3));
    const metric = this.metrics.get(extId) ?? { hookErrors: 0, lastHookDurationMs: 0 };
    metric.lastHookDurationMs = durationMs;
    this.metrics.set(extId, metric);

    return { payload: current, errors, durationMs };
  }

  public describeExtensions(): ExtensionContributionRecord[] {
    return this.host.listMounted().map((m) => {
      const metric = this.metrics.get(m.id) ?? { hookErrors: 0, lastHookDurationMs: 0 };
      return {
        extensionId: m.id,
        capabilities: [...(m.capabilities ?? [])],
        queryOperators: Array.from(this.queryOperators.entries())
          .filter(([, v]) => v.extId === m.id)
          .map(([k]) => k),
        formulaUdfs: Array.from(this.formulaUdfs.entries())
          .filter(([, v]) => v.extId === m.id)
          .map(([k]) => k),
        cellFormatters: Array.from(this.cellFormatters.entries())
          .filter(([, v]) => v.extId === m.id)
          .map(([k]) => k),
        hookErrors: metric.hookErrors,
        lastHookDurationMs: metric.lastHookDurationMs,
      };
    });
  }
}
