import {
  projectSidecarForClient,
  type AlertBannerVariant,
  type AlertSubscriptionRule,
} from './vaultPermissions';

export interface QueuedAlertEvent {
  topic: string;
  userId: string;
  subject: string;
  message: string;
  alert_banner_variant: AlertBannerVariant;
  safeContext: Record<string, unknown>;
}

const SAFE_TOKENS = ['vaultId', 'topic', 'itemId', 'tierLabel', 'timestamp'] as const;

function interpolateSafeTokens(
  template: string,
  safeCtx: Record<string, unknown>
): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => {
    if (!SAFE_TOKENS.includes(key as (typeof SAFE_TOKENS)[number])) {
      return '[REDACTED]';
    }
    const val = safeCtx[key];
    return val !== undefined && val !== null ? String(val) : '';
  });
}

export function buildQueuedAlertEvent(
  rule: AlertSubscriptionRule,
  rawContext: Record<string, unknown>
): QueuedAlertEvent {
  const safeContext = projectSidecarForClient({
    ...rawContext,
    topic: rule.topic,
  });

  const subjectTpl = rule.write_in_subject?.trim() || `[${rule.topic}] Alert for {{itemId}}`;
  const messageTpl =
    rule.write_in_message?.trim() || `Vault {{vaultId}} triggered {{topic}} at {{timestamp}}.`;

  return {
    topic: rule.topic,
    userId: rule.userId,
    subject: interpolateSafeTokens(subjectTpl, safeContext),
    message: interpolateSafeTokens(messageTpl, safeContext),
    alert_banner_variant: rule.alert_banner_variant ?? 'default',
    safeContext,
  };
}
