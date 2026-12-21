import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Check, Copy, RefreshCw, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  compact?: boolean;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  copied: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '', copied: false };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || String(error) || 'Unexpected interface error',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[AURA ErrorBoundary]', error, info.componentStack);
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: '', copied: false });
  };

  private handleReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  private handleCopy = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(this.state.errorMessage).then(() => {
        this.setState({ copied: true });
        setTimeout(() => this.setState({ copied: false }), 1500);
      });
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.compact) {
      return (
        <div
          role="alert"
          className="flex h-screen w-screen flex-col items-center justify-center gap-2 rounded-3xl border border-rose-500/40 bg-[var(--bg-elevated)] p-3 text-center shadow-xl"
        >
          <AlertTriangle className="h-5 w-5 text-rose-500" />
          <p className="text-[11px] font-medium text-[var(--fg-primary)] line-clamp-2">
            Orb encountered an error
          </p>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={this.handleReset}
              className="rounded-lg bg-[var(--accent)] px-2.5 py-1 text-[10.5px] font-medium text-[var(--accent-fg)] cursor-pointer"
            >
              Recover
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="rounded-lg border border-[var(--border-hairline)] px-2.5 py-1 text-[10.5px] text-[var(--fg-secondary)] cursor-pointer"
            >
              Reload
            </button>
          </div>
        </div>
      );
    }

    return (
      <div
        role="alert"
        className="flex h-full min-h-screen w-full items-center justify-center bg-[var(--bg-canvas)] p-6 text-[var(--fg-primary)]"
      >
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-6 shadow-lg">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-300">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-[16px] font-semibold tracking-[-0.015em]">
                Something went wrong
              </h1>
              <p className="text-[12px] text-[var(--fg-secondary)]">
                AURA caught a rendering error before the window could close.
              </p>
            </div>
          </div>

          <pre className="max-h-36 overflow-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 font-mono text-[11.5px] text-[var(--fg-secondary)] whitespace-pre-wrap break-words">
            {this.state.errorMessage}
          </pre>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 text-[12.5px] font-medium text-[var(--accent-fg)] hover:opacity-90 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Try Recovering
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 text-[12.5px] font-medium text-[var(--fg-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Reload AURA
            </button>
            <button
              type="button"
              onClick={this.handleCopy}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-lg px-2.5 text-[12px] text-[var(--fg-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              {this.state.copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy Error
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
