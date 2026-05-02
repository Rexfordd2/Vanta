"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { ReactNode } from "react";
import {
  approveRepReview,
  createMissionForAthlete,
  getAthleteDetailData,
  getAthleteSummaries,
  getDashboardData,
  getInsightsData,
  getReviewQueue,
  loadCoachWorkspaceState,
  overrideRepReview,
  persistCoachWorkspaceState,
  resetCoachWorkspaceState,
  updateAthleteNote,
  updateMissionForAthlete,
  type CoachWorkspaceState,
} from "@/lib/coach-workspace";
import {
  loadCoachStateAction,
  submitCoachReviewAction,
  upsertMissionAction,
  saveAthleteNoteAction,
} from "@/app/coach/actions";
import { FLAGS } from "@/config/feature-flags";
import { track } from "@/lib/analytics";

interface CoachWorkspaceContextValue {
  state: CoachWorkspaceState | null;
  ready: boolean;
  dashboard: ReturnType<typeof getDashboardData> | null;
  athleteSummaries: ReturnType<typeof getAthleteSummaries>;
  reviewQueue: ReturnType<typeof getReviewQueue>;
  insights: ReturnType<typeof getInsightsData> | null;
  getAthleteDetail: (athleteId: string) => ReturnType<typeof getAthleteDetailData>;
  approveReview: (repId: string, note?: string) => Promise<void>;
  overrideReview: (
    repId: string,
    payload: {
      correctedScore: number;
      correctedFaultId?: string;
      correctedCueId?: string;
      note?: string;
    }
  ) => Promise<void>;
  updateMission: (
    athleteId: string,
    updates: Partial<{
      targetScore: number;
      status: "assigned" | "in_progress" | "completed";
      description: string;
      title: string;
    }>
  ) => void;
  assignMission: (athleteId: string) => void;
  saveAthleteNote: (athleteId: string, note: string) => void;
  resetWorkspace: () => void;
}

const CoachWorkspaceContext = createContext<CoachWorkspaceContextValue | null>(null);

