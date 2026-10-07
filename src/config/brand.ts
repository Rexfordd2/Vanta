/**
 * Vanta Brand Configuration
 *
 * Single source of truth for all brand identity constants.
 * Import from here — never hardcode brand strings elsewhere in the codebase.
 * Changing BRAND.name here changes it everywhere.
 */

export const BRAND = {
  name: "Vanta",
  /** Canonical skill loop name — see docs/VANTA_V1_SCOPE.md */
  gameMode: "Vanta Trials",
  tagline: "Every rep has direction.",
  url: "https://vanta.app",

  /** The enemy the product fights */
  enemy: "Guesswork, delayed feedback, and wasted reps.",

  /** What the product promises */
  promise:
    "Vanta turns short training clips into movement-specific coaching feedback, coach-controlled correction loops, and verified Arcade competition built on the same evidence.",

  /** Brand positioning feel — not copy, used to guide tone decisions */
  feel: ["weapon first", "lab second", "movement third"] as const,

  roles: {
    buyer: "coach",
    dailyUser: "athlete",
    wedge: "football speed-power athletes",
  },

  emotionalHooks: {
    coach: "certainty",
    athlete: "confidence",
  },

  /** Things Vanta explicitly is NOT — use to reject off-brand features */
  antiPatterns: [
    "generic AI fitness app",
    "consumer wellness tracker",
    "arcade replacing the core correction workflow",
    "coach replacement",
    "fake athleticism score",
    "vibes-based feedback",
    "cash-like Arcade XP or pay-to-improve prize odds",
    "participant-funded prize pots without separate regulated architecture",
  ] as const,

  /** Primary CTA copy — used on marketing, onboarding, and nav */
  cta: {
    primary: "Join the Beta",
    beta: "Join the Beta",
    seeDemo: "See a sample breakdown",
    startCapture: "Start Training",
    viewResult: "See Your Score",
    assignTrial: "Assign Trial",
    reviewRep: "Review Rep",
    override: "Override",
    retry: "Retry This Rep",
    signIn: "Sign In",
    createAccount: "Create Account",
  },

  /** Nav labels — used in athlete and coach shells */
  nav: {
    athlete: {
      /** Primary dashboard — today's focus */
      home: "Today",
      /** Core tool: record/upload a rep for grading */
      grade: "Grade",
      capture: "Grade",
      /** Optional athlete-directed game surface. Coach-assigned Vanta Trials remains a separate concept. */
      trials: "Arcade",
      /** Social play inside the Arcade hub (Party, Challenge, Event, Crews). Not a bottom-nav tab. */
      arena: "Arena",
      /** Rep history / trends hub */
      progress: "History",
    },
    coach: {
      /** Primary coach overview */
      dashboard: "Home",
      /** Roster directory */
      roster: "Roster",
      /** Low-confidence reps awaiting sign-off */
      queue: "Queue",
      /** Team metrics and fault patterns */
      trends: "Trends",
    },
    marketing: {
      beta: "Join the Beta",
      demo: "Sample Breakdown",
      login: "Sign In",
    },
  },
} as const;

/**
 * Brand color palette.
 * Mirrors literal values in Tailwind (`tailwind.config.ts`) and semantic tokens (`src/styles/design-tokens.css`).
 * Prefer Tailwind classes; use BRAND_COLORS for dynamic/metadata only.
 */
export const BRAND_COLORS = {
  // Neutrals — scale from darkest to lightest
  black: "#0A0A0A",
  obsidian: "#111111",
  charcoal: "#1C1C1C",
  steel: "#2A2A2A",
  iron: "#3D3D3D",
  smoke: "#8A8A8A",
  ash: "#A3A3A3",
  ghost: "#E5E5E5",
  white: "#F5F5F5",

  // Signal colors — use with semantic intent only
  signalRed: "#E63946",   // fault, leak, warning, primary CTA
  signalAmber: "#F4A261", // medium confidence, pending, developing
  signalGreen: "#2A9D8F", // improvement, pass, high confidence
  signalBlue: "#457B9D",  // info, coach actions, solid score band
} as const;

/**
 * Shared UI copy constants.
 * Use these for labels that appear repeatedly across the product.
 */
