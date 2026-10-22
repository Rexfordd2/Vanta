export type HouzeEnrollmentStatus = "pending" | "linked" | "disconnected";

export type EnrollmentWriter = {
  from: (table: "athlete_houze_enrollments") => {
    upsert: (
      row: {
        vanta_user_id: string;
        status: HouzeEnrollmentStatus;
        houze_identity_id: string | null;
        connected_at: string | null;
        updated_at: string;
      },
      options: { onConflict: "vanta_user_id" },
    ) => Promise<{ error: { message: string } | null }>;
  };
};

/** Stores the Houze acknowledgement. A write failure must not be shown as connected. */
export async function recordLinkedEnrollment(
  client: EnrollmentWriter,
  input: { vantaUserId: string; identityId: string | null; now?: Date },
): Promise<{ stored: true } | { stored: false }> {
  const now = (input.now ?? new Date()).toISOString();
  const { error } = await client.from("athlete_houze_enrollments").upsert(
    {
      vanta_user_id: input.vantaUserId,
      status: "linked",
      houze_identity_id: input.identityId,
      connected_at: now,
      updated_at: now,
    },
    { onConflict: "vanta_user_id" },
  );
  return error ? { stored: false } : { stored: true };
}
