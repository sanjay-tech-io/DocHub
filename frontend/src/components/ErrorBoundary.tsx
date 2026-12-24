import { Component, type ReactNode } from 'react';

interface Props {
  /** The error is cleared when this changes, without remounting what is inside. */
  resetKey: string;
  children: ReactNode;
}

/** The last line of defence: a page that fails to load or render never leaves a blank screen. */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidUpdate(previous: Props) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="mx-auto my-12 w-full max-w-xl px-5">
        <div className="rounded-md border border-danger bg-paper p-6">
          <p className="text-lg font-bold text-danger">This page could not be loaded</p>
          <p className="mt-1 text-muted">Check your connection and reload the page.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            {/* A download that failed stays failed until the page is loaded again. */}
            <button
              type="button"
              onClick={() => {
                window.location.reload();
              }}
              className="btn btn-teal"
            >
              Reload
            </button>
            <a href="#/" className="btn btn-secondary">
              Home
            </a>
          </div>
        </div>
      </div>
    );
  }
}
