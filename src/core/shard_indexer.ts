/**
 * AnyMD Sharded Directory Indexer (`shard_indexer.ts`)
 * Builds sharded index rollups (index_XXXX.yaml, manifest.yaml, backlinks_XXXX.yaml)
 * optimized for 1M+ files using fractal Hilbert/Morton keys and deterministic Merkle hashes.
 */

import type { FileMetadataSidecar, FolderIndexSidecar } from './md-vault-engine/sidecarDbEngine';
import {
  FractalShardIndex,
  createFractalEntry,
  deterministicDigest,
  type FractalIndexStats,
} from './fractalIndex';

export interface VaultManifest {
  manifestVersion: string;
  totalFiles: number;
  totalShards: number;
  lastShardUpdate: string;
  rootChecksum: string;
  shardChecksums: string[];
  fractalStats?: FractalIndexStats;
}

export interface DirtyShardDiff {
  dirtyShardIndices: number[];
  dirtyFractalAddresses: string[];
  unchangedCount: number;
}

export class ShardIndexer {
  private shardBatchSize: number;
  private lastFractalIndex: FractalShardIndex | null = null;

  constructor(shardBatchSize = 250) {
    this.shardBatchSize = Math.max(1, shardBatchSize);
  }

  /**
   * Build deterministic, Hilbert-ordered sharded index rollups from sidecars.
   */
  public buildShards(allSidecars: FileMetadataSidecar[]): {
    manifest: VaultManifest;
    shards: FolderIndexSidecar[];
    fractalIndex: FractalShardIndex;
  } {
    const fractalEntries = allSidecars.map((sc) =>
      createFractalEntry({
        id: sc.fileId,
        relPath: sc.originalFilename,
        mtimeMs: Date.parse(sc.lastIndexed) || 0,
        sizeBytes: sc.fileSize,
        primaryTag: sc.tags[0] ?? '',
        contentHash: sc.checksum || deterministicDigest(`${sc.fileId}:${sc.originalFilename}:${sc.fileSize}`),
      })
    );

    const fractalIndex = new FractalShardIndex({
      splitThreshold: Math.max(4, Math.min(256, this.shardBatchSize)),
    });
    fractalIndex.rebuild(fractalEntries);

    // Order sidecars along the Hilbert space-filling curve for superior locality
    const byId = new Map<string, FileMetadataSidecar>();
    for (const sc of allSidecars) byId.set(sc.fileId, sc);
    const orderedSidecars = fractalIndex
      .getHilbertOrdered()
      .map((e) => byId.get(e.id)!)
      .filter(Boolean);

    const shards: FolderIndexSidecar[] = [];
    const shardChecksums: string[] = [];
    const totalShards = Math.ceil(orderedSidecars.length / this.shardBatchSize) || 1;
    const nowIso = new Date().toISOString();

    for (let i = 0; i < totalShards; i++) {
      const batch = orderedSidecars.slice(i * this.shardBatchSize, (i + 1) * this.shardBatchSize);
      const shardHash = deterministicDigest(
        batch.map((f) => `${f.fileId}:${f.checksum}:${f.fileSize}`).join('|')
      );
      shardChecksums.push(shardHash);
      shards.push({
        indexVersion: '2.0.0',
        batchNumber: i + 1,
        itemsIndexed: batch.length,
        files: batch,
        updatedAt: nowIso,
      });
    }

    const fractalStats = fractalIndex.getStats();
    const manifest: VaultManifest = {
      manifestVersion: '2.0.0',
      totalFiles: allSidecars.length,
      totalShards,
      lastShardUpdate: nowIso,
      rootChecksum: `merkle-${fractalStats.rootMerkleHash}`,
      shardChecksums,
      fractalStats,
    };

    this.lastFractalIndex = fractalIndex;
    return { manifest, shards, fractalIndex };
  }

  /**
   * Computes which shards and fractal leaf addresses changed relative to a previous manifest/index.
   */
  public diffShards(
    prevManifest: VaultManifest,
    nextManifest: VaultManifest,
    prevFractalIndex?: FractalShardIndex,
    nextFractalIndex?: FractalShardIndex
  ): DirtyShardDiff {
    const dirtyShardIndices: number[] = [];
    const maxLen = Math.max(prevManifest.shardChecksums.length, nextManifest.shardChecksums.length);
    for (let i = 0; i < maxLen; i++) {
      if (prevManifest.shardChecksums[i] !== nextManifest.shardChecksums[i]) {
        dirtyShardIndices.push(i + 1);
      }
    }

    const baseFractal = prevFractalIndex ?? this.lastFractalIndex;
    const dirtyFractalAddresses =
      baseFractal && nextFractalIndex
        ? baseFractal.diffDirtyLeafAddresses(nextFractalIndex)
        : [];

    return {
      dirtyShardIndices,
      dirtyFractalAddresses,
      unchangedCount: Math.max(0, nextManifest.totalShards - dirtyShardIndices.length),
    };
  }
}
