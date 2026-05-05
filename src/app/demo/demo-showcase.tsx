"use client";

import { useEffect } from "react";
import Link from "next/link";
import { track } from "@/lib/analytics";
import { SkipToContent } from "@/components/shell/skip-to-content";
import { cn } from "@/lib/utils";
import {
  focusRingClass,
  marketingHeroPrimaryLinkClasses,
  marketingHeroSecondaryLinkClasses,
} from "@/components/ui/button";

/** Keyboard focus ring aligned with marketing/auth on `vanta-black` backgrounds. */
const demoFocusRing = cn(
  focusRingClass,
  "rounded-sm focus-visible:ring-offset-vanta-black"
);

// ─── Seeded Demo Narrative ────────────────────────────────────────────────────
// All data below is intentionally hardcoded and clearly marked.
// Do not replace with live data — this page must work without auth or real CV.

const DEMO_ATHLETE = {
  name: "Elijah Carter",
  tag: "CB · Northside Falcons · Class of 2028",
  headline: "The clearest improvement story on the roster this week.",
};

const DEMO_COACH = {
  name: "Coach Rivera",
  team: "Northside Falcons",
};

const DEMO_SESSIONS = [
  {
    label: "Session 1 — Baseline",
    date: "Mar 15",
    score: 48,
    band: "needs_work",
    fault: "Vertical Push Bias",
    cue: "Push out, not up.",
    angle: "Side",
    coachNote: null,
  },
  {
    label: "Session 2 — Midpoint",
    date: "Mar 28",
    score: 57,
    band: "developing",
    fault: "Incomplete Rear Extension",
    cue: "Finish the push.",
    angle: "Rear 45°",
    coachNote: "Direction is right — more hip lock on the back leg.",
  },
  {
    label: "Session 3 — Latest",
    date: "Apr 6",
    score: 69,
    band: "developing",
    fault: "Arm-Leg Timing Off",
    cue: "Sync arms with push.",
    angle: "Side",
    coachNote: "Cleanest start he's had. Mission target hit.",
  },
];

const DEMO_MISSION = {
  title: "First-Step Acceleration Trial",
  target: 73,
  current: 69,
  status: "in_progress",
  completionRate: 100,
};

const DEMO_REVIEW_QUEUE = [
  {
    athlete: "Sofia Martinez",
    movement: "Landing Mechanics",
    score: 66,
    confidence: 36,
    reason: "Front-angle camera limits model read.",
    badge: "Needs Review",
  },
  {
    athlete: "Jada Lewis",
    movement: "Basic Jump Takeoff",
    score: 59,
    confidence: 33,
    reason: "Low confidence — coach override required.",
    badge: "Needs Review",
  },
  {
    athlete: "Marcus Webb",
    movement: "Sprint Mechanics",
    score: 71,
    confidence: 41,
    reason: "Rear-45 angle caused partial occlusion on hip drive read.",
    badge: "Needs Review",
  },
];

const DEMO_TEAM_KPIs = [
  { label: "Athletes on roster", value: "6" },
  { label: "Reps this week", value: "14" },
  { label: "Avg improvement delta", value: "+9 pts" },
  { label: "Mission completion", value: "67%" },
];

// ─── Score Band Styles ────────────────────────────────────────────────────────

function scoreBandClass(band: string) {
  switch (band) {
    case "elite":
      return "text-signal-green border-signal-green/40 bg-signal-green/10";
    case "solid":
      return "text-signal-blue border-signal-blue/40 bg-signal-blue/10";
    case "developing":
      return "text-signal-amber border-signal-amber/40 bg-signal-amber/10";
    case "needs_work":
      return "text-signal-red border-signal-red/40 bg-signal-red/10";
    default:
      return "text-vanta-ash border-vanta-steel bg-vanta-steel/20";
  }
}

