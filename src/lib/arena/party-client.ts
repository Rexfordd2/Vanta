import type { ArenaPartyShareCard } from "@/lib/arena/party-ui";

const keyFor = (roomId: string) => `vanta-arena-room-code:${roomId}`;

export function persistArenaRoomCode(roomId: string, issued: ArenaPartyShareCard): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(
    keyFor(roomId),
    JSON.stringify({
      shortCode: issued.shortCode,
      shareUrl: issued.shareUrl,
      shareText: issued.shareText,
      qr: issued.qr,
    } satisfies ArenaPartyShareCard)
  );
}

export function readArenaRoomCode(roomId: string): ArenaPartyShareCard | null {
  if (typeof window === "undefined") return null;
  const raw = window.sessionStorage.getItem(keyFor(roomId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as ArenaPartyShareCard;
    if (!parsed.shortCode || !parsed.shareUrl || !parsed.qr) return null;
    return parsed;
  } catch {
    return null;
  }
}
