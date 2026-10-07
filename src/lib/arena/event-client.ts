import type { ArenaEventShareCard } from "@/lib/arena/event-ui";

const keyFor = (eventId: string) => `vanta-arena-event-code:${eventId}`;

export function persistArenaEventCode(
  eventId: string,
  issued: ArenaEventShareCard
): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(
    keyFor(eventId),
    JSON.stringify({
      shortCode: issued.shortCode,
      shareUrl: issued.shareUrl,
      shareText: issued.shareText,
      qr: issued.qr,
    } satisfies ArenaEventShareCard)
  );
}

export function readArenaEventCode(eventId: string): ArenaEventShareCard | null {
  if (typeof window === "undefined") return null;
  const raw = window.sessionStorage.getItem(keyFor(eventId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as ArenaEventShareCard;
    if (!parsed.shortCode || !parsed.shareUrl || !parsed.qr) return null;
    return parsed;
  } catch {
    return null;
  }
}
