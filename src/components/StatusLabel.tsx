import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from 'lucide-react';

export type SemanticTone = 'success' | 'warning' | 'error' | 'info' | 'neutral';

interface StatusLabelProps {
  tone: SemanticTone;
  label: string;
}

const TONE_STYLE: Record<SemanticTone, { color: string; borderColor: string; backgroundColor: string }> = {
  success: {
    color: 'var(--cc-success)',
    borderColor: 'var(--cc-border-slate)',
    backgroundColor: 'var(--cc-white)',
  },
  warning: {
    color: 'var(--cc-warning)',
    borderColor: 'var(--cc-border-slate)',
    backgroundColor: 'var(--cc-white)',
  },
  error: {
    color: 'var(--cc-error)',
    borderColor: 'var(--cc-border-slate)',
    backgroundColor: 'var(--cc-white)',
  },
  info: {
    color: 'var(--cc-blue)',
    borderColor: 'var(--cc-border-slate)',
    backgroundColor: 'var(--cc-pale-blue)',
  },
  neutral: {
    color: 'var(--cc-text-muted)',
    borderColor: 'var(--cc-border-slate)',
    backgroundColor: 'var(--cc-slate-surface)',
  },
};

export function StatusLabel({ tone, label }: StatusLabelProps) {
  const style = TONE_STYLE[tone];
  const Icon =
    tone === 'success'
      ? CheckCircle2
      : tone === 'warning'
      ? AlertTriangle
      : tone === 'error'
      ? ShieldAlert
      : Info;

  return (
    <span
      className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium border whitespace-nowrap shrink-0"
      style={style}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