function deltaClass(delta: number) {
  if (delta > 0) return "text-signal-green";
  if (delta < 0) return "text-signal-red";
  return "text-vanta-smoke";
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function DemoBanner() {
  return (
    <div className="sticky top-0 z-50 flex items-center justify-between gap-4 border-b border-signal-amber/30 bg-signal-amber/10 px-6 py-2.5">
      <div className="flex items-center gap-3">
        <span className="h-2 w-2 rounded-full bg-signal-amber animate-pulse" />
        <p className="font-mono text-xs uppercase tracking-widest text-signal-amber">
          Investor Demo · Seeded Data · Not Live CV
        </p>
      </div>
      <div className="flex items-center gap-4">
        <Link
          href="/beta"
          className={cn(
            demoFocusRing,
            "font-mono text-xs uppercase tracking-widest text-vanta-ash transition-colors hover:text-vanta-white"
          )}
        >
          Request Coach Beta →
        </Link>
      </div>
    </div>
  );
}

function SectionLabel({ label }: { label: string }) {
  return (
    <p className="font-mono text-xs uppercase tracking-widest text-vanta-smoke mb-4">
      {label}
    </p>
  );
}

function ScoreChip({
  score,
  band,
  size = "md",
}: {
  score: number;
  band: string;
  size?: "sm" | "md" | "lg";
}) {
  const sizeClass =
    size === "lg"
      ? "h-20 w-20 text-3xl"
      : size === "sm"
        ? "h-10 w-10 text-sm"
        : "h-14 w-14 text-xl";

  return (
    <div
      className={`flex items-center justify-center rounded-sm border font-bold tabular-nums ${sizeClass} ${scoreBandClass(band)}`}
    >
      {score}
    </div>
  );
}

function ProgressBar({ value, max = 100 }: { value: number; max?: number }) {
  const pct = Math.min(100, Math.round((value / max) * 100));
  return (
    <div className="h-1.5 w-full rounded-full bg-vanta-steel/60">
      <div
        className="h-full rounded-full bg-signal-green transition-all"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

// ─── Main Sections ────────────────────────────────────────────────────────────

function HeroSection() {
  return (
    <section className="border-b border-vanta-steel pb-16">
      <SectionLabel label="The Vanta Demo" />
      <h1 className="text-4xl font-bold leading-tight tracking-tight text-vanta-white sm:text-5xl">
        One athlete. Three sessions.
        <br />
        <span className="text-signal-green">+21 points. Mission closed.</span>
      </h1>
      <p className="mt-5 max-w-2xl text-lg leading-relaxed text-vanta-ash">
        Coach Rivera coaches Elijah Carter through a first-step acceleration
        trial. The app captures, scores, flags low-confidence reps for review,
        and hands the coach a clear correction every session. Below is the full
        loop — from baseline to proof.
      </p>
      <div className="mt-8 grid gap-4 sm:grid-cols-4">
        {DEMO_TEAM_KPIs.map((kpi) => (
          <div key={kpi.label} className="surface rounded-sm p-4">
            <p className="font-mono text-xs uppercase tracking-widest text-vanta-smoke">
              {kpi.label}
            </p>
            <p className="mt-2 text-2xl font-semibold text-vanta-white">
              {kpi.value}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}

function AthleteSessions() {
  const first = DEMO_SESSIONS[0];
  const last = DEMO_SESSIONS[DEMO_SESSIONS.length - 1];
  const delta = last.score - first.score;

  return (
    <section className="border-b border-vanta-steel pb-16">
      <SectionLabel label="Athlete View — Elijah Carter" />
      <div className="flex items-start gap-6 mb-8">
        <div>
          <h2 className="text-2xl font-semibold text-vanta-white">
            {DEMO_ATHLETE.name}
          </h2>
          <p className="text-sm text-vanta-smoke mt-1">{DEMO_ATHLETE.tag}</p>
          <p className="text-sm text-vanta-ash mt-2 max-w-md">
            {DEMO_ATHLETE.headline}
          </p>
        </div>
        <div className="ml-auto text-right">
          <p className="font-mono text-xs uppercase tracking-widest text-vanta-smoke">
            Total gain
          </p>
          <p className={`text-3xl font-bold tabular-nums ${deltaClass(delta)}`}>
            {delta > 0 ? "+" : ""}
            {delta}
          </p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {DEMO_SESSIONS.map((session, index) => {
          const prevScore = index > 0 ? DEMO_SESSIONS[index - 1].score : null;
          const sessionDelta =
            prevScore !== null ? session.score - prevScore : null;
          const isLatest = index === DEMO_SESSIONS.length - 1;

          return (
            <div
              key={session.label}
              className={`surface rounded-sm p-5 ${isLatest ? "ring-1 ring-signal-green/30" : ""}`}
            >
              {isLatest && (
                <div className="mb-3 flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-signal-green" />
                  <span className="font-mono text-xs uppercase tracking-widest text-signal-green">
                    Latest
                  </span>
                </div>
              )}
              <div className="flex items-start gap-4">
                <ScoreChip score={session.score} band={session.band} />
                <div className="flex-1">
                  <p className="text-sm font-medium text-vanta-white">
                    {session.label}
                  </p>
                  <p className="font-mono text-xs text-vanta-smoke mt-0.5">
                    {session.date} · {session.angle}
                  </p>
                  {sessionDelta !== null && (
                    <p
                      className={`font-mono text-xs mt-1 ${deltaClass(sessionDelta)}`}
                    >
                      {sessionDelta > 0 ? "+" : ""}
                      {sessionDelta} from last session
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-4 border-t border-vanta-steel/60 pt-4 flex flex-col gap-2">
                <div>
                  <p className="font-mono text-xs uppercase tracking-widest text-signal-red/80">
                    Fault
                  </p>
                  <p className="text-sm text-vanta-ash mt-1">{session.fault}</p>
                </div>
                <div>
                  <p className="font-mono text-xs uppercase tracking-widest text-signal-blue/80">
                    Cue
                  </p>
                  <p className="text-sm italic text-vanta-white mt-1">
                    &ldquo;{session.cue}&rdquo;
                  </p>
                </div>
                {session.coachNote && (
                  <div>
                    <p className="font-mono text-xs uppercase tracking-widest text-vanta-smoke">
                      Coach note
                    </p>
                    <p className="text-xs text-vanta-ash mt-1">
                      {session.coachNote}
                    </p>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-6 surface rounded-sm p-5">
        <div className="flex items-center justify-between mb-3">
          <div>
            <p className="text-sm font-medium text-vanta-white">
              {DEMO_MISSION.title}
            </p>
            <p className="font-mono text-xs text-vanta-smoke mt-0.5">
              Target: {DEMO_MISSION.target} · Current best: {DEMO_MISSION.current}
            </p>
          </div>
          <span className="font-mono text-xs uppercase tracking-widest text-signal-amber border border-signal-amber/30 px-2.5 py-1 rounded-sm">
            In Progress
          </span>
        </div>
        <ProgressBar value={DEMO_MISSION.current} max={DEMO_MISSION.target} />
        <p className="mt-2 text-xs text-vanta-smoke">
          4 points from trial pass. Next mission unlocks at 73+.
        </p>
      </div>
    </section>
  );
}

function CoachReviewSection() {
  return (
    <section className="border-b border-vanta-steel pb-16">
      <SectionLabel label="Coach View — Coach Rivera" />
      <h2 className="text-2xl font-semibold text-vanta-white mb-2">
        {DEMO_COACH.name} · {DEMO_COACH.team}
      </h2>
      <p className="text-sm text-vanta-ash mb-8 max-w-xl">
        The coach sees every athlete&apos;s latest rep, pending reviews, and mission
        status in one place. Low-confidence clips are flagged automatically —
        the coach decides before the athlete sees a score.
      </p>

      <div className="grid gap-4 lg:grid-cols-2 mb-8">
        <div className="surface rounded-sm p-5">
          <p className="font-mono text-xs uppercase tracking-widest text-vanta-smoke mb-4">
            Review queue
          </p>
          <div className="flex flex-col gap-3">
            {DEMO_REVIEW_QUEUE.map((item) => (
              <div
                key={item.athlete}
                className="flex items-start gap-4 border border-vanta-steel/60 rounded-sm p-4"
              >
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <p className="text-sm font-medium text-vanta-white">
                      {item.athlete}
                    </p>
                    <span className="font-mono text-xs uppercase tracking-widest text-signal-amber border border-signal-amber/30 px-2 py-0.5 rounded-sm">
                      {item.badge}
                    </span>
                  </div>
                  <p className="font-mono text-xs text-vanta-smoke">
                    {item.movement}
                  </p>
                  <p className="text-xs text-vanta-ash mt-1.5">{item.reason}</p>
                </div>
                <div className="text-right flex-shrink-0">
                  <ScoreChip score={item.score} band="needs_work" size="sm" />
                  <p className="font-mono text-xs text-vanta-smoke mt-1">
                    {item.confidence}% conf.
                  </p>
                </div>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs text-vanta-smoke">
            Coach approves or overrides score, fault, and cue before it reaches
            the athlete.
          </p>
        </div>

        <div className="surface rounded-sm p-5">
          <p className="font-mono text-xs uppercase tracking-widest text-vanta-smoke mb-4">
            Elijah Carter — full arc
          </p>

          <div className="flex flex-col gap-3">
            {DEMO_SESSIONS.map((session, i) => (
              <div key={session.label} className="flex items-center gap-4">
                <div className="font-mono text-xs text-vanta-smoke w-4 text-right">
                  {i + 1}
                </div>
                <div
                  className={`flex-1 rounded-sm p-3 border ${scoreBandClass(session.band)}`}
                >
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium">{session.date}</p>
                    <p className="font-mono text-sm font-bold tabular-nums">
                      {session.score}
                    </p>
                  </div>
                  <p className="text-xs opacity-80 mt-0.5">{session.fault}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 border-t border-vanta-steel/60 pt-4">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-signal-green" />
              <p className="text-xs text-signal-green font-medium">
                +21 pts over 3 sessions. Mission target in range.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function LoopClosedSection() {
  return (
    <section className="border-b border-vanta-steel pb-16">
      <SectionLabel label="The Loop" />
      <h2 className="text-2xl font-semibold text-vanta-white mb-6">
        Every session closes the same loop.
      </h2>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {[
          {
            step: "1",
            title: "Capture",
            body: "Athlete records a rep from the field using their phone.",
            color: "text-signal-blue",
          },
          {
            step: "2",
            title: "Score",
            body: "Model scores the rep across 8 mechanics metrics in seconds.",
            color: "text-signal-blue",
          },
          {
            step: "3",
            title: "Review",
            body: "Low-confidence clips go to the coach queue before the athlete sees them.",
            color: "text-signal-amber",
          },
          {
            step: "4",
            title: "Cue",
            body: "One targeted correction delivered to the athlete. Not five.",
            color: "text-signal-green",
          },
          {
            step: "5",
            title: "Retry",
            body: "Athlete retries with the cue. Score improves. Proof is logged.",
            color: "text-signal-green",
          },
        ].map((item) => (
          <div key={item.step} className="surface rounded-sm p-4">
            <p
              className={`font-mono text-xs uppercase tracking-widest ${item.color} mb-2`}
            >
              Step {item.step}
            </p>
            <p className="text-sm font-medium text-vanta-white">{item.title}</p>
            <p className="mt-1.5 text-xs leading-relaxed text-vanta-ash">
              {item.body}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}

function TechHonestySection() {
  return (
    <section className="border-b border-vanta-steel pb-16">
      <SectionLabel label="Honest Engineering State" />
      <h2 className="text-2xl font-semibold text-vanta-white mb-4">
        What&apos;s real, what&apos;s seeded.
      </h2>
      <p className="text-sm text-vanta-ash mb-6 max-w-xl">
        We run a hybrid model: a lightweight pose analysis pipeline for
        structured movements, a manual coach-review fallback for low-confidence
        clips, and rich seeded data for this demo. No fake &ldquo;AI magic.&rdquo;
      </p>

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          {
            status: "Live",
            color: "text-signal-green border-signal-green/30 bg-signal-green/5",
            items: [
              "Movement scoring engine (4 movements, rule-based geometry)",
              "Fault detection + cue matching",
              "Coach review queue + override flow",
              "Mission assignment + Just Lift loop",
              "Session + trend score calculation",
              "Supabase auth + role-gated middleware",
              "Stripe checkout route (self-serve when Stripe keys set)",
              "Analytics event ingestion (/api/events, flushes on endpoint config)",
            ],
          },
          {
            status: "Beta only",
            color: "text-signal-amber border-signal-amber/30 bg-signal-amber/5",
            items: [
              "Video upload — localStorage-backed in demo; production uses Supabase Storage when configured",
              "Pose / metrics — seeded in demo; production pipeline accepts uploads and rule-based scoring (pose frames optional)",
              "Auth — middleware bypass active in demo mode only",
              "Analytics — events queue locally until NEXT_PUBLIC_ANALYTICS_ENDPOINT is set",
            ],
          },
          {
            status: "Not yet / Post-beta",
            color: "text-signal-red border-signal-red/30 bg-signal-red/5",
            items: [
              "Async analysis pipeline (polling, webhooks, push notifications)",
              "Multi-device athlete state sync (currently localStorage)",
              "Multi-coach team management",
              "Athlete mobile app (PWA or native)",
            ],
          },
        ].map((group) => (
          <div
            key={group.status}
            className={`rounded-sm border p-4 ${group.color}`}
          >
            <p className="font-mono text-xs uppercase tracking-widest mb-3">
              {group.status}
            </p>
            <ul className="flex flex-col gap-2">
              {group.items.map((item) => (
                <li key={item} className="text-xs text-vanta-ash leading-relaxed">
                  — {item}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

function CtaSection() {
  return (
    <section>
      <h2 className="text-2xl font-semibold text-vanta-white mb-4">
        Ready to see it live?
      </h2>
      <p className="text-sm text-vanta-ash mb-8 max-w-xl">
        Request a founding coach beta or explore the app directly. Demo data
        is pre-loaded — no account required.
      </p>
      <div className="flex flex-wrap gap-4">
        <Link href="/beta" className={marketingHeroPrimaryLinkClasses()}>
          Request Coach Beta
        </Link>
        <Link href="/coach" className={marketingHeroSecondaryLinkClasses()}>
          Open Coach View →
        </Link>
        <Link href="/app" className={marketingHeroSecondaryLinkClasses()}>
          Open Athlete View →
        </Link>
      </div>
      <p className="mt-6 font-mono text-xs text-vanta-smoke">
        Demo data is pre-seeded in localStorage. Use the reset button in the
        app or coach view to start fresh.
      </p>
    </section>
  );
}

// ─── Root Component ───────────────────────────────────────────────────────────

export function DemoShowcase() {
  useEffect(() => {
    track("demo_page_viewed", {});
  }, []);

  return (
    <div className="min-h-screen bg-vanta-black">
      <SkipToContent
        targetId="demo-main"
        ringOffset="canvas"
        className="focus:bg-vanta-charcoal focus:text-vanta-white focus:ring-offset-vanta-black"
      />
      <DemoBanner />

      {/* Header */}
      <div className="border-b border-vanta-steel bg-vanta-black/95 px-6 py-4 flex items-center justify-between">
        <Link
          href="/"
          className={cn(
            demoFocusRing,
            "font-mono font-bold text-sm uppercase tracking-widest text-vanta-white"
          )}
        >
          Vanta
        </Link>
        <div className="flex items-center gap-4">
          <Link
            href="/coach"
            className={cn(
              demoFocusRing,
              "font-mono text-xs uppercase tracking-widest text-vanta-smoke transition-colors hover:text-vanta-white"
            )}
          >
            Coach View
          </Link>
          <Link
            href="/app"
            className={cn(
              demoFocusRing,
              "font-mono text-xs uppercase tracking-widest text-vanta-smoke transition-colors hover:text-vanta-white"
            )}
          >
            Athlete View
          </Link>
        </div>
      </div>

      <main
        id="demo-main"
        tabIndex={-1}
        className="mx-auto max-w-6xl px-6 py-16 flex flex-col gap-16 outline-none focus-visible:outline-none"
      >
        <HeroSection />
        <AthleteSessions />
        <CoachReviewSection />
        <LoopClosedSection />
        <TechHonestySection />
        <CtaSection />
      </main>

      <footer className="border-t border-vanta-steel px-6 py-6 text-center">
        <p className="font-mono text-xs uppercase tracking-widest text-vanta-smoke">
          Vanta · Investor Demo · All data seeded · Not live CV
        </p>
      </footer>
    </div>
  );
}
