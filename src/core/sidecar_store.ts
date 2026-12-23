/**
 * AnyMD Sidecar Store (`sidecar_store.ts`)
 * Atomic Markdown / YAML sidecar reader & writer supporting Side-by-Side and Hidden .anymd/ modes.
 * Backed by AtomicWalStore (WAL redo journal, optimistic checksums, Bloom filter, snapshots).
 */

import { parseMarkdownNote, serializeMarkdownNote, type VaultNote } from './md-vault-engine/vaultEngine';
import { AtomicWalStore, MemoryStorageAdapter, type StorageAdapter } from './atomicJournal';
import { AnymdHookRegistry } from '../anymd-core/AnymdHooks';

export type SidecarMode = 'side-by-side' | 'anymd-subfolder';

export interface SidecarStoreOptions {
  mode: SidecarMode;
  rootPath: string;
  adapter?: StorageAdapter;
}

export class SidecarStore {
  private mode: SidecarMode;
  private rootPath: string;
  private wal: AtomicWalStore;

  constructor(options: SidecarStoreOptions) {
    this.mode = options.mode;
    this.rootPath = options.rootPath;
    this.wal = new AtomicWalStore(options.adapter ?? new MemoryStorageAdapter());
  }

  /**
   * Determine sidecar path based on placement mode (rejects path traversal).
   */
  public getSidecarPath(targetFilePath: string): string {
    const clean = (targetFilePath || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (clean.split('/').includes('..')) {
      throw new Error(`Path traversal rejected in SidecarStore: "${targetFilePath}"`);
    }
    if (this.mode === 'side-by-side') {
      return `${clean}.md`;
    }
    const lastSlash = clean.lastIndexOf('/');
    const dir = lastSlash !== -1 ? clean.substring(0, lastSlash) : '.';
    const filename = lastSlash !== -1 ? clean.substring(lastSlash + 1) : clean;
    return `${dir}/.anymd/${filename}.md`;
  }

  /**
   * Atomic write of sidecar note via WAL transaction (snapshot .bak -> stage -> verify -> commit).
   */
  public async atomicWriteSidecar(
    targetFilePath: string,
    note: VaultNote,
    expectedChecksum?: string | null
  ): Promise<boolean> {
    const sidecarPath = this.getSidecarPath(targetFilePath);
    const content = serializeMarkdownNote(note);
    const existing = this.wal.read(sidecarPath);
    this.wal.beginTransaction();
    if (existing !== null) {
      this.wal.stagePut(`${sidecarPath}.bak`, existing);
    }
    this.wal.stagePut(sidecarPath, content, expectedChecksum);
    this.wal.commitTransaction();
    AnymdHookRegistry.trigger('onSidecarWrite', {
      path: sidecarPath,
      bakPath: existing !== null ? `${sidecarPath}.bak` : null,
      targetFilePath,
    });
    return true;
  }

  /**
   * Read sidecar note from either provided raw content or persisted WAL storage.
   */
  public readSidecar(targetFilePath: string, rawContent?: string): VaultNote {
    const sidecarPath = this.getSidecarPath(targetFilePath);
    const text = rawContent ?? this.wal.read(sidecarPath) ?? '';
    return parseMarkdownNote(sidecarPath, text);
  }

  public getWal(): AtomicWalStore {
    return this.wal;
  }
}
