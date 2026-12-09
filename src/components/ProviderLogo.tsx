import type { CloudProvider, FileLocationProvider } from '../types/skyvault';

interface ProviderLogoProps {
  provider: CloudProvider | FileLocationProvider | string;
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_CLASS: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'w-8 h-8 rounded-lg',
  md: 'w-10 h-10 rounded-xl',
  lg: 'w-12 h-12 rounded-xl',
};

const ICON_CLASS: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'w-4 h-4',
  md: 'w-5 h-5',
  lg: 'w-6 h-6',
};

export function ProviderLogo({ provider, size = 'md' }: ProviderLogoProps) {
  const boxCls = `${SIZE_CLASS[size]} border border-[var(--sv-border)] bg-[var(--sv-input-bg)] flex items-center justify-center shrink-0 select-none`;
  const svgCls = ICON_CLASS[size];

  if (provider === 'google_drive') {
    return (
      <div className={boxCls} aria-hidden="true">
        <svg viewBox="0 0 24 24" className={svgCls} fill="none">
          <path d="M9.4 4h5.2l5.7 9.8-2.6 4.5-5.7-9.8L9.4 4Z" fill="#FBBC04" />
          <path d="M3.7 13.8 9.4 4l2.6 4.5-5.7 9.8-2.6-4.5Z" fill="#34A853" />
          <path d="M6.3 18.3h11.4l2.6-4.5H8.9l-2.6 4.5Z" fill="#4285F4" />
        </svg>
      </div>
    );
  }

  if (provider === 'dropbox') {
    return (
      <div className={boxCls} aria-hidden="true">
        <svg viewBox="0 0 24 24" className={svgCls} fill="none">
          <path d="M7.5 4.2 3 7.1l4.5 2.9 4.5-2.9-4.5-2.9Z" fill="#0061FF" />
          <path d="M16.5 4.2 12 7.1l4.5 2.9L21 7.1l-4.5-2.9Z" fill="#0061FF" />
          <path d="M3 12.9l4.5 2.9 4.5-2.9-4.5-2.9L3 12.9Z" fill="#0061FF" />
          <path d="M12 12.9l4.5 2.9 4.5-2.9-4.5-2.9-4.5 2.9Z" fill="#0061FF" />
          <path d="M7.5 17.2 12 20l4.5-2.8-4.5-2.9-4.5 2.9Z" fill="#0061FF" />
        </svg>
      </div>
    );
  }

  if (provider === 'onedrive') {
    return (
      <div className={boxCls} aria-hidden="true">
        <svg viewBox="0 0 24 24" className={svgCls} fill="none">
          <path
            d="M9.6 8.3a4.6 4.6 0 0 1 8.4 1.6 3.4 3.4 0 0 1-.4 6.8H6.9a3.7 3.7 0 0 1-.4-7.4 4.5 4.5 0 0 1 3.1-1Z"
            fill="#0364B8"
          />
          <path
            d="M14.3 11.4a3.3 3.3 0 0 1 3.3 5.3H9.3a3 3 0 0 1 .4-5.9 3.6 3.6 0 0 1 4.6.6Z"
            fill="#28A8EA"
          />
        </svg>
      </div>
    );
  }

  if (provider === 'box') {
    return (
      <div className={boxCls} aria-hidden="true">
        <svg viewBox="0 0 24 24" className={svgCls} fill="none">
          <rect x="3" y="4" width="18" height="16" rx="4" fill="#0061D5" />
          <text
            x="12"
            y="15"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="system-ui, sans-serif"
          >
            box
          </text>
        </svg>
      </div>
    );
  }

  if (provider === 'sky_vault' || provider === 'skyvault_paid' || provider === 'starter') {
    return (
      <div className={boxCls} aria-hidden="true">
        <svg viewBox="0 0 24 24" className={svgCls} fill="none">
          <path
            d="M12 3.2 19 6.3v5.4c0 4.5-2.9 8.2-7 9.6-4.1-1.4-7-5.1-7-9.6V6.3l7-3.1Z"
            fill="var(--sv-accent)"
          />
          <path
            d="M9.5 12.2 11.4 14l3.6-3.8"
            stroke="var(--sv-accent-text)"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    );
  }

  return (
    <div className={boxCls} aria-hidden="true">
      <svg viewBox="0 0 24 24" className={svgCls} fill="none">
        <rect x="4" y="6" width="16" height="4" rx="1.5" stroke="var(--sv-text-secondary)" strokeWidth="1.6" />
        <path
          d="M5.5 10v7a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5v-7M10 13.5h4"
          stroke="var(--sv-text-secondary)"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
