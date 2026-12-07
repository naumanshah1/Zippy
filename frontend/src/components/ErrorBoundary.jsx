import { Component } from "react";

/**
 * Last-resort boundary: a render error must never leave a blank screen.
 * Errors are logged to the console (and can be wired to an error reporter).
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("Zippy UI error:", error, info?.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
          <div className="surface-card w-full max-w-md p-8 text-center">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-brand">Zippy Delivery</p>
            <h1 className="mt-2 font-display text-xl font-semibold text-ink">Something went wrong in this view</h1>
            <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
              The rest of the platform is unaffected. Reload to continue; if this repeats, send the console message to
              your administrator.
            </p>
            <button type="button" className="btn btn-primary mt-5" onClick={() => window.location.reload()}>
              Reload the app
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
