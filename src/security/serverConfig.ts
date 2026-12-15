import { loadStickyPrefs, saveStickyPrefs } from '../utils/stickyPrefs';

export const DEFAULT_GITHUB_PAGES_URL = 'https://t3hkitty.github.io/anymd/';

export interface ServerNetworkConfig {
  bind_address: string;
  port: number;
  always_open_github?: boolean;
  github_pages_url?: string;
  headless_server_mode?: boolean;
  lan_only_no_cloud?: boolean;
}

export const SERVER_CONFIG_KEY = 'anymd_server_network_config_v1';
export const DEFAULT_SERVER_CONFIG: ServerNetworkConfig = {
  bind_address: '127.0.0.1',
  port: 4173,
  always_open_github: false,
  github_pages_url: DEFAULT_GITHUB_PAGES_URL,
  headless_server_mode: false,
  lan_only_no_cloud: false,
};

const IPV4_RE = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
const IPV6_RE = /^[0-9a-fA-F:]+$/;

export function isValidBindAddress(ip: string): boolean {
  const trimmed = (ip || '').trim();
  if (!trimmed) return false;
  if (IPV4_RE.test(trimmed)) return true;
  if (trimmed.includes(':') && IPV6_RE.test(trimmed)) return true;
  return false;
}

export function isValidPort(port: number): boolean {
  return Number.isInteger(port) && port >= 1024 && port <= 65535;
}

export function validateServerConfig(cfg: ServerNetworkConfig): {
  ok: boolean;
  error?: string;
  nonLoopbackWarning: boolean;
} {
  if (!isValidBindAddress(cfg.bind_address)) {
    return {
      ok: false,
      error: `Invalid bind_address: "${cfg.bind_address}". Use 127.0.0.1, 0.0.0.0, or a valid IP literal.`,
      nonLoopbackWarning: false,
    };
  }
  if (!isValidPort(cfg.port)) {
    return {
      ok: false,
      error: `Invalid port: ${cfg.port}. Must be between 1024 and 65535.`,
      nonLoopbackWarning: false,
    };
  }
  const nonLoopbackWarning = cfg.bind_address.trim() !== '127.0.0.1' && cfg.bind_address.trim() !== '::1';
  return { ok: true, nonLoopbackWarning };
}

export function serializeServerConfigYaml(cfg: ServerNetworkConfig): string {
  return `bind_address: "${cfg.bind_address.trim()}"\nport: ${cfg.port}\n`;
}

export function parseServerConfigYaml(raw: string): ServerNetworkConfig {
  const ipMatch = raw.match(/bind_address:\s*["']?([^"'\r\n]+)["']?/i);
  const portMatch = raw.match(/port:\s*(\d+)/i);
  const bind_address = ipMatch ? ipMatch[1].trim() : DEFAULT_SERVER_CONFIG.bind_address;
  const port = portMatch ? Number(portMatch[1]) : DEFAULT_SERVER_CONFIG.port;
  return { bind_address, port };
}

export function loadServerConfig(): ServerNetworkConfig {
  return loadStickyPrefs<ServerNetworkConfig>(SERVER_CONFIG_KEY, DEFAULT_SERVER_CONFIG);
}

export function saveServerConfig(cfg: ServerNetworkConfig): boolean {
  return saveStickyPrefs<ServerNetworkConfig>(SERVER_CONFIG_KEY, cfg);
}

export interface NetworkInterfaceInfo {
  name: string;
  address: string;
  isLoopback: boolean;
  isPrivate: boolean;
  isPublic: boolean;
}

