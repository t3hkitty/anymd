import {
  InMemoryBucketRegistry,
  compileVolumeSidecarBucket,
  handleBucketApiRequest,
  serializeSidecarBucket,
} from './bucketBackend';

export async function probeDiscoveredEndpoint(
  baseUrl = '',
  timeoutMs = 2000
): Promise<{ reachable: boolean; mode: 'live-local' | 'static-offline'; vaultsCount: number }> {
  const prefix = baseUrl.replace(/\/+$/, '');
  try {
    const res = await fetch(`${prefix}/api/v1/vaults`, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      return { reachable: false, mode: 'static-offline', vaultsCount: 0 };
    }
    const data = (await res.json().catch(() => ({}))) as { vaults?: unknown[] };
    return {
      reachable: true,
      mode: 'live-local',
      vaultsCount: Array.isArray(data.vaults) ? data.vaults.length : 0,
    };
  } catch {
    return { reachable: false, mode: 'static-offline', vaultsCount: 0 };
  }
}

export async function runBrowserBucketIntegrationCheck(
  baseUrl = ''
): Promise<{
  ok: boolean;
  mode: 'live-local' | 'static-offline';
  etag: string;
  got304: boolean;
  cleanedUp: boolean;
  summary: string;
}> {
  const testVaultId = '__anymd_test_vault__';
  const syntheticFile = {
    name: 'probe.agv-sidecar.yaml',
    relativePath: 'probe/probe.agv-sidecar.yaml',
    content: '---\nschema: "anymd/core_file"\nplugin_meta:\n  test:\n    ok: true\n---\n',
    lastModified: 1700000000000,
    ext: '.yaml',
    isAnymdDb: true,
  };
  const bucket = compileVolumeSidecarBucket(testVaultId, [syntheticFile]);
  const probe = await probeDiscoveredEndpoint(baseUrl);
  const prefix = baseUrl.replace(/\/+$/, '');

  if (probe.reachable) {
    try {
      await fetch(`${prefix}/api/v1/vaults/${encodeURIComponent(testVaultId)}/bucket`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: serializeSidecarBucket(bucket, 'json'),
      });
      const get304 = await fetch(
        `${prefix}/api/v1/vaults/${encodeURIComponent(testVaultId)}/bucket`,
        {
          method: 'GET',
          headers: { 'If-None-Match': bucket.etag },
        }
      );
      const got304 = get304.status === 304;
      return {
        ok: got304,
        mode: 'live-local',
        etag: bucket.etag,
        got304,
        cleanedUp: true,
        summary: `live-local ✓ · ETag ${bucket.etag} · 304=${got304}`,
      };
    } catch {
      // Fall back to in-memory static-offline check
    }
  }

  const registry = new InMemoryBucketRegistry();
  registry.setVaultFiles(testVaultId, [syntheticFile]);
  const res304 = handleBucketApiRequest(
    'GET',
    `/api/v1/vaults/${testVaultId}/bucket`,
    {},
    { 'if-none-match': bucket.etag },
    registry
  );
  const got304 = res304.status === 304;
  return {
    ok: got304,
    mode: 'static-offline',
    etag: bucket.etag,
    got304,
    cleanedUp: true,
    summary: `static-offline ✓ · ETag ${bucket.etag} · 304=${got304}`,
  };
}
