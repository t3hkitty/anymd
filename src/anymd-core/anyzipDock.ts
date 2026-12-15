export const ANYZIP_NAMESPACE = 'anyzip' as const;
export const MASSIVE_FILE_THRESHOLD_BYTES = 200 * 1024 * 1024;
export const DEFAULT_ANYZIP_READY = false;

export interface MassiveFileCandidateResult {
  anyzipCandidate: boolean;
  anyzipRecordCreated: boolean;
  notice?: string;
  anyzipRecord?: {
    schema: 'anyzip/massive_file';
    file_name: string;
    source_path: string;
    size: number;
  };
}

export function evaluateMassiveFileAnyZipCandidate(
  file: { name: string; relativePath: string; size?: number },
  isAnyZipReady: boolean = DEFAULT_ANYZIP_READY
): MassiveFileCandidateResult {
  const size = typeof file.size === 'number' ? file.size : 0;
  if (size < MASSIVE_FILE_THRESHOLD_BYTES) {
    return { anyzipCandidate: false, anyzipRecordCreated: false };
  }
  if (!isAnyZipReady) {
    return {
      anyzipCandidate: true,
      anyzipRecordCreated: false,
      notice:
        'Massive file (>=200 MB) detected — AnyZip record deferred until AnyZip builder is ready',
    };
  }
  return {
    anyzipCandidate: true,
    anyzipRecordCreated: true,
    anyzipRecord: {
      schema: 'anyzip/massive_file',
      file_name: file.name,
      source_path: file.relativePath,
      size,
    },
  };
}

export type AnymdzEntryKind =
  | 'manifest'
  | 'records'
  | 'sidecars'
  | 'config'
  | 'indexes'
  | 'inbox'
  | 'receipts'
  | 'audits';

export interface AnymdzContainerAdapter {
  listEntries: () => Promise<string[]>;
  readEntry: (entryPath: string) => Promise<string | null>;
  writeEntry: (entryPath: string, content: string) => Promise<void>;
  deleteEntry: (entryPath: string) => Promise<void>;
}

/**
 * In-memory static-offline fallback adapter used when no native/local
 * .anymdz archive bridge is mounted (e.g. GitHub Pages static hosting).
 */
class StaticOfflineAnymdzAdapter implements AnymdzContainerAdapter {
  private entries = new Map<string, string>();

  async listEntries(): Promise<string[]> {
    return Array.from(this.entries.keys()).sort();
  }

  async readEntry(entryPath: string): Promise<string | null> {
    return this.entries.get(entryPath) ?? null;
  }

  async writeEntry(entryPath: string, content: string): Promise<void> {
    this.entries.set(entryPath, content);
  }

  async deleteEntry(entryPath: string): Promise<void> {
    this.entries.delete(entryPath);
  }
}

/**
 * Docking boundary for AnyZip and `.anymdz` plain-text ZIP container operations.
 */
export class AnyZipDock {
  private liveAdapter: AnymdzContainerAdapter | null = null;
  private fallbackAdapter = new StaticOfflineAnymdzAdapter();

  mountAdapter(adapter: AnymdzContainerAdapter): void {
    this.liveAdapter = adapter;
  }

  unmountAdapter(): void {
    this.liveAdapter = null;
  }

  getMode(): 'live' | 'static-offline' {
    return this.liveAdapter ? 'live' : 'static-offline';
  }

  getAdapter(): AnymdzContainerAdapter {
    return this.liveAdapter ?? this.fallbackAdapter;
  }
}

export const defaultAnyZipDock = new AnyZipDock();
