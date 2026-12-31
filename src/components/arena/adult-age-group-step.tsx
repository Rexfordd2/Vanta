"use client";

/**
 * Shown on an adults-only beta page when the athlete has no age group on
 * file. They save it once; at 18 or older the page opens, otherwise it stays
 * closed. Only support can change an age group after it is saved.
 */

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormField, formControlNativeSelectClasses } from "@/components/ui/form-field";
import { saveAgeGroupAction } from "@/app/app/age-group-actions";
import {
  AGE_BANDS,
  AGE_BAND_LABELS,
  isMinorAgeBand,
  isUnder13,
  type AgeBand,
} from "@/lib/trust/age-band";

export function AdultAgeGroupStep({ feature }: { feature: string }) {
  const router = useRouter();
  const [band, setBand] = useState<AgeBand | "">("");
  const [error, setError] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const [pending, startTransition] = useTransition();
  const needsGuardian = band !== "" && isMinorAgeBand(band) && !isUnder13(band);

  if (closed) {
    return (
      <Card flush>
        <p className="p-4 text-sm text-fg" role="status" data-testid="age-group-closed">
          Your age group is saved. {feature} is open to athletes 18 and over during the beta.
        </p>
      </Card>
    );
  }

  return (
    <Card flush>
      <form
        className="flex flex-col gap-3 p-4"
        data-testid="adult-age-group-step"
        aria-labelledby="adult-age-group-heading"
        onSubmit={(e) => {
          e.preventDefault();
          const formData = new FormData(e.currentTarget);
          setError(null);
          startTransition(async () => {
            const res = await saveAgeGroupAction(formData);
            if (!res.ok) {
              setError(res.error);
              return;
            }
            if (res.ageBand === "18_plus") router.refresh();
            else setClosed(true);
          });
        }}
      >
        <h2 id="adult-age-group-heading" className="label">Add your age group</h2>
        <p className="text-vanta-smoke text-xs">
          {feature} is open to athletes 18 and over during the beta. Save your age group once to
          open it. Only support can change it after that.
        </p>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="adultAgeBand" className="label">Your age group</label>
          <select
            id="adultAgeBand"
            name="ageBand"
            required
            value={band}
            onChange={(e) => setBand(e.target.value as AgeBand | "")}
            className={formControlNativeSelectClasses()}
          >
            <option value="" disabled>
              Choose one
            </option>
            {AGE_BANDS.map((value) => (
              <option key={value} value={value}>
                {AGE_BAND_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        {needsGuardian ? (
          <>
            <FormField
              id="adultGuardianEmail"
              name="guardianEmail"
              type="email"
              label="Parent or guardian's email"
              autoComplete="off"
              maxLength={254}
              required
            />
            <label className="flex items-start gap-2 text-sm text-vanta-ash">
              <input type="checkbox" name="guardianAttestation" required className="mt-1" />
              <span>My parent or guardian agreed to this age group being saved on my Vanta account.</span>
            </label>
          </>
        ) : null}
        {error ? (
          <div
            role="alert"
            className="rounded-sm border border-signal-red/30 bg-signal-red/10 px-3 py-2.5 text-sm text-signal-red"
          >
            {error}
          </div>
        ) : null}
        <Button type="submit" variant="secondary" fullWidth disabled={pending || band === ""}>
          {pending ? "Saving…" : "Save age group"}
        </Button>
      </form>
    </Card>
  );
}