export const COPY = {
  repAnalysis: {
    score: "Rep Score",
    confidence: {
      high: "High Confidence",
      medium: "Reviewing",
      low: "Needs Coach Review",
    },
    primaryFault: "Primary Fault",
    primaryCue: "Primary Cue",
    nextAction: {
      retry: "Retry This Rep",
      review: "Awaiting Review",
      advance: "Move to Next",
      override: "Coach Override",
    },
  },
  trials: {
    title: "Vanta Trials",
    description:
      "Assigned coaching loops — retry the cue, log reps, and prove improvement.",
    complete: "Trial Complete — Proof of Improvement Generated",
    expired: "Trial Expired",
    inProgress: "Trial In Progress",
    pending: "Assigned — Not Started",
  },
  arena: {
    title: "VANTA ARENA",
    subtitle: "Compete. Set records. Run it back.",
    emptyBoard: "Your first score starts the board.",
    playCta: "Play a Game",
    play: {
      title: "Play",
      detail: "Choose a game and record an attempt.",
    },
    challenge: {
      title: "Challenge",
      detail: "Compete with someone.",
    },
    playTogether: {
      title: "Play together",
      detail: "Same gym. Scan in. No friend list.",
    },
    event: {
      title: "Event",
      detail: "Rent a gym. Run a Vanta night.",
      host: "Host event",
      join: "Join event",
      noPrize: "No cash prizes.",
    },
    crew: {
      title: "Crews",
      detail: "Eight athletes. Fair contribution. Real Arena scores.",
      compete: "Eligible Arena events count. Solo grinding does not.",
    },
    season: {
      title: "Season",
      detail: "Wins, consistency, and improvement. Not a grind.",
    },
    challengeSoon:
      "Post a score, then send a private challenge link. No followers. No messages.",
    eventSoon:
      "Local events are next. Play now. Host a gym night when Event mode ships.",
    justLift: {
      title: "JUST LIFT",
      safety:
        "This is not a max-out. Use bodyweight or a working load you can repeat cleanly.",
      emptyBest: "Your first score starts the board.",
    },
    rankings: {
      title: "Rankings",
      detail: "People you actually competed with. Not a public board.",
      opponents: "Friends / recent opponents",
      opponentsEmpty:
        "Challenge someone or play together. Rankings only include people you've scored against.",
      event: "Local event",
      eventEmpty: "Join or host a local Event. Rankings only include people you competed with.",
      eventLater: "Event records appear when you compete in a hosted local event.",
      records: "My records",
      recordsEmpty: "Your first eligible score starts the board.",
      roomEmpty: "Room records appear after a local session.",
      personalBest: "Personal best",
      roomRecord: "Room record",
      eventRecord: "Event record",
      venueRecord: "Venue record",
      venueLater: "Venue records are later. Athlete Houze venues are not assumed.",
      noGlobal: "There is no public global leaderboard.",
      identityRankLater: "Arena rank ships later.",
      gamesPlayed: "games played",
    },
  },
  coach: {
    panelTitle: "Coach OS",
    overrideLabel: "Override Analysis",
    reviewQueueLabel: "Queue",
    certifiedLabel: "Coach Certified",
    noAthletesYet: "No athletes yet. Invite your first athlete to get started.",
    noReviewItems: "Queue is clear. All reps reviewed.",
  },
  athlete: {
    panelTitle: "Your Session",
    improvedLabel: "Improved",
    streakLabel: "Session Streak",
    noSessionYet: "No reps yet. Upload your first clip to get started.",
    processingMessage: "Analyzing your rep…",
    /** In-app capture is upload-first in beta; demo mode still offers a simulated rep. */
    captureCta: "Upload clip",
  },
  confidence: {
    lowBanner:
      "This rep was analyzed with low confidence. Your coach will review it.",
    mediumBanner: "This analysis is still being refined.",
  },
  emptyStates: {
    noTrials: "No active trials. Your coach will assign one.",
    noProgress: "No data yet. Complete reps to see your progress.",
    noInsights: "Insights build up as your athletes log reps.",
    processingFailed: "Analysis failed. Your coach has been notified.",
  },
  auth: {
    loginTitle: "Sign in to Vanta",
    loginSubtitle: "Coaches and athletes sign in here.",
    signupTitle: "Create your account",
    signupSubtitle: "Join a team or start as a coach.",
    inviteTitle: "You're invited",
    inviteSubtitle: "Create your athlete account to get started.",
  },
} as const;

export type BrandColor = keyof typeof BRAND_COLORS;
export type CopyKey = keyof typeof COPY;
