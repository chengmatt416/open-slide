import React, { type ErrorInfo, type ReactNode } from 'react';
import { isReloadingForChunkError, tryReloadForChunkError } from '@/lib/chunk-reload';
import { Button } from './ui/button';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  public override state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public override componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    if (tryReloadForChunkError(error) || isReloadingForChunkError()) return;
    console.error('[open-slide] Uncaught rendering error:', error, errorInfo);
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: null });
    window.location.href = '/';
  };

  private handleReload = () => {
    window.location.reload();
  };

  public override render() {
    if (this.state.hasError) {
      if (isReloadingForChunkError()) {
        return (
          <div className="grid min-h-dvh place-items-center bg-background px-6 text-foreground">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        );
      }

      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div className="grid min-h-dvh place-items-center bg-background px-6 text-foreground">
          <div className="flex max-w-lg flex-col items-center gap-4 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-destructive/15 text-destructive font-mono text-xl font-bold">
              !
            </div>
            <h1 className="font-heading text-xl font-semibold tracking-tight">
              Rendering Error / 畫面載入發生錯誤
            </h1>
            <p className="rounded-md border border-border bg-muted/50 p-3 font-mono text-xs text-muted-foreground break-all text-left w-full">
              {this.state.error?.message || 'An unexpected error occurred during rendering.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Button variant="default" onClick={this.handleReset}>
                Back to Home / 返回首頁
              </Button>
              <Button variant="outline" onClick={this.handleReload}>
                Reload Page / 重新載入
              </Button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
