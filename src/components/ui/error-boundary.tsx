"use client";

import { Component, type ReactNode, type ErrorInfo } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Custom fallback UI. Receives the error and a reset callback. */
  fallback?: (error: Error, reset: () => void) => ReactNode;
  /** Compact variant for inline errors inside cards */
  compact?: boolean;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * ErrorBoundary — catches rendering errors and shows a graceful fallback.
 *
 * Use with the `fallback` prop for custom UI, or rely on the default Vanta
 * error panel which matches the app's dark design system.
 *
 * Next.js `error.tsx` files handle route-level errors; use this for
 * component subtrees (widgets, data panels, third-party embeds).
 */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (process.env.NODE_ENV === "development") {
      console.error("[ErrorBoundary]", error, info.componentStack);
    }
  }

  reset = () => {
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    const { children, fallback, compact } = this.props;

    if (!error) return children;

    if (fallback) return fallback(error, this.reset);

    return <DefaultErrorFallback error={error} reset={this.reset} compact={compact} />;
  }
}

function DefaultErrorFallback({
  error,
  reset,
  compact,
}: {
  error: Error;
  reset: () => void;
  compact?: boolean;
}) {
  const message =
    process.env.NODE_ENV === "development"
      ? error.message
      : "Something went wrong rendering this section.";

  if (compact) {
    return (
      <div className="flex items-center justify-between gap-4 rounded-sm border border-signal-red/20 bg-signal-red/5 px-4 py-3">
        <p className="text-xs text-signal-red">{message}</p>
        <button
          onClick={reset}
          className="font-mono text-xs uppercase tracking-widest text-signal-red hover:text-signal-red/70 transition-colors"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center gap-6 rounded-sm border border-signal-red/20 bg-signal-red/5 px-6 py-14 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full border border-signal-red/30">
        <span className="font-mono text-lg text-signal-red">!</span>
      </div>
      <div className="flex flex-col gap-2">
        <p className="font-medium text-vanta-white">Rendering error</p>
        <p className="max-w-sm text-sm text-vanta-ash">{message}</p>
      </div>
      <button
        onClick={reset}
        className="rounded-sm border border-vanta-steel px-5 py-2 font-mono text-xs uppercase tracking-widest text-vanta-ash transition-colors hover:border-vanta-ash hover:text-vanta-white"
      >
        Try again
      </button>
    </div>
  );
}

/**
 * withErrorBoundary — HOC wrapper for quick usage.
 *
 * const SafeWidget = withErrorBoundary(MyWidget);
 */
export function withErrorBoundary<P extends object>(
  WrappedComponent: React.ComponentType<P>,
  options?: Omit<ErrorBoundaryProps, "children">
) {
  const displayName =
    WrappedComponent.displayName ?? WrappedComponent.name ?? "Component";

  function WithErrorBoundary(props: P) {
    return (
      <ErrorBoundary {...options}>
        <WrappedComponent {...props} />
      </ErrorBoundary>
    );
  }

  WithErrorBoundary.displayName = `withErrorBoundary(${displayName})`;
  return WithErrorBoundary;
}