export function CoachWorkspaceProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<CoachWorkspaceState | null>(null);

  useEffect(() => {
    if (FLAGS.demoMode) {
      setState(loadCoachWorkspaceState());
    } else {
      loadCoachStateAction()
        .then((loaded) => {
          if (loaded) {
            setState(loaded);
          } else {
            // Coach has no roster yet — show empty workspace
            setState({
              version: 1,
              coachName: "Coach",
              teamName: "Team",
              athletes: [],
              reps: [],
              challengeAttempts: [],
              missions: [],
              reviews: {},
              athleteNotes: {},
            });
          }
        })
        .catch(() => {
          // Fallback gracefully on network error
          setState({
            version: 1,
            coachName: "Coach",
            teamName: "Team",
            athletes: [],
            reps: [],
            challengeAttempts: [],
            missions: [],
            reviews: {},
            athleteNotes: {},
          });
        });
    }
  }, []);

  /**
   * Commits state: persists to localStorage in demo mode, or
   * updates local state optimistically in real mode (server mutations
   * have already been called at the call site).
   */
  const commit = useCallback((nextState: CoachWorkspaceState) => {
    if (FLAGS.demoMode) {
      persistCoachWorkspaceState(nextState);
    }
    setState(nextState);
  }, []);

  const approveReview = useCallback(
    async (repId: string, note?: string) => {
      if (!state) return;
      const rep = state.reps.find((r) => r.repId === repId);
      if (!rep) {
        throw new Error("Rep not found in workspace.");
      }

      if (FLAGS.demoMode) {
        commit(approveRepReview(state, repId, note));
        track("coach_review_completed", {
          repId,
          athleteId: rep.athleteId,
          decision: "approved",
          hadScoreCorrection: false,
        });
        return;
      }

      const result = await submitCoachReviewAction({
        repCaptureId: repId,
        athleteId: rep.athleteId,
        status: "approved",
        note,
      });

      if (!result.ok) {
        throw new Error(result.error);
      }

      track("coach_review_completed", {
        repId,
        athleteId: rep.athleteId,
        decision: "approved",
        hadScoreCorrection: false,
      });

      const loaded = await loadCoachStateAction();
      if (loaded) {
        setState(loaded);
      } else {
        commit(approveRepReview(state, repId, note));
      }
    },
    [commit, state]
  );

  const overrideReview = useCallback(
    async (
      repId: string,
      payload: {
        correctedScore: number;
        correctedFaultId?: string;
        correctedCueId?: string;
        note?: string;
      }
    ) => {
      if (!state) return;
      const rep = state.reps.find((r) => r.repId === repId);
      if (!rep) {
        throw new Error("Rep not found in workspace.");
      }

      if (FLAGS.demoMode) {
        commit(overrideRepReview(state, repId, payload));
        track("coach_review_completed", {
          repId,
          athleteId: rep.athleteId,
          decision: "overridden",
          hadScoreCorrection: typeof payload.correctedScore === "number",
        });
        return;
      }

      const result = await submitCoachReviewAction({
        repCaptureId: repId,
        athleteId: rep.athleteId,
        status: "overridden",
        correctedScore: payload.correctedScore,
        correctedFaultId: payload.correctedFaultId,
        correctedCueId: payload.correctedCueId,
        note: payload.note,
      });

      if (!result.ok) {
        throw new Error(result.error);
      }

      track("coach_review_completed", {
        repId,
        athleteId: rep.athleteId,
        decision: "overridden",
        hadScoreCorrection: typeof payload.correctedScore === "number",
      });

      const loaded = await loadCoachStateAction();
      if (loaded) {
        setState(loaded);
      } else {
        commit(overrideRepReview(state, repId, payload));
      }
    },
    [commit, state]
  );

  const updateMission = useCallback(
    (
      athleteId: string,
      updates: Partial<{
        targetScore: number;
        status: "assigned" | "in_progress" | "completed";
        description: string;
        title: string;
      }>
    ) => {
      if (!state) return;

      // Optimistic update
      commit(updateMissionForAthlete(state, athleteId, updates));

      // Persist to DB in real mode
      if (!FLAGS.demoMode) {
        const rep = state.reps.find((r) => r.athleteId === athleteId);
        if (rep) {
          void upsertMissionAction({
            athleteId,
            movementId: rep.movementId,
            targetScore: updates.targetScore,
            title: updates.title,
            description: updates.description,
            status: updates.status,
          }).catch(() => {
            // Non-fatal
          });
        }
      }
    },
    [commit, state]
  );

  const assignMission = useCallback(
    (athleteId: string) => {
      if (!state) return;

      // Optimistic update
      commit(createMissionForAthlete(state, athleteId));

      // Persist to DB in real mode
      if (!FLAGS.demoMode) {
        const latestRep = state.reps.find((r) => r.athleteId === athleteId);
        if (latestRep) {
          void upsertMissionAction({
            athleteId,
            movementId: latestRep.movementId,
            basedOnRepCaptureId: latestRep.repId,
          }).catch(() => {
            // Non-fatal
          });
        }
      }
    },
    [commit, state]
  );

  const saveAthleteNote = useCallback(
    (athleteId: string, note: string) => {
      if (!state) return;

      // Optimistic update
      commit(updateAthleteNote(state, athleteId, note));

      // Persist to DB in real mode
      if (!FLAGS.demoMode) {
        void saveAthleteNoteAction(athleteId, note).catch(() => {
          // Non-fatal
        });
      }
    },
    [commit, state]
  );

  const resetWorkspace = useCallback(() => {
    if (!FLAGS.demoMode) return;
    const nextState = resetCoachWorkspaceState();
    setState(nextState);
  }, []);

  const value = useMemo<CoachWorkspaceContextValue>(() => {
    return {
      state,
      ready: state !== null,
      dashboard: state ? getDashboardData(state) : null,
      athleteSummaries: state ? getAthleteSummaries(state) : [],
      reviewQueue: state ? getReviewQueue(state) : [],
      insights: state ? getInsightsData(state) : null,
      getAthleteDetail: (athleteId: string) =>
        state ? getAthleteDetailData(state, athleteId) : null,
      approveReview,
      overrideReview,
      updateMission,
      assignMission,
      saveAthleteNote,
      resetWorkspace,
    };
  }, [
    approveReview,
    assignMission,
    overrideReview,
    resetWorkspace,
    saveAthleteNote,
    state,
    updateMission,
  ]);

  return (
    <CoachWorkspaceContext.Provider value={value}>
      {children}
    </CoachWorkspaceContext.Provider>
  );
}

export function useCoachWorkspace() {
  const context = useContext(CoachWorkspaceContext);
  if (!context) {
    throw new Error("useCoachWorkspace must be used inside CoachWorkspaceProvider");
  }
  return context;
}
