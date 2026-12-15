export type AlertBannerVariant = 'tp_roll' | 'chronoshrimp' | 'money_flies' | 'default';

export interface AlertSubscriptionRule {
  userId: string;
  topic: string;
  write_in_subject?: string;
  write_in_message?: string;
  alert_banner_variant?: AlertBannerVariant;
}

const SENSITIVE_CLIENT_KEYS = /^(salary|ssn|bank_routing|alert_email|token|password|secret|apiKey|api_key)$/i;

export function projectSidecarForClient(
  data: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (SENSITIVE_CLIENT_KEYS.test(k)) {
      out[k] = '[REDACTED]';
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = projectSidecarForClient(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}
