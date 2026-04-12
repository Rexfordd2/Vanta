"use server";

import type { Route } from "next";
import { redirect } from "next/navigation";
import { createSupabaseServerComponentClient } from "@/lib/supabase/ssr";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { EmailOtpType } from "@supabase/supabase-js";
import type { UserRole } from "@/lib/supabase/database.types";

// ─── Login ───────────────────────────────────────────────────────────────────

export async function loginAction(formData: FormData): Promise<void> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const next = String(formData.get("next") ?? "").trim();

  if (!email || !password) {
    redirect("/login?error=fields-required");
  }

  const supabase = await createSupabaseServerComponentClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    redirect("/login?error=invalid-credentials");
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const role = (user?.user_metadata?.role ?? null) as UserRole | null;

  const destination: Route =
    next && next.startsWith("/") && !next.startsWith("//")
      ? (next as Route)
      : roleHome(role);

  redirect(destination);
}

// ─── Sign Up ─────────────────────────────────────────────────────────────────

export async function signupAction(formData: FormData): Promise<void> {
  const firstName = String(formData.get("firstName") ?? "").trim();
  const lastName = String(formData.get("lastName") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const role = String(formData.get("role") ?? "") as UserRole;

  if (!firstName || !lastName || !email || !password) {
    redirect("/signup?error=fields-required");
  }
  if (password.length < 8) {
    redirect("/signup?error=password-too-short");
  }
  if (role !== "athlete" && role !== "coach") {
    redirect("/signup?error=invalid-role");
  }

  const supabase = await createSupabaseServerComponentClient();

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: {
        role,
        full_name: `${firstName} ${lastName}`.trim(),
        first_name: firstName,
        last_name: lastName,
      },
    },
  });

  if (error) {
    if (error.message.toLowerCase().includes("already registered")) {
      redirect("/signup?error=already-registered");
    }
    redirect("/signup?error=signup-failed");
  }

  if (!data.user) {
    redirect("/signup?error=signup-failed");
  }

  // Create profile record immediately so the role is available on first login.
  const admin = getSupabaseAdminClient();
  const fullName = `${firstName} ${lastName}`.trim();

  await admin.from("profiles").upsert(
    {
      id: data.user.id,
      role,
      email,
      full_name: fullName,
      onboarding_completed: false,
    },
    { onConflict: "id" }
  );

  if (role === "athlete") {
    await admin.from("athlete_profiles").upsert(
      {
        id: data.user.id,
        display_name: fullName,
        first_name: firstName || null,
        last_name: lastName || null,
      },
      { onConflict: "id" }
    );
  } else if (role === "coach") {
    await admin.from("coach_profiles").upsert(
      { id: data.user.id },
      { onConflict: "id" }
    );
  }

  // If email confirmation is disabled the session is already active.
  if (data.session) {
    redirect(roleHome(role));
  }

  redirect("/login?message=check-email");
}

// ─── Logout ──────────────────────────────────────────────────────────────────

export async function logoutAction(): Promise<void> {
  const supabase = await createSupabaseServerComponentClient();
  await supabase.auth.signOut();
  redirect("/");
}

// ─── Accept Invite ───────────────────────────────────────────────────────────

/**
 * Called from the /invite page after the athlete fills in their details.
 * By this point the auth/callback route has already exchanged the invite token
 * for a session, so we just need to set the password and create the profile.
 */
export async function acceptInviteAction(formData: FormData): Promise<void> {
  const fullName = String(formData.get("fullName") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!fullName || !password) {
    redirect("/invite?error=fields-required");
  }
  if (password.length < 8) {
    redirect("/invite?error=password-too-short");
  }

  const supabase = await createSupabaseServerComponentClient();

  const {
    data: { user },
    error: sessionError,
  } = await supabase.auth.getUser();

  if (sessionError || !user) {
    redirect("/invite?error=session-expired");
  }

  const { error: updateError } = await supabase.auth.updateUser({
    password,
    data: {
      role: "athlete",
      full_name: fullName,
    },
  });

  if (updateError) {
    redirect("/invite?error=update-failed");
  }

  const admin = getSupabaseAdminClient();
  const nameParts = fullName.split(" ");
  const firstName = nameParts[0] ?? fullName;
  const lastName = nameParts.slice(1).join(" ") || null;

  await admin.from("profiles").upsert(
    {
      id: user.id,
      role: "athlete",
      email: user.email!,
      full_name: fullName,
      onboarding_completed: false,
    },
    { onConflict: "id" }
  );

  await admin.from("athlete_profiles").upsert(
    {
      id: user.id,
      display_name: fullName,
      first_name: firstName,
      last_name: lastName,
    },
    { onConflict: "id" }
  );

  redirect("/app");
}

// ─── Password Reset Request ───────────────────────────────────────────────────

export async function requestPasswordResetAction(
  formData: FormData
): Promise<void> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();

  if (!email) {
    redirect("/forgot-password?error=email-required");
  }

  const supabase = await createSupabaseServerComponentClient();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${appUrl}/auth/callback?next=/login/reset-password`,
  });

  if (error) {
    // Log but do not reveal whether the email exists.
    console.error("[auth] resetPasswordForEmail error:", error.message);
  }

  redirect("/login?message=check-email");
}

// ─── Password Update (reset-password page after callback) ────────────────────

/**
 * Called from /login/reset-password after the user arrives via the password-
 * reset email link. By this point auth/callback has already exchanged the OTP
 * and established a session — we just update the password and redirect home.
 */
export async function updatePasswordAction(
  formData: FormData
): Promise<void> {
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirmPassword") ?? "");

  if (!password || !confirm) {
    redirect("/login/reset-password?error=fields-required");
  }
  if (password.length < 8) {
    redirect("/login/reset-password?error=password-too-short");
  }
  if (password !== confirm) {
    redirect("/login/reset-password?error=passwords-mismatch");
  }

  const supabase = await createSupabaseServerComponentClient();

  const {
    data: { user },
    error: sessionError,
  } = await supabase.auth.getUser();

  if (sessionError || !user) {
    redirect("/login?error=auth-callback-failed");
  }

  const { error: updateError } = await supabase.auth.updateUser({ password });

  if (updateError) {
    console.error("[auth] updateUser password error:", updateError.message);
    redirect("/login/reset-password?error=update-failed");
  }

  const role = (user.user_metadata?.role ?? null) as UserRole | null;
  redirect(roleHome(role));
}

// ─── Internal helper ─────────────────────────────────────────────────────────

function roleHome(role: UserRole | null): Route {
  if (role === "coach") return "/coach";
  if (role === "athlete") return "/app";
  if (role === "admin") return "/internal/dashboard";
  return "/";
}

// Re-export the EmailOtpType so the callback route can use it without
// depending on @supabase/supabase-js directly.
export type { EmailOtpType };
