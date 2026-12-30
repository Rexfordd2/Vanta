"use client";

import Link from "next/link";
import type { Route } from "next";
import { useState } from "react";
import { focusRingClass, linkButtonClasses } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { getIdea } from "@/lib/movement-lab/challenges";
import {
  FIRST_SESSION_IDEA,
  MUSIC_VIBES,
  SOLO_GOALS,
  goalLabel,
  movementLabHref,
  saveSoloProfile,
  vibeLabel,
  type MusicVibeId,
  type SoloGoalId,
  type SoloProfile,
} from "@/lib/solo/profile";
import { SOLO_SPORT_CHOICES, type SoloSport } from "@/lib/solo/sports";
import { SOLO_LINKS, type SoloAccess } from "@/components/solo/solo-links";

type Step = "sport" | "goal" | "music" | "first";

function choiceClass() {
  return cn(
    focusRingClass,
    "flex min-h-[3rem] w-full flex-col items-start justify-center rounded-sm border border-edge bg-depth px-4 py-3 text-left",
    "transition-colors hover:border-signal-red/60 active:bg-signal-red/10"
  );
}

function StepHeader({ index, title, line }: { index: number; title: string; line: string }) {
  return (
    <div className="space-y-1">
      <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-fg-subtle">Step {index} of 3</p>
      <h1 className="text-xl font-semibold text-fg">{title}</h1>
      <p className="text-sm text-fg-muted">{line}</p>
    </div>
  );
}

/**
 * Solo mode setup: three taps (sport, goal, music), then a first session for
 * that sport. The choices stay in this browser.
 */
export function SoloSetupScreen({ access, now }: { access: SoloAccess; now?: () => Date }) {
  const [step, setStep] = useState<Step>("sport");
  const [sport, setSport] = useState<SoloSport | null>(null);
  const [goal, setGoal] = useState<SoloGoalId | null>(null);
  const [profile, setProfile] = useState<SoloProfile | null>(null);

  const finish = (music: MusicVibeId) => {
    if (!sport || !goal) return;
    setProfile(saveSoloProfile({ sport, goal, music }, now ? now() : new Date()));
    setStep("first");
  };

  if (step === "sport") {
    return (
      <div className="space-y-5" data-testid="solo-setup" data-step="sport">
        <StepHeader index={1} title="What do you train for?" line="Vanta picks drills and grades to match." />
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Sport">
          {SOLO_SPORT_CHOICES.map((s) => (
            <button
              key={s}
              type="button"
              className={choiceClass()}
              onClick={() => {
                setSport(s);
                setStep("goal");
              }}
            >
              <span className="text-sm font-medium text-fg">{s}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (step === "goal") {
    return (
      <div className="space-y-5" data-testid="solo-setup" data-step="goal">
        <StepHeader index={2} title="What's the goal?" line="You can change this any time in Settings." />
        <div className="space-y-2" role="group" aria-label="Goal">
          {SOLO_GOALS.map((g) => (
            <button
              key={g.id}
              type="button"
              className={choiceClass()}
              onClick={() => {
                setGoal(g.id);
                setStep("music");
              }}
            >
              <span className="text-sm font-medium text-fg">{g.label}</span>
              <span className="text-xs text-fg-subtle">{g.line}</span>
            </button>
          ))}
        </div>
        <button type="button" className={cn(focusRingClass, "text-xs text-fg-subtle underline")} onClick={() => setStep("sport")}>
          Back
        </button>
      </div>
    );
  }

  if (step === "music") {
    return (
      <div className="space-y-5" data-testid="solo-setup" data-step="music">
        <StepHeader index={3} title="What gets you going?" line="Pick the sound you want to train to." />
        <div className="space-y-2" role="group" aria-label="Music">
          {MUSIC_VIBES.map((m) => (
            <button key={m.id} type="button" className={choiceClass()} onClick={() => finish(m.id)}>
              <span className="text-sm font-medium text-fg">{m.label}</span>
              <span className="text-xs text-fg-subtle">{m.line}</span>
            </button>
          ))}
        </div>
        <button type="button" className={cn(focusRingClass, "text-xs text-fg-subtle underline")} onClick={() => setStep("goal")}>
          Back
        </button>
      </div>
    );
  }

  const chosen = profile!;
  const idea = getIdea(FIRST_SESSION_IDEA[chosen.sport]);
  const gradeHref = access.movementLab ? movementLabHref(chosen.sport) : SOLO_LINKS.upload;

  return (
    <div className="space-y-5" data-testid="solo-setup" data-step="first">
      <div className="space-y-1">
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-vanta-lime">You&apos;re set</p>
        <h1 className="text-xl font-semibold text-fg">Your first session</h1>
        <p className="text-sm text-fg-muted" data-testid="solo-setup-summary">
          {chosen.sport} · {goalLabel(chosen.goal)} · {vibeLabel(chosen.music)}
        </p>
      </div>

      {access.movementLab && idea ? (
        <div className="space-y-2 rounded-md border border-edge bg-depth p-4" data-testid="solo-first-idea">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">Start here</p>
          <h2 className="text-lg font-semibold text-fg">{idea.title}</h2>
          <p className="text-sm text-fg-muted">{idea.howTo}</p>
          <p className="text-xs text-fg-subtle">Film it, get a grade and one thing to fix. The clip stays on your phone.</p>
        </div>
      ) : (
        <div className="space-y-2 rounded-md border border-edge bg-depth p-4" data-testid="solo-first-upload">
          <h2 className="text-lg font-semibold text-fg">Grade your first clip</h2>
          <p className="text-sm text-fg-muted">Upload a short clip with your whole body in frame to get a score and a cue.</p>
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <Link href={gradeHref as Route} className={linkButtonClasses({ variant: "primary", size: "lg" })} data-testid="solo-first-go">
          {access.movementLab ? "Film it and get graded" : "Upload a clip"}
        </Link>
        {access.arcade ? (
          <Link href={SOLO_LINKS.music as Route} className={linkButtonClasses({ variant: "secondary", size: "lg" })} data-testid="solo-first-music">
            Train to music
          </Link>
        ) : null}
      </div>
      <Link href={"/app" as Route} className={cn(focusRingClass, "inline-block text-xs text-fg-subtle underline")}>
        Go to Today
      </Link>
    </div>
  );
}
