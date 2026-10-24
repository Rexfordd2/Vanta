"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

type ShareState =
  | { tone: "idle" }
  | { tone: "pending" }
  | { tone: "linked" }
  | { tone: "refused"; message: string };

export function HouzeShareCard() {
  const [code, setCode] = useState("");
  const [consent, setConsent] = useState(false);
  const [state, setState] = useState<ShareState>({ tone: "idle" });

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!consent) {
      setState({ tone: "refused", message: "Confirm sharing before connecting." });
      return;
    }
    setState({ tone: "pending" });
    const { data } = await getSupabaseBrowserClient().auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      setState({ tone: "refused", message: "Sign in again before sharing." });
      return;
    }
    try {
      const response = await fetch("/api/integrations/athlete-houze/connect", {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ connectCode: code, athleteConsent: true }),
      });
      const body = (await response.json()) as {
        success?: boolean;
        data?: { linked?: boolean };
        error?: { message?: string };
      };
      if (response.ok && body.success === true && body.data?.linked === true) {
        setState({ tone: "linked" });
        return;
      }
      setState({
        tone: "refused",
        message:
          body.error?.message ??
          "Athlete Houze did not accept this code. Sharing is not connected.",
      });
    } catch {
      setState({
        tone: "refused",
        message: "The share could not be completed. Your Vanta history stays here.",
      });
    }
  }

  return (
    <Card className="p-4">
      <form onSubmit={submit} className="flex flex-col gap-3">
        <h2 className="label">Athlete Houze</h2>
        <p className="text-sm text-vanta-ash">
          Paste a one-time code from Athlete Houze to share movement assessments
          with that athlete. Upload success is not an assessment score, and this
          page does not say connected until Houze accepts the code and Vanta stores it.
        </p>
        <label className="text-sm" htmlFor="houze-code">
          Pairing code
          <input
            id="houze-code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            className="mt-1 w-full rounded-sm border border-edge bg-transparent px-3 py-2 text-sm"
            autoComplete="off"
            required
          />
        </label>
        <label className="text-sm flex gap-2 items-start">
          <input
            type="checkbox"
            checked={consent}
            onChange={(event) => setConsent(event.target.checked)}
          />
          I agree to share my Vanta assessment results with the Athlete Houze athlete who created this code.
        </label>
        <Button type="submit" disabled={!consent || state.tone === "pending"}>
          {state.tone === "pending" ? "Sharing..." : "Share with Athlete Houze"}
        </Button>
        {state.tone === "linked" ? (
          <p role="status" className="text-sm">
            Connected. New consented assessments can be delivered to that athlete.
          </p>
        ) : null}
        {state.tone === "refused" ? (
          <p role="alert" className="text-sm">
            {state.message}
          </p>
        ) : null}
      </form>
    </Card>
  );
}
