import Link from "next/link";
import { marketingHeroPrimaryLinkClasses } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScoreChip } from "@/components/ui/score-chip";
import { SAMPLE_BREAKDOWN } from "@/modules/marketing/content";

export const metadata = {
  title: "Sample Breakdown",
  description:
    "See a made-up example of the clip, score, primary fault, correction cue, and before/after comparison.",
};

export default function SampleBreakdownPage() {
  return (
    <section className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-6 py-16">
      <div className="max-w-3xl">
        <Badge variant="demo" className="mb-4">
          Made-up example
        </Badge>
        <h1 className="text-4xl font-bold text-vanta-white sm:text-5xl">
          What a scored rep is designed to look like.
        </h1>
        <p className="mt-4 text-base leading-relaxed text-vanta-ash">
          The layout Vanta is building toward: clip, score, primary fault,
          correction cue, and a before/after comparison.
        </p>
        <p
          role="note"
          className="mt-4 border border-signal-amber/40 p-4 text-sm leading-relaxed text-vanta-white"
        >
          {SAMPLE_BREAKDOWN.disclosure}
        </p>
      </div>

      <section className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
        <div className="surface overflow-hidden">
          <div className="flex items-center justify-between border-b border-vanta-steel px-5 py-4">
            <div>
              <p className="label">{SAMPLE_BREAKDOWN.clipLabel}</p>
              <p className="mt-2 text-lg text-vanta-white">
                {SAMPLE_BREAKDOWN.athlete} · {SAMPLE_BREAKDOWN.team}
              </p>
            </div>
            <Badge variant="success">{SAMPLE_BREAKDOWN.recordedAt}</Badge>
          </div>
          <div className="relative bg-[radial-gradient(circle_at_top,_rgba(69,123,157,0.25),_transparent_35%),linear-gradient(180deg,#1c1c1c_0%,#0a0a0a_100%)] px-5 py-8">
            <div className="mx-auto flex aspect-video max-w-3xl items-center justify-center border border-vanta-steel bg-vanta-black/50">
              <div className="grid w-full gap-8 px-6 sm:grid-cols-[0.7fr_1.3fr]">
                <div className="border border-vanta-steel/80 bg-vanta-obsidian/80 p-4">
                  <p className="label">Movement</p>
                  <p className="mt-2 text-xl text-vanta-white">
                    {SAMPLE_BREAKDOWN.movement}
                  </p>
                  <p className="mt-3 text-sm leading-relaxed text-vanta-ash">
                    Camera view locked on the first three steps so the coach can
                    assess projection and push mechanics quickly.
                  </p>
                </div>
                <div className="border border-signal-red/40 bg-vanta-black/70 p-4">
                  <p className="label text-signal-red">Primary fault marker</p>
                  <p className="mt-2 text-2xl text-vanta-white">
                    {SAMPLE_BREAKDOWN.primaryFault.title}
                  </p>
                  <p className="mt-3 text-sm leading-relaxed text-vanta-ash">
                    Fault window highlighted from first ground strike through toe-off.
                  </p>
                </div>
              </div>
            </div>
            <div className="mt-4 flex items-center justify-between text-xs text-vanta-smoke">
              <span>00:01.2</span>
              <span>fault detected</span>
              <span>00:02.9</span>
            </div>
          </div>
        </div>

        <div className="surface p-6">
          <p className="label mb-4">Score</p>
          <div className="flex items-center gap-5">
            <ScoreChip score={SAMPLE_BREAKDOWN.score} size="xl" showBand />
            <div>
              <p className="text-xl text-vanta-white">{SAMPLE_BREAKDOWN.scoreLabel}</p>
              <p className="mt-2 text-sm leading-relaxed text-vanta-ash">
                Example score. It does not show how accurate Vanta is.
              </p>
            </div>
          </div>

          <div className="mt-8 grid gap-4">
            <div className="border border-signal-red/30 p-4">
              <p className="label text-signal-red">Primary fault</p>
              <p className="mt-2 text-lg text-vanta-white">
                {SAMPLE_BREAKDOWN.primaryFault.title}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-vanta-ash">
                {SAMPLE_BREAKDOWN.primaryFault.body}
              </p>
            </div>

            <div className="border border-signal-blue/30 p-4">
              <p className="label text-signal-blue">Correction cue</p>
              <p className="mt-2 text-lg text-vanta-white">
                &ldquo;{SAMPLE_BREAKDOWN.correctionCue.athlete}&rdquo;
              </p>
              <p className="mt-2 text-sm leading-relaxed text-vanta-ash">
                {SAMPLE_BREAKDOWN.correctionCue.coach}
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <div className="surface p-6">
          <p className="label mb-4">Before / after comparison</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="border border-vanta-steel p-5">
              <p className="label">{SAMPLE_BREAKDOWN.beforeAfter.before.label}</p>
              <div className="mt-4 flex items-center gap-4">
                <ScoreChip score={SAMPLE_BREAKDOWN.beforeAfter.before.score} size="lg" />
                <p className="text-sm leading-relaxed text-vanta-ash">
                  {SAMPLE_BREAKDOWN.beforeAfter.before.detail}
                </p>
              </div>
            </div>

            <div className="border border-signal-green/30 p-5">
              <p className="label text-signal-green">
                {SAMPLE_BREAKDOWN.beforeAfter.after.label}
              </p>
              <div className="mt-4 flex items-center gap-4">
                <ScoreChip score={SAMPLE_BREAKDOWN.beforeAfter.after.score} size="lg" />
                <p className="text-sm leading-relaxed text-vanta-ash">
                  {SAMPLE_BREAKDOWN.beforeAfter.after.detail}
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="surface p-6">
          <p className="label mb-4">Example measurements</p>
          <div className="grid gap-3">
            {SAMPLE_BREAKDOWN.metrics.map((metric) => (
              <div
                key={metric.label}
                className="grid gap-3 border border-vanta-steel p-4 sm:grid-cols-[1fr_0.8fr_0.8fr]"
              >
                <p className="text-sm text-vanta-white">{metric.label}</p>
                <p className="text-sm text-vanta-smoke">Before: {metric.before}</p>
                <p className="text-sm text-signal-green">After: {metric.after}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="surface p-6">
        <p className="label mb-4">Why it matters</p>
        <div className="grid gap-4 lg:grid-cols-3">
          <div>
            <p className="text-lg text-vanta-white">Coaches</p>
            <p className="mt-2 text-sm leading-relaxed text-vanta-ash">
              Keep correction quality high across more athletes without living on
              the sideline for every rep.
            </p>
          </div>
          <div>
            <p className="text-lg text-vanta-white">Athletes</p>
            <p className="mt-2 text-sm leading-relaxed text-vanta-ash">
              Get one cue, a clear retry, and visible proof when the movement
              improves.
            </p>
          </div>
          <div>
            <p className="text-lg text-vanta-white">Staff</p>
            <p className="mt-2 text-sm leading-relaxed text-vanta-ash">
              Share one training signal — review queue, roster status, and trends
              — so the room stays aligned.
            </p>
          </div>
        </div>
      </section>

      <div className="border-t border-vanta-steel pt-8">
        <Link href="/beta" className={marketingHeroPrimaryLinkClasses()}>
          Join the Beta
        </Link>
      </div>
    </section>
  );
}
