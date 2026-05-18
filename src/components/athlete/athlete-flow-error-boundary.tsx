"use client";

import type { ReactNode } from "react";
import { Component } from "react";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { BRAND } from "@/config/brand";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import type { Route } from "next";

type Props = {
  children: ReactNode;
  /** Shown in the fallback card for support context */
  context: "grade" | "processing" | "result";
};

type State = { error: Error | null };

export class AthleteFlowErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    console.error(`[AthleteFlowErrorBoundary:${this.props.context}]`, error, info);
  }

  private handleReset = () => {
    this.setState({ error: null });
  };

  override render() {
    if (this.state.error) {
      const back =
        this.props.context === "grade"
          ? ({ href: "/app" as Route, label: BRAND.nav.athlete.home } as const)
          : ({ href: "/app/grade" as Route, label: BRAND.nav.athlete.grade } as const);

      return (
        <>
          <AthleteHeader title="Something went wrong" back={back} />
          <main className={athleteMainStack()}>
            <Card flush>
              <div className="p-5 flex flex-col gap-3" role="alert">
                <p className="text-vanta-white font-semibold">
                  This screen hit an unexpected error.
                </p>
                <p className="text-vanta-smoke text-sm">
                  Your upload or results may still be processing. You can go back to Grade Clip,
                  or open Processing from your last rep if you still have the link.
                </p>
                <div className="flex flex-col gap-2 pt-2">
                  <Button type="button" variant="primary" fullWidth onClick={this.handleReset}>
                    Try again on this page
                  </Button>
                  <Button type="button" variant="ghost" fullWidth onClick={() => window.location.assign("/app/grade")}>
                    Go to Grade Clip
                  </Button>
                </div>
              </div>
            </Card>
          </main>
        </>
      );
    }

    return this.props.children;
  }
}
