import React from 'react';
import type { AlertBannerVariant } from '../security/vaultPermissions';
import { loadFunIconsEnabled } from '../utils/stickyPrefs';

interface AlertBannerIconProps {
  variant?: AlertBannerVariant;
  funIcons?: boolean;
}

export const AlertBannerIcon: React.FC<AlertBannerIconProps> = ({
  variant = 'default',
  funIcons = loadFunIconsEnabled(),
}) => {
  if (!funIcons || variant === 'default') {
    return (
      <svg
        width="24"
        height="24"
        viewBox="0 0 24 24"
        data-icon="neutral_alert"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="10" fill="#151221" stroke="#8B5CF6" strokeWidth="1.5" />
        <line x1="12" y1="7" x2="12" y2="13" stroke="#C4B5FD" strokeWidth="2" strokeLinecap="round" />
        <circle cx="12" cy="16.5" r="1" fill="#C4B5FD" />
      </svg>
    );
  }

  if (variant === 'money_flies') {
    return (
      <svg
        width="28"
        height="28"
        viewBox="0 0 28 28"
        data-icon="money_flies"
        aria-hidden="true"
      >
        <rect x="4" y="13" width="18" height="11" rx="2.5" fill="#151221" stroke="#8B5CF6" strokeWidth="1.5" />
        <path d="M9 9 Q12 4 16 8" fill="none" stroke="#C4B5FD" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M16 6 Q20 2 23 6" fill="none" stroke="#34d399" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="13" cy="18.5" r="2" fill="#34d399" />
      </svg>
    );
  }

  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      data-icon={variant}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="10" fill="#151221" stroke="#C4B5FD" strokeWidth="1.5" />
    </svg>
  );
};
