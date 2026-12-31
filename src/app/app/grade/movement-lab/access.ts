import { FLAGS } from "@/config/feature-flags";
import { getArenaAdultBetaAccessAction } from "@/app/app/arena-pack-actions";

/**
 * Who may open Movement Lab and its library and builder.
 * - "open": switch on, not demo mode, an adult on file.
 * - "needs_age": switch on, but no age group on file yet, so the page asks for it.
 * - "closed": anything else (switch off, demo mode, under 18, or any error).
 */
export type MovementLabAccess = "open" | "needs_age" | "closed";

export async function loadMovementLabAccess(): Promise<MovementLabAccess> {
  if (!FLAGS.movementLab || FLAGS.demoMode) return "closed";
  try {
    const access = await getArenaAdultBetaAccessAction();
    if (access.allowed) return "open";
    return access.reason === "age_unknown" ? "needs_age" : "closed";
  } catch {
    return "closed";
  }
}
