"use client";

import { useCallback, useEffect, useState } from "react";
import type { MovementId } from "@/types/movements";
import type { LoadInput } from "@/types/load-input";
import type { DemoAthleteState, DemoRepSource } from "@/lib/demo-athlete-session";
import {
  loadDemoAthleteState,
  resetDemoAthleteState,
  saveDemoAthleteState,
} from "@/lib/demo-athlete-session";
import {
  loadAthleteStateAction,
  startSessionAction,
  submitRepAction,
  finishSessionAction,
  listAthleteHistoryAction,
  type AthleteHistoryItem,
} from "@/app/app/actions";
import { FLAGS } from "@/config/feature-flags";
import { track } from "@/lib/analytics";
import type { ExerciseTypeId } from "@/lib/analysis/exercises";

const EMPTY_ATHLETE_FALLBACK: DemoAthleteState = {
  version: 1,
  athleteName: "Athlete",
  athleteTag: "Team",
  lastMovementId: "first-step-acceleration",
  currentSessionId: null,
  sessions: [],
  reps: [],
};

/** Server-backed rep history refresh for production athlete UI. */
export function useAthleteHistory(enabled: boolean, refreshKey: number) {
  const [items, setItems] = useState<AthleteHistoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  const refetch = useCallback(() => {
    setRetryNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!enabled) {
      setItems([]);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    listAthleteHistoryAction(180)
      .then((rows) => {
        if (!cancelled) {
          setItems(rows);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setItems([]);
          setError("Could not load saved analyses.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, refreshKey, retryNonce]);

  return { items, loading, error, refetch };
}

/**
 * Shared athlete session state — demo localStorage or Supabase-backed.
 * Used across capture, home, trials, progress, etc.
 */
export function useDemoAthlete() {
  const [state, setState] = useState<DemoAthleteState | null>(null);
  const [sessionIdCache, setSessionIdCache] = useState<string | null>(null);
  /** Only in production — surface when initial workspace load fails (not distinguishable from empty otherwise). */
  const [athleteWorkspaceSyncError, setAthleteWorkspaceSyncError] = useState<string | null>(null);
  const [athleteWorkspaceLoadNonce, setAthleteWorkspaceLoadNonce] = useState(0);

  const reloadAthleteWorkspace = useCallback(() => {
    if (FLAGS.demoMode) return;
    setAthleteWorkspaceSyncError(null);
    setAthleteWorkspaceLoadNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (FLAGS.demoMode) {
      setAthleteWorkspaceSyncError(null);
      setState(loadDemoAthleteState());
      return;
    }

    let cancelled = false;
    loadAthleteStateAction()
      .then((loaded) => {
        if (!cancelled) {
          setState(loaded ?? EMPTY_ATHLETE_FALLBACK);
          setAthleteWorkspaceSyncError(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAthleteWorkspaceSyncError(
            "Could not sync your training data. Retry or continue with offline-safe views."
          );
          setState(EMPTY_ATHLETE_FALLBACK);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [athleteWorkspaceLoadNonce]);

  const persist = (nextState: DemoAthleteState) => {
    if (FLAGS.demoMode) {
      saveDemoAthleteState(nextState);
    }
    setState(nextState);
  };

  const startRealSession = async (movementId: MovementId): Promise<string | null> => {
    if (FLAGS.demoMode) return null;
    try {
      const id = await startSessionAction(movementId);
      setSessionIdCache(id);
      track("session_started", { movementId });
      return id;
    } catch (error) {
      console.error("[useDemoAthlete] startSessionAction failed", {
        movementId,
        error,
      });
      return null;
    }
  };

  const submitRealRep = async (
    sessionId: string,
    movementId: MovementId,
    source: DemoRepSource,
    cameraAngle: import("@/types/analysis").AnalysisCameraAngle,
    retryOfRepId?: string | null,
    exerciseType?: ExerciseTypeId,
    loadInput?: LoadInput
  ): Promise<{
    repCaptureId: string;
    totalScore: number;
    confidenceLevel: "high" | "medium" | "low";
    requiresReview: boolean;
  } | null> => {
    if (FLAGS.demoMode) return null;
    try {
      const result = await submitRepAction({
        sessionId,
        movementId,
        source,
        cameraAngle,
        retryOfRepId,
        exerciseType,
        loadInput,
      });
      const refreshed = await loadAthleteStateAction();
      if (refreshed) setState(refreshed);
      return {
        repCaptureId: result.repCaptureId,
        totalScore: result.totalScore,
        confidenceLevel: result.confidenceLevel,
        requiresReview: result.requiresReview,
      };
    } catch {
      return null;
    }
  };

  const finishRealSession = async (sessionId: string): Promise<void> => {
    if (FLAGS.demoMode) return;
    try {
      await finishSessionAction(sessionId);
      const refreshed = await loadAthleteStateAction();
      if (refreshed) setState(refreshed);
    } catch {
      /* non-fatal */
    }
  };

  const refreshFromServer = async (): Promise<void> => {
    if (FLAGS.demoMode) return;
    try {
      const refreshed = await loadAthleteStateAction();
      if (refreshed) setState(refreshed);
    } catch {
      /* non-fatal */
    }
  };

  return {
    state,
    ready: state !== null,
    isDemo: FLAGS.demoMode,
    athleteWorkspaceSyncError,
    reloadAthleteWorkspace,
    sessionIdCache,
    persist,
    startRealSession,
    submitRealRep,
    finishRealSession,
    refreshFromServer,
    reset: () => {
      if (!FLAGS.demoMode) return state;
      const nextState = resetDemoAthleteState();
      setState(nextState);
      track("demo_reset", { source: "athlete" });
      return nextState;
    },
  };
}
