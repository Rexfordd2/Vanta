import { FLAGS } from "@/config/feature-flags";
import { getArenaAdultBetaAccessAction } from "@/app/app/arena-pack-actions";
import type { SoloAccess } from "@/components/solo/solo-links";

/** What a solo athlete can reach. Movement Lab is adults only; any error counts as no. */
export async function loadSoloAccess(): Promise<SoloAccess> {
  let movementLab = false;
  if (FLAGS.movementLab && !FLAGS.demoMode) {
    try {
      movementLab = (await getArenaAdultBetaAccessAction()).allowed;
    } catch {
      movementLab = false;
    }
  }
  return { movementLab, arcade: FLAGS.gameMode };
}
