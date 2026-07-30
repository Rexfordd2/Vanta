"use client";

import { useActionState, useEffect, useId, useRef } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { FeedbackBanner } from "@/components/ui/feedback-banner";
import {
  formControlInputClasses,
  formControlNativeSelectComfortableClasses,
  formControlTextareaOpenClasses,
  formControlErrorTextClasses,
} from "@/components/ui/form-field";
import { submitBetaLead } from "@/app/(marketing)/beta/actions";
import type { BetaLeadFormState } from "@/app/(marketing)/beta/actions";
import { track } from "@/lib/analytics";

function SubmitButton() {
  const { pending } = useFormStatus();

  return (
    <Button
      variant="primary"
      size="lg"
      fullWidth
      type="submit"
      disabled={pending}
      aria-busy={pending}
    >
      {pending ? "Submitting..." : "Request Coach Access"}
    </Button>
  );
}

function FieldError({
  id,
  error,
}: {
  id: string;
  error?: string;
}) {
  if (!error) {
    return null;
  }

  return (
    <p id={id} className={formControlErrorTextClasses()} role="alert">
      {error}
    </p>
  );
}

const athleteCountOptions = [
  "1-10 athletes",
  "11-25 athletes",
  "26-40 athletes",
  "41-60 athletes",
  "61+ athletes",
];

export function BetaLeadForm() {
  const formId = useId();
  const err = (name: string) => `${formId}-err-${name}`;

  const initialState: BetaLeadFormState = {
    status: "idle",
    message: "",
  };

  const [state, formAction] = useActionState<BetaLeadFormState, FormData>(
    submitBetaLead,
    initialState
  );

  const trackedSuccess = useRef(false);
  useEffect(() => {
    if (state.status === "success" && !trackedSuccess.current) {
      trackedSuccess.current = true;
      track("coach_beta_request", { source: "beta_lead_form" });
      track("beta_cta_clicked", { source: "beta_lead_submit", href: "/beta" });
    }
  }, [state.status]);

  const footerTone =
    state.status === "success"
      ? "success"
      : state.status === "error"
        ? "error"
        : ("neutral" as const);

  return (
    <form action={formAction} className="flex flex-col gap-5" noValidate>
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="flex flex-col gap-2">
          <span className="label">Full name</span>
          <input
            id={`${formId}-fullName`}
            name="fullName"
            type="text"
            placeholder="Coach name"
            className={formControlInputClasses()}
            aria-invalid={Boolean(state.fieldErrors?.fullName)}
            aria-describedby={
              state.fieldErrors?.fullName ? err("fullName") : undefined
            }
          />
          <FieldError id={err("fullName")} error={state.fieldErrors?.fullName} />
        </label>

        <label className="flex flex-col gap-2">
          <span className="label">Work email</span>
          <input
            id={`${formId}-email`}
            name="email"
            type="email"
            placeholder="coach@school.edu"
            className={formControlInputClasses()}
            autoComplete="email"
            aria-invalid={Boolean(state.fieldErrors?.email)}
            aria-describedby={
              state.fieldErrors?.email ? err("email") : undefined
            }
          />
          <FieldError id={err("email")} error={state.fieldErrors?.email} />
        </label>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <label className="flex flex-col gap-2">
          <span className="label">Program or school</span>
          <input
            id={`${formId}-programName`}
            name="programName"
            type="text"
            placeholder="Westfield Football"
            className={formControlInputClasses()}
            aria-invalid={Boolean(state.fieldErrors?.programName)}
            aria-describedby={
              state.fieldErrors?.programName ? err("programName") : undefined
            }
          />
          <FieldError
            id={err("programName")}
            error={state.fieldErrors?.programName}
          />
        </label>

        <label className="flex flex-col gap-2">
          <span className="label">Role</span>
          <input
            id={`${formId}-title`}
            name="title"
            type="text"
            placeholder="Head strength coach"
            className={formControlInputClasses()}
            aria-invalid={Boolean(state.fieldErrors?.title)}
            aria-describedby={
              state.fieldErrors?.title ? err("title") : undefined
            }
          />
          <FieldError id={err("title")} error={state.fieldErrors?.title} />
        </label>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <label className="flex flex-col gap-2">
          <span className="label">Sport</span>
          <input
            id={`${formId}-sport`}
            name="sport"
            type="text"
            placeholder="Football"
            className={formControlInputClasses()}
            aria-invalid={Boolean(state.fieldErrors?.sport)}
            aria-describedby={
              state.fieldErrors?.sport ? err("sport") : undefined
            }
          />
          <FieldError id={err("sport")} error={state.fieldErrors?.sport} />
        </label>

        <label className="flex flex-col gap-2">
          <span className="label">Athlete volume</span>
          <select
            id={`${formId}-athleteCountRange`}
            name="athleteCountRange"
            defaultValue=""
            className={formControlNativeSelectComfortableClasses()}
            aria-invalid={Boolean(state.fieldErrors?.athleteCountRange)}
            aria-describedby={
              state.fieldErrors?.athleteCountRange
                ? err("athleteCountRange")
                : undefined
            }
          >
            <option value="" disabled>
              Select a range
            </option>
            {athleteCountOptions.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          <FieldError
            id={err("athleteCountRange")}
            error={state.fieldErrors?.athleteCountRange}
          />
        </label>
      </div>

      <label className="flex flex-col gap-2">
        <span className="label">What would make this valuable fastest?</span>
        <textarea
          id={`${formId}-notes`}
          name="notes"
          rows={4}
          placeholder="Tell us the movements, athlete group, or review bottleneck you want Vanta to solve first."
          className={formControlTextareaOpenClasses()}
          aria-invalid={Boolean(state.fieldErrors?.notes)}
          aria-describedby={
            state.fieldErrors?.notes ? err("notes") : undefined
          }
        />
        <FieldError id={err("notes")} error={state.fieldErrors?.notes} />
      </label>

      <SubmitButton />

      <FeedbackBanner
        tone={footerTone}
        role={
          state.status === "error"
            ? "alert"
            : state.status === "success"
              ? "status"
              : undefined
        }
        aria-live={
          state.status === "idle"
            ? undefined
            : state.status === "error"
              ? "assertive"
              : "polite"
        }
        className="text-sm leading-relaxed"
      >
        {state.status === "idle"
          ? "Coach beta requests go directly into our onboarding queue."
          : state.message}
      </FeedbackBanner>
    </form>
  );
}
