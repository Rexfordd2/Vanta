import type { ArenaCrewShareCard } from "@/lib/arena/crew-ui";

const keyFor = (crewId: string) => `vanta-arena-crew-code:${crewId}`;

export function persistArenaCrewCode(crewId: string, issued: ArenaCrewShareCard): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(
    keyFor(crewId),
    JSON.stringify({
      shortCode: issued.shortCode,
      shareUrl: issued.shareUrl,
      shareText: issued.shareText,
      qr: issued.qr,
    } satisfies ArenaCrewShareCard)
  );
}

export function readArenaCrewCode(crewId: string): ArenaCrewShareCard | null {
  if (typeof window === "undefined") return null;
  const raw = window.sessionStorage.getItem(keyFor(crewId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as ArenaCrewShareCard;
    if (!parsed.shortCode || !parsed.shareUrl || !parsed.qr) return null;
    return parsed;
  } catch {
    return null;
  }
}
