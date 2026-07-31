"use client";

import { useCallback, useEffect, useState } from "react";
import { formControlInputClasses } from "@/components/ui/form-field";
import { focusRingClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type InvitationSummary = {
  id: string;
  role: string;
  status: string;
  delivery_status: string;
  delivery_error_code: string | null;
  expires_at: string;
  created_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
};

export function EnrollmentOperatorPanel() {
  const [role, setRole] = useState<"coach" | "athlete">("coach");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [invitations, setInvitations] = useState<InvitationSummary[]>([]);

  const loadInvitations = useCallback(async () => {
    try {
      const res = await fetch("/api/internal/enrollment-invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "list" }),
      });
      const body = (await res.json()) as {
        ok?: boolean;
        invitations?: InvitationSummary[];
        error?: string;
      };
      if (res.ok && body.ok && body.invitations) {
        setInvitations(body.invitations);
      }
    } catch {
      // Non-fatal for panel load.
    }
  }, []);

  useEffect(() => {
    void loadInvitations();
  }, [loadInvitations]);

  async function submitInvite(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    setError(null);
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const coachId = String(form.get("coachId") ?? "").trim();
    try {
      const res = await fetch("/api/internal/enrollment-invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          role,
          email,
          ...(role === "athlete" ? { coachId } : {}),
        }),
      });
      const body = (await res.json()) as {
        ok?: boolean;
        message?: string;
        error?: string;
        state?: string;
        invitationId?: string;
        deliveryStatus?: string;
      };
      if (!res.ok || !body.ok) {
        setError(
          body.error ??
            (body.state === "provider_failure"
              ? "Provider could not deliver the invitation email."
              : "Invitation failed.")
        );
      } else {
        setMessage(
          `${body.message ?? "Invitation sent."} Status: ${body.deliveryStatus ?? "sent"}.`
        );
        event.currentTarget.reset();
        await loadInvitations();
      }
    } catch {
      setError("Network error.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(invitationId: string) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/internal/enrollment-invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "revoke", invitationId }),
      });
      const body = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !body.ok) {
        setError(body.error ?? "Revoke failed.");
      } else {
        setMessage("Invitation revoked.");
        await loadInvitations();
      }
    } catch {
      setError("Network error.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-10">
      <form onSubmit={submitInvite} className="flex flex-col gap-4 max-w-md">
        <div className="flex flex-col gap-1.5">
          <label className="label" htmlFor="role">
            Role
          </label>
          <select
            id="role"
            value={role}
            onChange={(e) => setRole(e.target.value as "coach" | "athlete")}
            className={formControlInputClasses()}
          >
            <option value="coach">Coach</option>
            <option value="athlete">Athlete</option>
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="label" htmlFor="email">
            Invitee email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            required
            autoComplete="off"
            className={formControlInputClasses()}
          />
        </div>

        {role === "athlete" && (
          <div className="flex flex-col gap-1.5">
            <label className="label" htmlFor="coachId">
              Coach profile ID (roster binding)
            </label>
            <input
              id="coachId"
              name="coachId"
              required
              autoComplete="off"
              placeholder="uuid"
              className={formControlInputClasses()}
            />
          </div>
        )}

        <button
          type="submit"
          disabled={busy}
          className={cn(
            focusRingClass,
            "rounded-sm bg-signal-blue px-4 py-2 text-sm font-medium text-vanta-white disabled:opacity-50"
          )}
        >
          {busy ? "Sending…" : "Send invitation"}
        </button>
      </form>

      {message && (
        <p className="text-sm text-vanta-ash" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="text-sm text-signal-red" role="alert">
          {error}
        </p>
      )}

      <div>
        <h2 className="text-lg font-semibold text-vanta-white mb-3">
          Recent invitations
        </h2>
        <p className="text-xs text-vanta-smoke mb-4">
          Emails are omitted from this list. Use delivery status and timestamps
          to diagnose failures.
        </p>
        <ul className="flex flex-col gap-2 font-mono text-xs text-vanta-ash">
          {invitations.length === 0 && (
            <li className="text-vanta-smoke">No invitations yet.</li>
          )}
          {invitations.map((inv) => (
            <li
              key={inv.id}
              className="flex flex-wrap items-center gap-3 border border-vanta-steel rounded-sm px-3 py-2"
            >
              <span>{inv.role}</span>
              <span>{inv.status}</span>
              <span>delivery:{inv.delivery_status}</span>
              {inv.delivery_error_code && (
                <span>err:{inv.delivery_error_code}</span>
              )}
              <span className="text-vanta-smoke">
                {new Date(inv.created_at).toISOString()}
              </span>
              {inv.status === "pending" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void revoke(inv.id)}
                  className={cn(
                    focusRingClass,
                    "ml-auto rounded-sm border border-signal-red/40 px-2 py-1 text-signal-red"
                  )}
                >
                  Revoke
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
