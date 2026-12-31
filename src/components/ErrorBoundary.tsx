import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode; onReset?: () => void }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'Unexpected rendering error.' };
  }

  componentDidCatch(error: Error) {
    console.error('I_Note ErrorBoundary caught:', error);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="h-full w-full flex flex-col items-center justify-center p-8 text-center bg-paper-100 dark:bg-studio-dark">
        <div className="max-w-md p-6 rounded-3xl bg-white dark:bg-studio-surface border border-black/10 dark:border-white/10 shadow-popover space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/15 text-amber-600 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold">Something went wrong</h2>
          <p className="text-xs text-ink-muted dark:text-slate-300 leading-relaxed">{this.state.message}</p>
          <div className="flex items-center justify-center gap-2.5 pt-1">
            <button
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                this.props.onReset?.();
              }}
              className="px-4 py-2 rounded-full bg-studio-accent text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Return to Safety
            </button>
          </div>
        </div>
      </div>
    );
  }
}
