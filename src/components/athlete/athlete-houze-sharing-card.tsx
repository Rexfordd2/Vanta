"use client";

/**
 * Athlete Houze sharing card for Settings.
 *
 * Lets an athlete paste the one-time code from Athlete Houze, confirm what is
 * shared, see whether sharing is on, and stop it.
 */

import { useCallback, useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import {
  disconnectAthleteHouzeAction,
  getAthleteHouzeSharingAction,
  linkAthleteHouzeAction,
  type AthleteHouzeActionResult,
  type AthleteHouzeSharingState,
} from "@/app/app/settings/athlete-houze-actions";

function Feedback({ result }: { result: AthleteHouzeActionResult | null }) {
  if (!result) return null;
  return (
    <div
      role={result.ok ? "status" : "alert"}
      aria-live={result.ok ? "polite" : "assertive"}
      className={`rounded-sm px-3 py-2.5 text-sm ${
        result.ok
          ? "border border-signal-green/30 bg-signal-green/10 text-signal-green"
          : "border border-signal-red/30 bg-signal-red/10 text-signal-red"
      }`}
    >
      {result.ok ? result.message : result.error}
    </div>
  );
}

function formatDate(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString();
}

export function AthleteHouzeSharingCard() {
  const [state, setState] = useState<AthleteHouzeSharingState | null | "loading">(
    "loading"
  );
  const [result, setResult] = useState<AthleteHouzeActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  const load = useCallback(async () => {
    setState(await getAthleteHouzeSharingAction());
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (state === "loading" || state === null) return null;

  const linked = state.status === "linked";
  const linkedOn = formatDate(state.linkedAt);

  return (
    <Card flush>
      <div className="p-4 flex flex-col gap-4" data-testid="athlete-houze-sharing">
        <div>
          <h2 className="label">Athlete Houze sharing</h2>
          <p className="text-vanta-smoke text-xs mt-0.5">
            {linked
              ? `On${linkedOn ? ` since ${linkedOn}` : ""}. New assessment results (movement, score and confidence) go to your Athlete Houze profile. Videos are never shared.`
              : "Off. Link your Athlete Houze profile to share new assessment results (movement, score and confidence). Videos are never shared."}
          </p>
        </div>

        {linked ? (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const formData = new FormData(e.currentTarget);
              setResult(null);
              startTransition(async () => {
                const res = await disconnectAthleteHouzeAction(formData);
                setResult(res);
                await load();
              });
            }}
          >
            <label className="flex items-start gap-2 text-sm text-vanta-ash">
              <input type="checkbox" name="confirm" required className="mt-1" />
              <span>Stop sending my new results to Athlete Houze.</span>
            </label>
            <Feedback result={result} />
            <Button type="submit" variant="secondary" fullWidth disabled={pending}>
              {pending ? "Stopping…" : "Stop sharing"}
            </Button>
          </form>
        ) : !state.available ? (
          <p className="text-vanta-smoke text-xs">
            Linking with Athlete Houze isn&apos;t turned on yet.
          </p>
        ) : !state.eligible ? (
          <p className="text-vanta-smoke text-xs" role="note">
            {state.ineligibleReason}
          </p>
        ) : (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const formData = new FormData(e.currentTarget);
              setResult(null);
              startTransition(async () => {
                const res = await linkAthleteHouzeAction(formData);
                setResult(res);
                if (res.ok) await load();
              });
            }}
          >
            <FormField
              id="athleteHouzeCode"
              name="code"
              label="Pairing code from Athlete Houze"
              hint="In Athlete Houze, open your athlete's connections and create a Vanta code. It lasts 15 minutes and works once."
              placeholder="AHVA-XXXX-XXXX"
              autoComplete="off"
              maxLength={20}
              required
            />
            <label className="flex items-start gap-2 text-sm text-vanta-ash">
              <input type="checkbox" name="consent" required className="mt-1" />
              <span>
                Share my new Vanta assessment results with the Athlete Houze
                athlete profile that made this code. I can stop sharing here at
                any time.
              </span>
            </label>
            <Feedback result={result} />
            <Button type="submit" variant="primary" fullWidth disabled={pending}>
              {pending ? "Linking…" : "Link Athlete Houze"}
            </Button>
          </form>
        )}
      </div>
    </Card>
  );
}
