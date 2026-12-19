/**
 * AnyMD Fractal Spatial-Key & Z-Order / Hilbert Sharding Engine (`fractalIndex.ts`)
 *
 * Applies fractal math to local-only flat-file database storage & retrieval:
 * - Morton (Z-order) bit-interleaving for locality-preserving multi-dimensional keys
 * - 2D Hilbert curve encoding (superior neighbor clustering over Z-order)
 * - Self-similar recursive Quadtree / fractal shard splitting & coalescing
 * - Deterministic Merkle-style content digests (replaces non-deterministic hashes)
 * - Bounding-box pruning so range queries skip entire untouched shard subtrees
 */

export interface FractalPoint3D {
  /** Normalized bucket coordinate [0..maxCoord] for modification time */
  mtimeBucket: number;
  /** Normalized bucket coordinate [0..maxCoord] for primary tag/area hash */
  tagBucket: number;
  /** Normalized bucket coordinate [0..maxCoord] for byte size (log-scaled) */
  sizeBucket: number;
}

export interface FractalRecordEntry {
  id: string;
  relPath: string;
  mtimeMs: number;
  sizeBytes: number;
  primaryTag: string;
  /** Deterministic content digest of record metadata/body */
  contentHash: string;
  /** Morton (Z-order) 30-bit spatial key (10 bits per axis) */
  mortonKey: number;
  /** 2D Hilbert curve index over (mtimeBucket, tagBucket) for linear clustering */
  hilbertKey: number;
  /** Quadtree address path e.g. "0.3.1.2" (self-similar fractal prefix) */
  fractalAddress: string;
}

export interface FractalShardNode {
  address: string;
  depth: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  /** Merkle hash over children or sorted entry hashes */
  merkleHash: string;
  count: number;
  entries?: FractalRecordEntry[];
  children?: FractalShardNode[];
}

export interface FractalIndexStats {
  totalRecords: number;
  leafShards: number;
  internalNodes: number;
  maxDepth: number;
  avgLeafFill: number;
  skewRatio: number;
  rootMerkleHash: string;
  /** Estimated compression/pruning gain: ratio of addressable space partitioned */
  fractalDimensionEstimate: number;
}

export interface FractalIndexOptions {
  /** Split a leaf shard once it holds more than this many entries (default 64) */
  splitThreshold?: number;
  /** Maximum recursive subdivision depth (default 8) */
  maxDepth?: number;
  /** Epoch baseline for mtime bucketing (default 2020-01-01) */
  epochMs?: number;
}

const DEFAULT_SPLIT_THRESHOLD = 64;
const DEFAULT_MAX_DEPTH = 8;
const DEFAULT_EPOCH_MS = Date.UTC(2020, 0, 1);
const AXIS_MAX = 1023; // 10 bits per axis -> 30-bit Morton key (safe signed/unsigned JS int)
const HILBERT_ORDER = 1024; // power of 2 (2^10)

/**
 * Pure-JS deterministic 64-bit FNV-1a-like hex digest (zero Node crypto dependency,
 * works identically in browser, WebView2, Node, and offline static builds).
 */
