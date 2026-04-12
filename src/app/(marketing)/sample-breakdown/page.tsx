import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { ScoreChip } from "@/components/ui/score-chip";
import { SAMPLE_BREAKDOWN } from "@/modules/marketing/content";

export const metadata = {
  title: "Sample Breakdown",
  description:
    "See a believable demo of the clip, score, primary fault, correction cue, and before/after comparison.",
};

export default function SampleBreakdownPage() {
  return (
    <section className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-6 py-16">
      <div className="max-w-3xl">
        <Badge variant="demo" className="mb-4">
          Sample Rep Breakdown
        </Badge>
        <h1 className="text-4xl font-bold text-vanta-white sm:text-5xl">
          Show coaches exactly what a scored rep looks like.
        </h1>
        <p className="mt-4 text-base leading-relaxed text-vanta-ash">
          This is the commercialization page version of a believable Vanta output:
          clip, score, primary fault, correction cue, and before/after proof.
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
                High-confidence result. Good enough to trust, specific enough to coach.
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
          <p className="label mb-4">Coach-visible proof</p>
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
        <p className="label mb-4">Why this sells fast</p>
        <div className="grid gap-4 lg:grid-cols-3">
          <div>
            <p className="text-lg text-vanta-white">Coach buyer</p>
            <p className="mt-2 text-sm leading-relaxed text-vanta-ash">
              Sees how correction quality can stay high across more athletes.
            </p>
          </div>
          <div>
            <p className="text-lg text-vanta-white">Athlete user</p>
            <p className="mt-2 text-sm leading-relaxed text-vanta-ash">
              Gets one cue, one retry, and visible proof of improvement.
            </p>
          </div>
          <div>
            <p className="text-lg text-vanta-white">Investor explanation</p>
            <p className="mt-2 text-sm leading-relaxed text-vanta-ash">
              The product turns movement feedback into a repeatable software loop
              with coach-owned seats and measurable outcomes.
            </p>
          </div>
        </div>
      </section>

      <div className="border-t border-vanta-steel pt-8">
        <Link
          href="/beta"
          className="inline-flex rounded-sm bg-signal-red px-8 py-4 font-mono text-sm font-bold uppercase tracking-widest text-vanta-white transition-colors hover:bg-signal-red/85"
        >
          Request coach beta
        </Link>
      </div>
    </section>
  );
}
