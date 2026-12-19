import { Component, type ErrorInfo, type ReactNode } from 'react';

type Props = { children: ReactNode; fallback?: ReactNode; onError?: (error: Error, info: ErrorInfo) => void };
type State = { error: Error | null };

// Catches render/lazy-chunk failures (e.g. a stale hashed asset after a deploy) instead of unmounting the SPA root.
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    this.props.onError?.(error, info);
    console.error('[ui] render error:', error.message);
  }

  render() {
    if (!this.state.error) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;
    return (
      <div className="app-error" role="alert">
        <span className="app-error-mark" aria-hidden="true">
          !
        </span>
        <strong>Không tải được giao diện</strong>
        <p>Phiên bản ứng dụng có thể vừa được cập nhật hoặc kết nối bị gián đoạn. Vui lòng tải lại trang.</p>
        <button type="button" className="app-error-btn" onClick={() => window.location.reload()}>
          Tải lại trang
        </button>
      </div>
    );
  }
}