export function isPrivateIpv4(ip: string): boolean {
  const parts = ip.trim().split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  if (a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export function isRfc1918OrLoopbackIp(ip: string): boolean {
  const trimmed = (ip || '').trim();
  if (trimmed === '::1' || trimmed === 'localhost') return true;
  const parts = trimmed.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 127) return true;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

export function isClientIpAllowed(ip: string, lanOnlyNoCloud: boolean): boolean {
  if (!lanOnlyNoCloud) return true;
  return isRfc1918OrLoopbackIp(ip);
}

export function isPublicIpv4(ip: string): boolean {
  const trimmed = ip.trim();
  if (!/^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(trimmed)) {
    return false;
  }
  if (trimmed === '0.0.0.0') return false;
  return !isPrivateIpv4(trimmed);
}

export function detectPublicIpExposure(
  bindAddress: string,
  nics: NetworkInterfaceInfo[]
): { exposed: boolean; publicIps: string[] } {
  const trimmed = bindAddress.trim();
  if (trimmed === '0.0.0.0' || trimmed === '::') {
    const publicIps = nics
      .filter((n) => n.isPublic || isPublicIpv4(n.address))
      .map((n) => n.address);
    return { exposed: publicIps.length > 0, publicIps };
  }
  if (isPublicIpv4(trimmed)) {
    return { exposed: true, publicIps: [trimmed] };
  }
  return { exposed: false, publicIps: [] };
}

export const SERVER_URL_KEY = 'anymd_server_endpoint_url_v1';

export function normalizeServerUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export function normalizeGithubPagesUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_GITHUB_PAGES_URL;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    const href = parsed.toString();
    return href.endsWith('/') ? href : `${href}/`;
  } catch {
    return '';
  }
}

export function isValidGithubPagesUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function buildGithubLaunchUrl(pagesUrl: string, localServerUrl: string): string {
  const base = normalizeGithubPagesUrl(pagesUrl) || DEFAULT_GITHUB_PAGES_URL;
  const parsed = new URL(base);
  parsed.searchParams.set('server', normalizeServerUrl(localServerUrl));
  return parsed.toString();
}

export function extractServerUrlFromQuery(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    const raw = params.get('server');
    if (!raw) return null;
    const normalized = normalizeServerUrl(raw);
    return isValidServerUrl(normalized) ? normalized : null;
  } catch {
    return null;
  }
}

export function isValidServerUrl(raw: string): boolean {
  const normalized = normalizeServerUrl(raw);
  if (!normalized) return false;
  try {
    const parsed = new URL(normalized);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isAllowedCorsOrigin(origin: string): boolean {
  return /^(http:\/\/(127\.0\.0\.1|localhost)(:\d+)?|https:\/\/[a-zA-Z0-9-]+\.github\.io)$/.test(
    origin.trim()
  );
}

export function loadServerEndpointUrl(): string {
  return loadStickyPrefs<string>(SERVER_URL_KEY, 'http://127.0.0.1:4173');
}

export function saveServerEndpointUrl(url: string): boolean {
  const normalized = normalizeServerUrl(url);
  return saveStickyPrefs<string>(SERVER_URL_KEY, normalized);
}

export async function probeServerEndpoint(
  url: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ connected: boolean; mode: 'connected' | 'static-offline'; statusLabel: string }> {
  const normalized = normalizeServerUrl(url);
  if (!isValidServerUrl(normalized)) {
    return {
      connected: false,
      mode: 'static-offline',
      statusLabel: 'static-offline (invalid server URL)',
    };
  }
  try {
    const res = await fetchImpl(`${normalized}/api/health`);
    if (res.ok) {
      return {
        connected: true,
        mode: 'connected',
        statusLabel: `connected (${normalized})`,
      };
    }
    return {
      connected: false,
      mode: 'static-offline',
      statusLabel: `static-offline (HTTP ${res.status})`,
    };
  } catch {
    return {
      connected: false,
      mode: 'static-offline',
      statusLabel: 'static-offline (server unreachable)',
    };
  }
}

export function isDirectAdminRoute(loc: {
  search?: string;
  hash?: string;
  pathname?: string;
}): boolean {
  const search = (loc.search || '').trim();
  const hash = (loc.hash || '').trim().toLowerCase();
  const pathname = (loc.pathname || '').trim().toLowerCase().replace(/\/+$/, '');

  if (hash === '#admin') return true;
  if (pathname.endsWith('/anymdadmin') || pathname.endsWith('/admin')) return true;

  try {
    const params = new URLSearchParams(search);
    if (params.get('admin') === '1' || params.get('mode') === 'admin') {
      return true;
    }
  } catch {
    // Ignore malformed query
  }
  return false;
}

export function buildDirectAdminLink(baseUrl: string, serverUrl: string): string {
  const cleanBase = (baseUrl || DEFAULT_GITHUB_PAGES_URL).split('?')[0].split('#')[0];
  const parsed = new URL(cleanBase);
  parsed.searchParams.set('admin', '1');
  if (serverUrl && isValidServerUrl(serverUrl)) {
    parsed.searchParams.set('server', normalizeServerUrl(serverUrl));
  }
  return parsed.toString();
}
