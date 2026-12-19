import { Component, type ErrorInfo, type ReactNode } from 'react';

type State = { error: Error | null };

/** Last-resort boundary: keeps a render/chunk failure from blanking the whole app. */
export class ErrorBoundary extends Component<{ children: ReactNode; fallback?: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI error', error.name, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;
    const stale = /dynamically imported module|Importing a module script failed|Loading chunk/i.test(
      this.state.error.message
    );
    return (
      <div className="app-error" role="alert">
        <div className="app-error-card">
          <span className="app-error-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.9">
              <path d="M12 3 2.8 20h18.4L12 3Z" strokeLinejoin="round" />
              <path d="M12 9v5M12 17h.01" strokeLinecap="round" />
            </svg>
          </span>
          <h1>{stale ? 'Giao diện đã được cập nhật' : 'Đã xảy ra lỗi giao diện'}</h1>
          <p>
            {stale
              ? 'Một phiên bản mới vừa được triển khai. Tải lại trang để tiếp tục; dữ liệu phiên hiện tại không bị thay đổi.'
              : 'Tải lại trang để thử lại. Nếu lỗi lặp lại, hãy gửi nội dung console log cho đội vận hành.'}
          </p>
          <pre>{this.state.error.message}</pre>
          <button type="button" onClick={() => window.location.reload()}>
            Tải lại trang
          </button>
        </div>
      </div>
    );
  }
}
