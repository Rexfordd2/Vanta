"use server";

import { z } from "zod";
import { createBetaLead } from "@/lib/supabase/repositories/marketing";
import { hasSupabasePublicEnv } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const betaLeadSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name."),
  email: z
    .string()
    .trim()
    .email("Enter a valid work email.")
    .transform((value) => value.toLowerCase()),
  programName: z.string().trim().min(2, "Enter your program or school."),
  title: z.string().trim().min(2, "Enter your role or title."),
  sport: z.string().trim().min(2, "Enter your sport."),
  athleteCountRange: z.string().trim().min(1, "Choose an athlete count range."),
  notes: z.string().trim().max(600, "Keep notes under 600 characters.").optional(),
});

export interface BetaLeadFormState {
  status: "idle" | "success" | "error";
  message: string;
  fieldErrors?: Partial<Record<keyof z.infer<typeof betaLeadSchema>, string>>;
}

export const initialBetaLeadFormState: BetaLeadFormState = {
  status: "idle",
  message: "",
};

export async function submitBetaLead(
  _prevState: BetaLeadFormState,
  formData: FormData
): Promise<BetaLeadFormState> {
  const parsed = betaLeadSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    programName: formData.get("programName"),
    title: formData.get("title"),
    sport: formData.get("sport"),
    athleteCountRange: formData.get("athleteCountRange"),
    notes: formData.get("notes") || undefined,
  });

  if (!parsed.success) {
    const flattened = parsed.error.flatten().fieldErrors;

    return {
      status: "error",
      message: "Check the highlighted fields and try again.",
      fieldErrors: {
        fullName: flattened.fullName?.[0],
        email: flattened.email?.[0],
        programName: flattened.programName?.[0],
        title: flattened.title?.[0],
        sport: flattened.sport?.[0],
        athleteCountRange: flattened.athleteCountRange?.[0],
        notes: flattened.notes?.[0],
      },
    };
  }

  if (!hasSupabasePublicEnv()) {
    return {
      status: "error",
      message:
        "Lead capture is not configured yet. Add Supabase environment variables to enable beta requests.",
    };
  }

  try {
    const client = createSupabaseServerClient();

    await createBetaLead(client, {
      full_name: parsed.data.fullName,
      email: parsed.data.email,
      program_name: parsed.data.programName,
      athlete_count_range: parsed.data.athleteCountRange,
      notes: parsed.data.notes ?? null,
      metadata: {
        audience: "coach",
        title: parsed.data.title,
        sport: parsed.data.sport,
        source: "marketing-beta-page",
      },
    });

    return {
      status: "success",
      message: "Request received. We will reach out with beta details shortly.",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";

    if (message.toLowerCase().includes("beta_leads_email_key")) {
      return {
        status: "success",
        message: "That email is already on the beta list. We will follow up soon.",
      };
    }

    return {
      status: "error",
      message: "We could not save your request. Please try again in a moment.",
    };
  }
}
