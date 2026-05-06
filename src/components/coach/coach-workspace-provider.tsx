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

/** Minimal workspace used when roster is empty or load failed client-side */
const EMPTY_COACH_WORKSPACE: CoachWorkspaceState = {
  version: 1,
  coachName: "Coach",
  teamName: "Team",
  athletes: [],
  reps: [],
  challengeAttempts: [],
  missions: [],
  reviews: {},
  athleteNotes: {},
};
import {
  loadCoachStateAction,
  submitCoachReviewAction,
  upsertMissionAction,
  saveAthleteNoteAction,
} from "@/app/coach/actions";
import { FLAGS } from "@/config/feature-flags";
import { track } from "@/lib/analytics";

const COACH_PENDING_INVITES_STORAGE_KEY = "vanta.coach.pending-invites.v1";

export interface CoachPendingInvite {
  email: string;
  displayName: string | null;
  invitedAt: string;
}

function normalizeInviteEmail(email: string): string {
  return email.trim().toLowerCase();
}

interface CoachWorkspaceContextValue {
  state: CoachWorkspaceState | null;
  ready: boolean;
  /** Set when loading coach workspace from Supabase failed (distinct from empty roster). */
  coachWorkspaceSyncError: string | null;
  /** Re-fetch workspace from server; clears error on success. */
  reloadCoachWorkspace: () => void;
  coachWorkspaceReloading: boolean;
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
  /** Invite sent this session — shown on roster until the athlete completes signup or is already on the roster. */
  pendingInvites: CoachPendingInvite[];
  registerPendingInvite: (input: { email: string; displayName?: string | null }) => void;
}

const CoachWorkspaceContext = createContext<CoachWorkspaceContextValue | null>(null);

export function CoachWorkspaceProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<CoachWorkspaceState | null>(null);
  const [coachWorkspaceSyncError, setCoachWorkspaceSyncError] = useState<string | null>(null);
  const [coachWorkspaceReloading, setCoachWorkspaceReloading] = useState(false);
  const [loadNonce, setLoadNonce] = useState(0);
  const [pendingInvites, setPendingInvites] = useState<CoachPendingInvite[]>([]);
  const [pendingHydrated, setPendingHydrated] = useState(false);

  const reloadCoachWorkspace = useCallback(() => {
    if (FLAGS.demoMode) return;
    setLoadNonce((n) => n + 1);
  }, []);

  /** Restore pending-invite optimism after refresh (same browser tab). Not keyed by coach id — clears when roster shows that email from the server. */
  useEffect(() => {
    if (FLAGS.demoMode) {
      setPendingHydrated(true);
      return;
    }
    try {
      const raw = sessionStorage.getItem(COACH_PENDING_INVITES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          const invites: CoachPendingInvite[] = [];
          for (const row of parsed) {
            if (!row || typeof row !== "object") continue;
            const rec = row as Record<string, unknown>;
            if (typeof rec.email !== "string" || !rec.email.trim()) continue;
            invites.push({
              email: rec.email.trim(),
              displayName: typeof rec.displayName === "string" ? rec.displayName.trim() || null : null,
              invitedAt: typeof rec.invitedAt === "string" ? rec.invitedAt : new Date().toISOString(),
            });
          }
          setPendingInvites(invites);
        }
      }
    } catch {
      // Ignore malformed cache
    }
    setPendingHydrated(true);
  }, []);

  useEffect(() => {
    if (FLAGS.demoMode || !pendingHydrated) return;
    try {
      sessionStorage.setItem(COACH_PENDING_INVITES_STORAGE_KEY, JSON.stringify(pendingInvites));
    } catch {
      // Private mode / quota
    }
  }, [pendingInvites, pendingHydrated]);

  const registerPendingInvite = useCallback((input: { email: string; displayName?: string | null }) => {
    const trimmedEmail = input.email.trim();
    if (!trimmedEmail) return;
    const norm = normalizeInviteEmail(trimmedEmail);
    const displayNameRaw = typeof input.displayName === "string" ? input.displayName.trim() : "";
    const displayName = displayNameRaw.length > 0 ? displayNameRaw : null;

    const entry: CoachPendingInvite = {
      email: trimmedEmail,
      displayName,
      invitedAt: new Date().toISOString(),
    };

    setPendingInvites((prev) => [
      entry,
      ...prev.filter((p) => normalizeInviteEmail(p.email) !== norm),
    ]);
  }, []);

  useEffect(() => {
    if (!state || FLAGS.demoMode) return;
    const rosterEmails = new Set(
      state.athletes.map((a) => (a.email ? normalizeInviteEmail(a.email) : "")).filter(Boolean)
    );
    if (rosterEmails.size === 0) return;
    setPendingInvites((prev) =>
      prev.filter((p) => !rosterEmails.has(normalizeInviteEmail(p.email)))
    );
  }, [state]);

  useEffect(() => {
    if (FLAGS.demoMode) {
      setCoachWorkspaceSyncError(null);
      setCoachWorkspaceReloading(false);
      setState(loadCoachWorkspaceState());
      return;
    }

    let cancelled = false;
    setCoachWorkspaceReloading(loadNonce > 0);

    loadCoachStateAction()
      .then((loaded) => {
        if (cancelled) return;
        setState(loaded ?? EMPTY_COACH_WORKSPACE);
        setCoachWorkspaceSyncError(null);
      })
      .catch(() => {
        if (cancelled) return;
        setState(EMPTY_COACH_WORKSPACE);
        setCoachWorkspaceSyncError("Could not load team data. Check your connection and try again.");
      })
      .finally(() => {
        if (!cancelled) {
          setCoachWorkspaceReloading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [loadNonce]);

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
      coachWorkspaceSyncError,
      reloadCoachWorkspace,
      coachWorkspaceReloading,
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
      pendingInvites,
      registerPendingInvite,
    };
  }, [
    approveReview,
    assignMission,
    coachWorkspaceReloading,
    coachWorkspaceSyncError,
    overrideReview,
    pendingInvites,
    registerPendingInvite,
    reloadCoachWorkspace,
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
