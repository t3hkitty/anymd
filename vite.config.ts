import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import os from 'node:os';
import { spawn, type ChildProcess } from 'node:child_process';

// WebDAV CORS Proxy Middleware Plugin for Filejump, TorBox, Koofr & Remote Cloud Storage
export default defineConfig({
  base: './',
  server: {
    host: true,
    proxy: {
      '/rclone-rc': {
        target: 'http://127.0.0.1:5572',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/rclone-rc/, ''),
      },
    },
  },
  resolve: {
    alias: {
      '@lorik/shared-kawaii-ui': path.resolve(process.cwd(), 'src/shims/sharedKawaiiUi.tsx'),
    },
  },
  plugins: [
    react(),
    {
      name: 'webdav-cors-proxy',
      configureServer(server) {
        server.middlewares.use('/api/webdav-proxy', async (req, res) => {
          // Handle CORS preflight OPTIONS request
          if (req.method === 'OPTIONS') {
            res.statusCode = 200;
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PROPFIND, OPTIONS');
            res.setHeader('Access-Control-Allow-Headers', '*');
            res.end();
            return;
          }

          const rawTargetUrl = req.headers['x-target-url'];
          const targetUrl = Array.isArray(rawTargetUrl) ? rawTargetUrl[0] : rawTargetUrl;

          if (!targetUrl) {
            res.statusCode = 400;
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.end('Missing X-Target-Url header');
            return;
          }

          try {
            const rawAuth = req.headers['authorization'];
            const auth = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;
            const rawDepth = req.headers['depth'];
            const depth = Array.isArray(rawDepth) ? rawDepth[0] : rawDepth;

            const headers: Record<string, string> = {
              'User-Agent': 'Library-Companion-MD/3.8',
              'Accept': '*/*'
            };

            if (auth) headers['Authorization'] = auth;
            if (depth) headers['Depth'] = depth;

            // Forward request to remote WebDAV server with a strict 12-second timeout
            const response = await fetch(targetUrl, {
              method: req.method,
              headers,
              signal: AbortSignal.timeout(12000)
            });

            res.statusCode = response.status;
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Access-Control-Allow-Headers', '*');
            res.setHeader('Content-Type', response.headers.get('content-type') || 'text/xml');

            const body = await response.text();
            res.end(body);
          } catch (err: any) {
            res.statusCode = err.name === 'TimeoutError' || err.name === 'AbortError' ? 504 : 502;
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.end(JSON.stringify({
              error: err.name === 'TimeoutError' ? 'WebDAV Server Request Timed Out (12s)' : (err.message || 'WebDAV Proxy Error')
            }));
          }
        });
      }
    },
    {
      name: 'anymd-bucket-api',
      configureServer(server) {
        const bucketStore = new Map<string, { etag: string; json: string; total_items: number; generated_at: string }>();
        server.middlewares.use('/api/v1/vaults', async (req, res) => {
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
          res.setHeader('Access-Control-Allow-Headers', 'Content-Type, If-None-Match');
          if (req.method === 'OPTIONS') {
            res.statusCode = 204;
            res.end();
            return;
          }
          const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
          const subPath = reqUrl.pathname.replace(/\/+$/, '');
          if (req.method === 'GET' && (subPath === '' || subPath === '/')) {
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                vaults: Array.from(bucketStore.entries()).map(([vault_id, v]) => ({
                  vault_id,
                  total_items: v.total_items,
                  etag: v.etag,
                  generated_at: v.generated_at,
                })),
              })
            );
            return;
          }
          const mBucket = subPath.match(/^\/([^/]+)\/bucket$/);
          if (mBucket && req.method === 'PUT') {
            const vaultId = decodeURIComponent(mBucket[1]);
            const chunks: Buffer[] = [];
            for await (const c of req) chunks.push(Buffer.from(c));
            const raw = Buffer.concat(chunks).toString('utf8');
            const parsed = JSON.parse(raw || '{}') as { etag?: string; total_items?: number; generated_at?: string };
            bucketStore.set(vaultId, {
              etag: parsed.etag || '"anymd-0"',
              json: raw,
              total_items: parsed.total_items ?? 0,
              generated_at: parsed.generated_at || new Date().toISOString(),
            });
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, vault_id: vaultId }));
            return;
          }
          if (mBucket && req.method === 'GET') {
            const vaultId = decodeURIComponent(mBucket[1]);
            const entry = bucketStore.get(vaultId);
            if (!entry) {
              res.statusCode = 404;
              res.end(JSON.stringify({ error: `Vault not found: ${vaultId}` }));
              return;
            }
            if (req.headers['if-none-match'] === entry.etag) {
              res.statusCode = 304;
              res.setHeader('ETag', entry.etag);
              res.end();
              return;
            }
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('ETag', entry.etag);
            res.end(entry.json);
            return;
          }
          res.statusCode = 404;
          res.end(JSON.stringify({ error: 'Not found' }));
        });
      }
    },
    {
      name: 'auto-spawn-rclone-rc',
      configureServer(server) {
        let child: ChildProcess | null = null;
        const cleanup = () => {
          if (child && !child.killed) {
            try {
              child.kill();
            } catch {
              // Ignore cleanup errors
            }
            child = null;
          }
        };

        const socket = net.createConnection({ host: '127.0.0.1', port: 5572 });
        socket.once('connect', () => {
          socket.destroy();
        });
        socket.once('error', () => {
          socket.destroy();
          let lanIp = '192.168.1.129';
          for (const entries of Object.values(os.networkInterfaces())) {
            for (const entry of entries ?? []) {
              if (entry.family === 'IPv4' && !entry.internal) {
                lanIp = entry.address;
                break;
              }
            }
          }
          try {
            child = spawn(
              'rclone',
              [
                'rcd',
                '--rc-addr',
                '127.0.0.1:5572',
                '--rc-addr',
                `${lanIp}:5572`,
                '--rc-no-auth',
                '--rc-allow-origin=*',
                '--rc-serve',
              ],
              { stdio: 'ignore' }
            );
            child.on('error', () => {
              // Ignore ENOENT cleanly if rclone is not installed
              child = null;
            });
          } catch {
            child = null;
          }
        });

        server.httpServer?.once('close', cleanup);
        process.once('exit', cleanup);
      }
    },
    {
      name: 'ensure-nojekyll',
      closeBundle() {
        const outDir = path.resolve(process.cwd(), 'dist');
        if (fs.existsSync(outDir)) {
          fs.writeFileSync(path.join(outDir, '.nojekyll'), '');
        }
      }
    }
  ]
});
