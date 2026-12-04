/**
 * Clinic Care Design Tokens — Non-negotiable palette & semantic mapping.
 * Every UI component consumes these CSS custom properties or token constants.
 */
export const CLINIC_CARE_TOKENS = {
  colors: {
    primaryNavy: 'var(--cc-navy)',
    primaryBlue: 'var(--cc-blue)',
    brightBlue: 'var(--cc-bright-blue)',
    paleBlue: 'var(--cc-pale-blue)',
    softSlateSurface: 'var(--cc-slate-surface)',
    borderSlate: 'var(--cc-border-slate)',
    mainText: 'var(--cc-text-main)',
    mutedText: 'var(--cc-text-muted)',
    white: 'var(--cc-white)',
    success: 'var(--cc-success)',
    warning: 'var(--cc-warning)',
    error: 'var(--cc-error)',
  },
  fonts: {
    display: 'var(--cc-font-display)',
    body: 'var(--cc-font-body)',
    mono: 'var(--cc-font-mono)',
  },
} as const;

export const PALETTE_HEX = {
  primaryNavy: '#111827',
  primaryBlue: '#0284C7',
  brightBlue: '#0EA5E9',
  paleBlue: '#EFF6FF',
  softSlateSurface: '#F8FAFC',
  borderSlate: '#CBD5E1',
  mainText: '#1E293B',
  mutedText: '#64748B',
  white: '#FFFFFF',
  success: '#15803D',
  warning: '#B45309',
  error: '#B91C1C',
} as const;
