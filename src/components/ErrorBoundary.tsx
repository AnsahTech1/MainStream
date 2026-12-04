import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ShieldAlert } from 'lucide-react';
import { FIREBASE_PROJECT_ID, FIRESTORE_DATABASE_ID } from '../firebase.ts';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
  isQuotaError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
    isQuotaError: false,
  };

  public static getDerivedStateFromError(error: Error): State {
    const raw = error.message || 'An unexpected error occurred.';
    let parsedMessage = raw;
    try {
      const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
      if (parsed && parsed.error) {
        parsedMessage = `${parsed.operationType || 'operation'} on ${parsed.path || 'Firestore'}: ${parsed.error}`;
      }
    } catch {
      // Plain error message
    }
    const isQuotaError = parsedMessage.toLowerCase().includes('quota exceeded');
    return {
      hasError: true,
      message: parsedMessage,
      isQuotaError,
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Clinic Care ErrorBoundary caught error:', error, info);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div
          className="min-h-screen flex items-center justify-center p-6"
          style={{ backgroundColor: 'var(--cc-slate-surface)', color: 'var(--cc-text-main)' }}
        >
          <div
            role="alert"
            className="max-w-lg w-full rounded-md border p-6 space-y-4"
            style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-error)' }}
          >
            <div className="flex items-center gap-2.5">
              <ShieldAlert className="w-5 h-5 shrink-0" style={{ color: 'var(--cc-error)' }} aria-hidden="true" />
              <h1 className="text-base font-semibold" style={{ color: 'var(--cc-error)' }}>
                {this.state.isQuotaError ? 'Firestore Daily Quota Exceeded' : 'Clinical Application Error'}
              </h1>
            </div>
            <p className="text-sm" style={{ color: 'var(--cc-text-main)' }}>
              {this.state.message}
            </p>
            {this.state.isQuotaError && (
              <p className="text-xs" style={{ color: 'var(--cc-text-muted)' }}>
                Free-tier daily quota resets tomorrow. You can inspect or upgrade your database at:{' '}
                <span className="font-mono-data break-all">
                  https://console.firebase.google.com/project/{FIREBASE_PROJECT_ID}/firestore/databases/{FIRESTORE_DATABASE_ID}/data?openUpgradeDialog=true
                </span>
              </p>
            )}
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '', isQuotaError: false })}
              className="rounded px-4 py-2 text-xs font-medium cursor-pointer"
              style={{ backgroundColor: 'var(--cc-blue)', color: 'var(--cc-white)' }}
            >
              Recover View
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
