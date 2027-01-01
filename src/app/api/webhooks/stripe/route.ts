import { NextResponse } from "next/server";
import Stripe from "stripe";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { ensureDefaultCoachTeam } from "@/lib/auth/coach-team-bootstrap";

/**
 * Stripe webhook handler.
 *
 * RELIABILITY CONTRACT
 * ────────────────────
 * • Any Supabase write failure returns HTTP 500 so Stripe retries delivery.
 * • Stripe retries with exponential back-off for up to 3 days (configurable).
 * • All DB operations are naturally idempotent:
 *     - checkout.session.completed  → upsert(onConflict: "profile_id")
 *     - subscription.updated/deleted → SET status to a fixed value
 *   Re-delivery of the same event is safe.
 *
 * SECURITY
 * ────────
 * • Raw body is passed to constructEvent() — Next.js App Router does NOT
 *   automatically consume / buffer the body, so request.text() is fine.
 * • Signature verification is done before any DB access.
 */
export async function POST(request: Request) {
  const signature = request.headers.get("stripe-signature");
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  const stripeKey = process.env.STRIPE_SECRET_KEY;

  if (!stripeKey) {
    return NextResponse.json({ error: "Stripe not configured." }, { status: 503 });
  }

  if (!webhookSecret || !signature) {
    return NextResponse.json(
      { error: "Missing stripe-signature header or STRIPE_WEBHOOK_SECRET." },
      { status: 400 }
    );
  }

  const stripe = new Stripe(stripeKey);
  const body = await request.text();

  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
  } catch (err) {
    console.error("[webhooks/stripe] Signature verification failed:", err);
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 400 });
  }

  const admin = getSupabaseAdminClient();

  // ── checkout.session.completed ───────────────────────────────────────────────
  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const customerId = session.customer as string | null;
    const subscriptionId = session.subscription as string | null;
    const planKey = session.metadata?.planKey ?? null;
    const billingEmail = session.customer_email ?? session.customer_details?.email ?? null;
    const profileId = session.client_reference_id ?? null;

    if (customerId) {
      if (profileId) {
        const { error } = await admin.from("billing_customers").upsert(
          {
            profile_id: profileId,
            provider: "stripe",
            external_customer_id: customerId,
            subscription_status: "active",
            plan_key: planKey,
            billing_email: billingEmail,
            metadata: { stripeSubscriptionId: subscriptionId },
          },
          { onConflict: "profile_id" }
        );
        if (error) {
          console.error("[webhooks/stripe] checkout.session.completed upsert error:", error);
          // Return 500 so Stripe retries — upsert is idempotent on profile_id.
          return NextResponse.json({ error: "Database write failed." }, { status: 500 });
        }

        const { data: trustedUser, error: trustedRoleError } =
          await admin.auth.admin.getUserById(profileId);
        if (trustedRoleError || !trustedUser.user) {
          console.error("[webhooks/stripe] trusted role lookup failed");
          return NextResponse.json(
            { error: "Trusted role lookup failed." },
            { status: 500 }
          );
        }

        // Coach team bootstrap follows server-owned app_metadata only.
        // profiles.role and user_metadata.role are not authorization sources.
        if (trustedUser.user.app_metadata?.role === "coach") {
          const { data: profileRow } = await admin
            .from("profiles")
            .select("full_name")
            .eq("id", profileId)
            .maybeSingle();

          const { error: coachProfileErr } = await admin
            .from("coach_profiles")
            .upsert({ id: profileId }, { onConflict: "id" });
          if (coachProfileErr) {
            console.error(
              "[webhooks/stripe] coach_profiles upsert error:",
              coachProfileErr.message
            );
            return NextResponse.json({ error: "Database write failed." }, { status: 500 });
          }

          try {
            const display = profileRow?.full_name?.trim() || "Coach";
            await ensureDefaultCoachTeam(admin, profileId, `${display}'s team`);
          } catch (e) {
            console.error("[webhooks/stripe] coach default team bootstrap failed:", e);
            return NextResponse.json({ error: "Database write failed." }, { status: 500 });
          }
        }
      } else {
        // No profile_id means checkout was started unauthenticated.
        // Record as a warning; operator must link manually in Supabase.
        console.warn(
          "[webhooks/stripe] checkout.session.completed — no client_reference_id. " +
            `Customer: ${customerId}, email: ${billingEmail}. ` +
            "Link manually: UPDATE billing_customers SET profile_id = '<uuid>' " +
            `WHERE external_customer_id = '${customerId}';`
        );
      }
    }
  }

  // ── customer.subscription.deleted ───────────────────────────────────────────
  if (event.type === "customer.subscription.deleted") {
    const subscription = event.data.object as Stripe.Subscription;
    const customerId =
      typeof subscription.customer === "string"
        ? subscription.customer
        : subscription.customer.id;

    const { error } = await admin
      .from("billing_customers")
      .update({ subscription_status: "inactive" })
      .eq("external_customer_id", customerId);

    if (error) {
      console.error("[webhooks/stripe] subscription.deleted update error:", error);
      return NextResponse.json({ error: "Database write failed." }, { status: 500 });
    }
  }

  // ── customer.subscription.updated ───────────────────────────────────────────
  if (event.type === "customer.subscription.updated") {
    const subscription = event.data.object as Stripe.Subscription;
    const customerId =
      typeof subscription.customer === "string"
        ? subscription.customer
        : subscription.customer.id;
    const status = subscription.status === "active" ? "active" : "inactive";

    const { error } = await admin
      .from("billing_customers")
      .update({ subscription_status: status })
      .eq("external_customer_id", customerId);

    if (error) {
      console.error("[webhooks/stripe] subscription.updated update error:", error);
      return NextResponse.json({ error: "Database write failed." }, { status: 500 });
    }
  }

  // ── invoice.payment_failed ───────────────────────────────────────────────────
  // Stripe fires this when a renewal charge fails (card expired, insufficient
  // funds, etc.). We mark the subscription as "inactive" immediately so the
  // UI reflects the degraded state. Stripe will continue retrying according
  // to the Smart Retries / dunning settings on your dashboard.
  if (event.type === "invoice.payment_failed") {
    const invoice = event.data.object as Stripe.Invoice;
    const customerId =
      typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;

    if (customerId) {
      const { error } = await admin
        .from("billing_customers")
        .update({ subscription_status: "inactive" })
        .eq("external_customer_id", customerId);

      if (error) {
        console.error("[webhooks/stripe] invoice.payment_failed update error:", error);
        return NextResponse.json({ error: "Database write failed." }, { status: 500 });
      }

      console.info(
        `[webhooks/stripe] invoice.payment_failed — marked customer ${customerId} inactive. ` +
          "Stripe will retry per dunning settings."
      );
    }
  }

  return NextResponse.json({ received: true });
}
