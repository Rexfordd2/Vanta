import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  generateInvitationToken,
  hashInvitationToken,
} from "@/lib/auth/invitation-token";
import {
  createEnrollmentInvitation,
  resolveEnrollmentInvitation,
  revokeEnrollmentInvitation,
  consumeEnrollmentInvitation,
} from "@/lib/auth/enrollment-invitations";
import { normalizeInviteEmail } from "@/lib/coach/invite-validation";

const store = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>,
}));

function makeAdmin() {
  return {
    from: (table: string) => {
      if (table !== "enrollment_invitations") {
        throw new Error(`unexpected table ${table}`);
      }
      return {
        update: (patch: Record<string, unknown>) => ({
          eq: (col: string, val: unknown) => {
            const apply = (col2?: string, val2?: unknown) => {
              for (const row of store.rows) {
                const matchPrimary = row[col] === val;
                const matchSecondary =
                  col2 === undefined || row[col2] === val2;
                if (matchPrimary && matchSecondary) {
                  Object.assign(row, patch);
                }
              }
              return Promise.resolve({ error: null });
            };
            // Default: match pending rows for supersede path (email + role + status)
            for (const row of store.rows) {
              if (row[col] === val && row.status === "pending") {
                Object.assign(row, patch);
              }
            }
            return {
              eq: (col2: string, val2: unknown) => ({
                eq: (col3: string, val3: unknown) => {
                  for (const row of store.rows) {
                    if (
                      row[col] === val &&
                      row[col2] === val2 &&
                      row[col3] === val3
                    ) {
                      Object.assign(row, patch);
                    }
                  }
                  return Promise.resolve({ error: null });
                },
                then: (resolve: (v: { error: null }) => void) =>
                  resolve({ error: null }),
              }),
              then: (resolve: (v: { error: null }) => void) => {
                void apply();
                resolve({ error: null });
              },
            };
          },
        }),
        insert: (row: Record<string, unknown>) => ({
          select: () => ({
            single: async () => {
              const inserted = {
                id: "inv-1",
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
                accepted_at: null,
                revoked_at: null,
                auth_user_id: null,
                delivery_status: "pending",
                delivery_error_code: null,
                ...row,
              };
              store.rows.push(inserted);
              return { data: inserted, error: null };
            },
          }),
        }),
        select: () => ({
          eq: (col: string, val: unknown) => ({
            maybeSingle: async () => {
              const found = store.rows.find((r) => r[col] === val) ?? null;
              return { data: found, error: null };
            },
            eq: (col2: string, val2: unknown) => ({
              maybeSingle: async () => {
                const found =
                  store.rows.find((r) => r[col] === val && r[col2] === val2) ??
                  null;
                return { data: found, error: null };
              },
            }),
          }),
        }),
      };
    },
    rpc: async (
      _name: string,
      args: {
        p_invitation_id: string;
        p_auth_user_id: string;
        p_email: string;
      }
    ) => {
      const row = store.rows.find((r) => r.id === args.p_invitation_id);
      if (
        !row ||
        row.status !== "pending" ||
        row.email !== args.p_email ||
        new Date(String(row.expires_at)).getTime() <= Date.now()
      ) {
        return { data: null, error: null };
      }
      row.status = "accepted";
      row.accepted_at = new Date().toISOString();
      row.auth_user_id = args.p_auth_user_id;
      return { data: row, error: null };
    },
  };
}

describe("enrollment invitations", () => {
  beforeEach(() => {
    store.rows = [];
  });

  it("normalizes email case and whitespace", () => {
    expect(normalizeInviteEmail("  Coach@Example.COM ")).toBe(
      "coach@example.com"
    );
  });

  it("persists hash only — raw token never stored on row", async () => {
    const admin = makeAdmin() as never;
    const result = await createEnrollmentInvitation(admin, {
      email: " Athlete@Example.com ",
      role: "athlete",
      invitedBy: "c7e0f1fb-2362-4898-8e77-53e6b5ef33f3",
      teamId: "t7e0f1fb-2362-4898-8e77-53e6b5ef33f3",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(store.rows[0]?.token_hash).toBe(hashInvitationToken(result.rawToken));
    expect(store.rows[0]?.token_hash).not.toBe(result.rawToken);
    expect(store.rows[0]?.email).toBe("athlete@example.com");
  });

  it("rejects email mismatch and expired tokens", async () => {
    const admin = makeAdmin() as never;
    const created = await createEnrollmentInvitation(admin, {
      email: "a@example.com",
      role: "coach",
      invitedBy: null,
      teamId: null,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const mismatch = await resolveEnrollmentInvitation(admin, {
      rawToken: created.rawToken,
      email: "other@example.com",
    });
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) expect(mismatch.reason).toBe("email_mismatch");

    store.rows[0]!.expires_at = new Date(Date.now() - 1000).toISOString();
    const expired = await resolveEnrollmentInvitation(admin, {
      rawToken: created.rawToken,
      email: "a@example.com",
    });
    expect(expired.ok).toBe(false);
    if (!expired.ok) expect(expired.reason).toBe("expired");
  });

  it("revokes pending invitations and blocks resolve", async () => {
    const admin = makeAdmin() as never;
    const created = await createEnrollmentInvitation(admin, {
      email: "a@example.com",
      role: "coach",
      invitedBy: null,
      teamId: null,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    store.rows[0]!.status = "revoked";
    const resolved = await resolveEnrollmentInvitation(admin, {
      rawToken: created.rawToken,
    });
    expect(resolved.ok).toBe(false);
    if (!resolved.ok) expect(resolved.reason).toBe("revoked");

    // Fresh pending for revoke API path
    store.rows[0]!.status = "pending";
    const revoked = await revokeEnrollmentInvitation(admin, "inv-1");
    expect(revoked.ok).toBe(true);
  });

  it("consumes invitation once — concurrent second consume fails", async () => {
    const admin = makeAdmin() as never;
    const created = await createEnrollmentInvitation(admin, {
      email: "a@example.com",
      role: "coach",
      invitedBy: null,
      teamId: null,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const first = await consumeEnrollmentInvitation(admin, {
      invitationId: "inv-1",
      authUserId: "u1",
      email: "a@example.com",
    });
    expect(first?.status).toBe("accepted");

    const second = await consumeEnrollmentInvitation(admin, {
      invitationId: "inv-1",
      authUserId: "u2",
      email: "a@example.com",
    });
    expect(second).toBeNull();
  });

  it("rejects unknown tokens", async () => {
    const admin = makeAdmin() as never;
    const resolved = await resolveEnrollmentInvitation(admin, {
      rawToken: generateInvitationToken(),
    });
    expect(resolved.ok).toBe(false);
  });
});
