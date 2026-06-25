"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";
import { captureDebugError } from "@/lib/capture/capture-debug";

export interface CaptureEnhancementsBoundaryProps {
  children: ReactNode;
  /** Called when an enhancement subtree throws during render. */
  onEnhancementFailed?: (error: Error) => void;
  /** Optional fallback UI while enhancements are disabled after a crash. */
  fallback?: ReactNode;
}

interface State {
  failed: boolean;
  error: Error | null;
}

/**
 * Isolates joint-map / readiness overlay crashes from the camera recorder.
 */
export class CaptureEnhancementsBoundary extends Component<
  CaptureEnhancementsBoundaryProps,
  State
> {
  constructor(props: CaptureEnhancementsBoundaryProps) {
    super(props);
    this.state = { failed: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { failed: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    captureDebugError("enhancement_boundary_caught", error, {
      componentStack: info.componentStack,
    });
    this.props.onEnhancementFailed?.(error);
  }

  render() {
    if (this.state.failed) {
      return this.props.fallback ?? null;
    }
    return this.props.children;
  }
}
