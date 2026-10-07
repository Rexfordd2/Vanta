import { isMinorAgeBand, type AgeBand } from "@/lib/trust/age-band";

export const ARENA_GENERIC_DISPLAY_LABEL = "Athlete";

export type ArenaDisplayIdentityInput = {
  displayName: string | null | undefined;
  ageBand: AgeBand | null | undefined;
  profileSharingEnabled: boolean | null | undefined;
};

/**
 * Public/shared Arena identity. Legal names are never used.
 * Minors and anyone who has not opted into profile sharing stay generic.
 */
export function arenaDisplayLabel(input: ArenaDisplayIdentityInput): string {
  const sharing = input.profileSharingEnabled === true;
  const ageBand = input.ageBand ?? null;
  if (!sharing) return ARENA_GENERIC_DISPLAY_LABEL;
  if (ageBand == null || isMinorAgeBand(ageBand) || ageBand !== "18_plus") {
    return ARENA_GENERIC_DISPLAY_LABEL;
  }
  const name = input.displayName?.trim();
  return name && name.length > 0 ? name.slice(0, 60) : ARENA_GENERIC_DISPLAY_LABEL;
}

export function arenaProjectionHasPrivateFields(
  payload: Record<string, unknown>
): boolean {
  const blocked = [
    "videoUrl",
    "video_url",
    "video_path",
    "storage_path",
    "full_name",
    "fullName",
    "first_name",
    "last_name",
    "email",
    "date_of_birth",
    "guardian_email",
    "biography",
    "bio",
    "passport",
  ];
  return blocked.some((key) => key in payload && payload[key] != null);
}

/**
 * Optional avatar for the viewer's own Arena card only.
 * Minors and anyone who stayed generic never get an image URL.
 */
export function arenaDisplayAvatarUrl(input: {
  label: string;
  avatarUrl: string | null | undefined;
}): string | null {
  if (input.label === ARENA_GENERIC_DISPLAY_LABEL) return null;
  const url = input.avatarUrl?.trim() ?? "";
  if (!/^https:\/\//i.test(url)) return null;
  if (url.length > 500) return null;
  return url;
}
