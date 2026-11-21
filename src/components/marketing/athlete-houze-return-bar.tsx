import { cn } from "@/lib/utils";
import { focusRingClass } from "@/components/ui/button";

export const ATHLETE_HOUZE_HOME_URL = "https://athletehouze.com/";

/** Ecosystem return link shared in name and placement with the other Athlete Houze apps. */
export function AthleteHouzeReturnBar() {
  return (
    <div className="border-b border-vanta-steel/70 bg-vanta-obsidian px-4 sm:px-6">
      <a
        href={ATHLETE_HOUZE_HOME_URL}
        data-testid="athlete-houze-return-link"
        className={cn(
          "inline-flex min-h-[2.25rem] items-center gap-2 font-mono text-[11px] uppercase tracking-[0.16em] text-vanta-ash transition-colors hover:text-vanta-white",
          focusRingClass
        )}
      >
        <span aria-hidden="true">←</span>
        Return to Athlete Houze
      </a>
    </div>
  );
}
