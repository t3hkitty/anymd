import dgram from 'node:dgram';

export const DEFAULT_UDP_PORT = 41234;

export function buildBeaconPayload(opts = {}) {
  const apiPort = opts.apiPort ?? 5173;
  const udpPort = opts.udpPort ?? DEFAULT_UDP_PORT;
  return {
    app: 'anymd',
    port: apiPort,
    udpPort,
    bucketPath: '/api/v1/vaults/:vaultId/bucket',
    capabilities: ['bucket-read', 'sql-import', 'sidecar-roundtrip'],
    testMode: Boolean(opts.testMode),
  };
}

export function startLocalUdpBeacon(opts = {}) {
  if (!opts.testMode) {
    return null;
  }
  const udpPort = opts.udpPort ?? DEFAULT_UDP_PORT;
  const intervalMs = opts.intervalMs ?? 3000;
  const payload = Buffer.from(JSON.stringify(buildBeaconPayload(opts)), 'utf8');
  const socket = dgram.createSocket('udp4');

  const broadcast = () => {
    try {
      socket.send(payload, 0, payload.length, udpPort, '127.0.0.1');
    } catch {
      // Ignore transient send errors
    }
  };

  socket.bind(() => {
    socket.setBroadcast(true);
    broadcast();
  });

  const timer = setInterval(broadcast, intervalMs);
  return {
    stop() {
      clearInterval(timer);
      try {
        socket.close();
      } catch {
        // Ignore close errors
      }
    },
  };
}