export function deterministicDigest(input: string): string {
  let h1 = 0x811c9dc5 >>> 0;
  let h2 = 0x9e3779b9 >>> 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (ch + ((i << 3) ^ (h1 >>> 16))) >>> 0;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

/**
 * Maps any arbitrary string (tag, folder, schema) into a deterministic bucket [0..AXIS_MAX].
 */
export function hashToBucket(value: string, maxCoord = AXIS_MAX): number {
  const norm = (value || '').trim().toLowerCase();
  if (!norm) return 0;
  let h = 2166136261 >>> 0;
  for (let i = 0; i < norm.length; i++) {
    h ^= norm.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h % (maxCoord + 1);
}

/**
 * Log-scales byte size (0 B .. 10+ GB) into [0..AXIS_MAX] using self-similar logarithmic tiers.
 */
export function scaleSizeToBucket(sizeBytes: number, maxCoord = AXIS_MAX): number {
  const safe = Math.max(0, Number.isFinite(sizeBytes) ? sizeBytes : 0);
  if (safe === 0) return 0;
  // log2(10 GB) ~= 33.2
  const scaled = Math.min(1, Math.log2(safe + 1) / 34);
  return Math.round(scaled * maxCoord);
}

/**
 * Maps epoch milliseconds into a clamped bucket [0..AXIS_MAX].
 * Spans ~16 years at ~5.7-day resolution per bucket; preserves strict temporal ordering.
 */
export function scaleMtimeToBucket(
  mtimeMs: number,
  epochMs = DEFAULT_EPOCH_MS,
  maxCoord = AXIS_MAX
): number {
  const safe = Number.isFinite(mtimeMs) ? mtimeMs : epochMs;
  const spanMs = 16 * 365.25 * 24 * 60 * 60 * 1000;
  const ratio = Math.max(0, Math.min(1, (safe - epochMs) / spanMs));
  return Math.round(ratio * maxCoord);
}

/**
 * Spreads 10 bits of x so each bit is separated by two zero bits (for 3D Morton encoding).
 */
function expandBits10(v: number): number {
  let x = v & 0x3ff;
  x = (x | (x << 16)) & 0x030000ff;
  x = (x | (x << 8)) & 0x0300f00f;
  x = (x | (x << 4)) & 0x030c30c3;
  x = (x | (x << 2)) & 0x09249249;
  return x >>> 0;
}

/**
 * Computes a 30-bit 3D Morton (Z-order) space-filling curve index.
 * Nearby points in (mtime, tag, size) space map to nearby integer keys.
 */
export function encodeMorton3D(point: FractalPoint3D): number {
  const x = Math.max(0, Math.min(AXIS_MAX, Math.floor(point.mtimeBucket)));
  const y = Math.max(0, Math.min(AXIS_MAX, Math.floor(point.tagBucket)));
  const z = Math.max(0, Math.min(AXIS_MAX, Math.floor(point.sizeBucket)));
  return (expandBits10(x) | (expandBits10(y) << 1) | (expandBits10(z) << 2)) >>> 0;
}

/**
 * Compacts every third bit back down into a 10-bit integer (inverse of expandBits10).
 */
function compactBits10(v: number): number {
  let x = v & 0x09249249;
  x = (x | (x >>> 2)) & 0x030c30c3;
  x = (x | (x >>> 4)) & 0x0300f00f;
  x = (x | (x >>> 8)) & 0x030000ff;
  x = (x | (x >>> 16)) & 0x000003ff;
  return x >>> 0;
}

export function decodeMorton3D(key: number): FractalPoint3D {
  const safe = key >>> 0;
  return {
    mtimeBucket: compactBits10(safe),
    tagBucket: compactBits10(safe >>> 1),
    sizeBucket: compactBits10(safe >>> 2),
  };
}

/**
 * Encodes 2D coordinates (x, y) in [0..n-1] (n power of 2) onto a Hilbert space-filling curve.
 * Eliminates the diagonal jump discontinuity of Z-order curves for tighter shard clustering.
 */
export function encodeHilbert2D(xInput: number, yInput: number, n = HILBERT_ORDER): number {
  let x = Math.max(0, Math.min(n - 1, Math.floor(xInput)));
  let y = Math.max(0, Math.min(n - 1, Math.floor(yInput)));
  let d = 0;

  for (let s = n >> 1; s > 0; s >>= 1) {
    const rx = (x & s) > 0 ? 1 : 0;
    const ry = (y & s) > 0 ? 1 : 0;
    d += s * s * ((3 * rx) ^ ry);

    if (ry === 0) {
      if (rx === 1) {
        x = n - 1 - x;
        y = n - 1 - y;
      }
      const tmp = x;
      x = y;
      y = tmp;
    }
  }
  return d;
}

/**
 * Golden-ratio Fibonacci compaction tier calculator:
 * self-similar tier sizes (e.g. 64, 104, 168, 272, 440, ...) that avoid cliff rebalances.
 */
export function goldenCompactionTierSize(tier: number, baseSize = DEFAULT_SPLIT_THRESHOLD): number {
  const phi = 1.618033988749895;
  const safeTier = Math.max(0, Math.floor(tier));
  return Math.max(baseSize, Math.round(baseSize * Math.pow(phi, safeTier)));
}

/**
 * Builds a fractal spatial-key entry for a single vault record.
 */
export function createFractalEntry(input: {
  id: string;
  relPath: string;
  mtimeMs: number;
  sizeBytes: number;
  primaryTag?: string;
  contentHash?: string;
  epochMs?: number;
}): FractalRecordEntry {
  const primaryTag = (input.primaryTag ?? '').trim().toLowerCase();
  const mtimeBucket = scaleMtimeToBucket(input.mtimeMs, input.epochMs);
  const tagBucket = hashToBucket(primaryTag);
  const sizeBucket = scaleSizeToBucket(input.sizeBytes);
  const mortonKey = encodeMorton3D({ mtimeBucket, tagBucket, sizeBucket });
  const hilbertKey = encodeHilbert2D(mtimeBucket, tagBucket);
  const contentHash =
    input.contentHash ??
    deterministicDigest(
      `${input.id}|${input.relPath}|${input.mtimeMs}|${input.sizeBytes}|${primaryTag}`
    );

  return {
    id: input.id,
    relPath: input.relPath,
    mtimeMs: input.mtimeMs,
    sizeBytes: input.sizeBytes,
    primaryTag,
    contentHash,
    mortonKey,
    hilbertKey,
    fractalAddress: '0',
  };
}

/**
 * Computes the quadrant index (0..3) and sub-bounds inside a 2D quadtree cell.
 */
function quadrantBounds(
  node: Pick<FractalShardNode, 'minX' | 'maxX' | 'minY' | 'maxY'>,
  quad: 0 | 1 | 2 | 3
): { minX: number; maxX: number; minY: number; maxY: number } {
  const midX = Math.floor((node.minX + node.maxX) / 2);
  const midY = Math.floor((node.minY + node.maxY) / 2);
  if (quad === 0) return { minX: node.minX, maxX: midX, minY: node.minY, maxY: midY };
  if (quad === 1) return { minX: midX + 1, maxX: node.maxX, minY: node.minY, maxY: midY };
  if (quad === 2) return { minX: node.minX, maxX: midX, minY: midY + 1, maxY: node.maxY };
  return { minX: midX + 1, maxX: node.maxX, minY: midY + 1, maxY: node.maxY };
}

function buildQuadNode(
  entries: FractalRecordEntry[],
  address: string,
  depth: number,
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  splitThreshold: number,
  maxDepth: number,
  epochMs: number
): FractalShardNode {
  const canSplit =
    entries.length > splitThreshold &&
    depth < maxDepth &&
    bounds.maxX > bounds.minX &&
    bounds.maxY > bounds.minY;

  if (!canSplit) {
    const sorted = [...entries].sort((a, b) => a.hilbertKey - b.hilbertKey || a.id.localeCompare(b.id));
    for (const e of sorted) {
      e.fractalAddress = address;
    }
    const merkleHash = deterministicDigest(
      sorted.map((e) => `${e.id}:${e.contentHash}`).join('|')
    );
    return {
      address,
      depth,
      ...bounds,
      merkleHash,
      count: sorted.length,
      entries: sorted,
    };
  }

  const midX = Math.floor((bounds.minX + bounds.maxX) / 2);
  const midY = Math.floor((bounds.minY + bounds.maxY) / 2);
  const buckets: [
    FractalRecordEntry[],
    FractalRecordEntry[],
    FractalRecordEntry[],
    FractalRecordEntry[],
  ] = [[], [], [], []];

  for (const e of entries) {
    const x = scaleMtimeToBucket(e.mtimeMs, epochMs);
    const y = hashToBucket(e.primaryTag);
    const q = ((y > midY ? 2 : 0) + (x > midX ? 1 : 0)) as 0 | 1 | 2 | 3;
    buckets[q].push(e);
  }

  const children: FractalShardNode[] = ([0, 1, 2, 3] as const).map((q) =>
    buildQuadNode(
      buckets[q],
      `${address}.${q}`,
      depth + 1,
      quadrantBounds(bounds, q),
      splitThreshold,
      maxDepth,
      epochMs
    )
  );

  const merkleHash = deterministicDigest(
    children.map((c) => `${c.address}:${c.merkleHash}:${c.count}`).join('|')
  );

  return {
    address,
    depth,
    ...bounds,
    merkleHash,
    count: entries.length,
    children,
  };
}

/**
 * Self-similar Fractal Quadtree Index for fast local-only sharding, range pruning,
 * and Merkle-tree diff detection (only changed shard subtrees need re-indexing/syncing).
 */
export class FractalShardIndex {
  private readonly splitThreshold: number;
  private readonly maxDepth: number;
  private readonly epochMs: number;
  private root: FractalShardNode;
  private entryMap = new Map<string, FractalRecordEntry>();

  constructor(options: FractalIndexOptions = {}) {
    this.splitThreshold = Math.max(2, options.splitThreshold ?? DEFAULT_SPLIT_THRESHOLD);
    this.maxDepth = Math.max(1, Math.min(10, options.maxDepth ?? DEFAULT_MAX_DEPTH));
    this.epochMs = options.epochMs ?? DEFAULT_EPOCH_MS;
    this.root = buildQuadNode(
      [],
      '0',
      0,
      { minX: 0, maxX: AXIS_MAX, minY: 0, maxY: AXIS_MAX },
      this.splitThreshold,
      this.maxDepth,
      this.epochMs
    );
  }

  public rebuild(entries: FractalRecordEntry[]): FractalShardNode {
    this.entryMap.clear();
    const cloned = entries.map((e) => {
      const copy = { ...e };
      this.entryMap.set(copy.id, copy);
      return copy;
    });
    this.root = buildQuadNode(
      cloned,
      '0',
      0,
      { minX: 0, maxX: AXIS_MAX, minY: 0, maxY: AXIS_MAX },
      this.splitThreshold,
      this.maxDepth,
      this.epochMs
    );
    return this.root;
  }

  public getRoot(): FractalShardNode {
    return this.root;
  }

  public getEntry(id: string): FractalRecordEntry | undefined {
    return this.entryMap.get(id);
  }

  /**
   * Returns entries sorted along the Hilbert curve for maximum cache locality.
   */
  public getHilbertOrdered(): FractalRecordEntry[] {
    return Array.from(this.entryMap.values()).sort(
      (a, b) => a.hilbertKey - b.hilbertKey || a.id.localeCompare(b.id)
    );
  }

  /**
   * Range query pruned by quadtree bounding boxes.
   * Returns both matched records and count of visited/pruned shards for telemetry.
   */
  public queryByMtimeRange(
    minMtimeMs: number,
    maxMtimeMs: number
  ): { matches: FractalRecordEntry[]; visitedShards: number; prunedShards: number } {
    const minX = scaleMtimeToBucket(minMtimeMs, this.epochMs);
    const maxX = scaleMtimeToBucket(maxMtimeMs, this.epochMs);
    const matches: FractalRecordEntry[] = [];
    let visitedShards = 0;
    let prunedShards = 0;

    const visit = (node: FractalShardNode): void => {
      if (node.maxX < minX || node.minX > maxX || node.count === 0) {
        prunedShards += 1;
        return;
      }
      visitedShards += 1;
      if (node.children && node.children.length > 0) {
        for (const child of node.children) visit(child);
        return;
      }
      for (const e of node.entries ?? []) {
        if (e.mtimeMs >= minMtimeMs && e.mtimeMs <= maxMtimeMs) {
          matches.push(e);
        }
      }
    };

    visit(this.root);
    return { matches, visitedShards, prunedShards };
  }

  /**
   * Compares this index against another Merkle tree snapshot and returns ONLY
   * the leaf fractal addresses whose hashes differ (incremental dirty-shard detection).
   */
  public diffDirtyLeafAddresses(other: FractalShardIndex): string[] {
    const dirty: string[] = [];

    const compare = (a: FractalShardNode | undefined, b: FractalShardNode | undefined): void => {
      if (!a && !b) return;
      if (!a && b) {
        this.collectLeaves(b, dirty);
        return;
      }
      if (a && !b) {
        this.collectLeaves(a, dirty);
        return;
      }
      if (a!.merkleHash === b!.merkleHash) return;
      if (a!.children && b!.children) {
        for (let i = 0; i < 4; i++) {
          compare(a!.children[i], b!.children[i]);
        }
        return;
      }
      if (a!.children && !b!.children) {
        this.collectLeaves(a!, dirty);
        dirty.push(b!.address);
        return;
      }
      if (!a!.children && b!.children) {
        dirty.push(a!.address);
        this.collectLeaves(b!, dirty);
        return;
      }
      dirty.push(a!.address);
    };

    compare(this.root, other.getRoot());
    return Array.from(new Set(dirty)).sort();
  }

  private collectLeaves(node: FractalShardNode, out: string[]): void {
    if (node.children && node.children.length > 0) {
      for (const child of node.children) this.collectLeaves(child, out);
      return;
    }
    if (node.count > 0) out.push(node.address);
  }

  /**
   * Computes structural health, shard skew, and box-counting fractal dimension estimate.
   */
  public getStats(): FractalIndexStats {
    let leafShards = 0;
    let internalNodes = 0;
    let maxDepth = 0;
    const leafSizes: number[] = [];
    const occupiedByDepth = new Map<number, number>();

    const walk = (node: FractalShardNode): void => {
      if (node.depth > maxDepth) maxDepth = node.depth;
      if (node.count > 0) {
        occupiedByDepth.set(node.depth, (occupiedByDepth.get(node.depth) ?? 0) + 1);
      }
      if (node.children && node.children.length > 0) {
        internalNodes += 1;
        for (const c of node.children) walk(c);
      } else {
        leafShards += 1;
        if (node.count > 0) leafSizes.push(node.count);
      }
    };

    walk(this.root);
    const total = this.root.count;
    const avgLeafFill =
      leafSizes.length > 0
        ? leafSizes.reduce((s, n) => s + n, 0) / leafSizes.length
        : 0;
    const maxLeaf = leafSizes.length > 0 ? Math.max(...leafSizes) : 0;
    const skewRatio = avgLeafFill > 0 ? Number((maxLeaf / avgLeafFill).toFixed(2)) : 1;

    // Box-counting dimension estimate: D ~= log(N_occupied(d)) / log(2^d)
    let fractalDimensionEstimate = 0;
    if (maxDepth > 0) {
      const nOcc = occupiedByDepth.get(maxDepth) ?? 1;
      fractalDimensionEstimate = Number(
        (Math.log(Math.max(1, nOcc)) / Math.log(Math.pow(2, maxDepth))).toFixed(3)
      );
    }

    return {
      totalRecords: total,
      leafShards,
      internalNodes,
      maxDepth,
      avgLeafFill: Number(avgLeafFill.toFixed(2)),
      skewRatio,
      rootMerkleHash: this.root.merkleHash,
      fractalDimensionEstimate,
    };
  }
}
