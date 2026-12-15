import type { AlertSubscriptionRule } from '../security/vaultPermissions';

export const IT_CROWD_ALERT_PRESETS: Record<string, Partial<AlertSubscriptionRule>> = {
  supply_closet: {
    topic: 'supply_closet',
    write_in_subject: 'Cardboard Tube PO Needed ({{vaultId}})',
    write_in_message: 'Item {{itemId}} is low in {{tierLabel}} at {{timestamp}}.',
    alert_banner_variant: 'tp_roll',
  },
  payroll_delay: {
    topic: 'payroll_delay',
    write_in_subject: 'Budget / Payroll Delay Notice ({{vaultId}})',
    write_in_message: 'Payroll batch {{itemId}} delayed under {{tierLabel}} at {{timestamp}}.',
    alert_banner_variant: 'money_flies',
  },
};
