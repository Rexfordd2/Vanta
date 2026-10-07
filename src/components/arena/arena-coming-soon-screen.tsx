import type { Route } from "next";
import Link from "next/link";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import { linkButtonClasses } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { COPY } from "@/config/brand";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";

export function ArenaComingSoonScreen({
  title,
  detail,
  body,
}: {
  title: string;
  detail: string;
  body: string;
}) {
  return (
    <>
      <AthleteHeader
        title={title}
        back={{ href: "/app/arena" as Route, label: "Arena" }}
      />
      <main className={athleteMainStack()}>
        <Card flush>
          <div className="space-y-4 p-5 sm:p-6">
            <Badge variant="pending">Coming next</Badge>
            <h1 className="font-mono text-2xl font-bold uppercase tracking-[0.12em] text-fg">
              {title}
            </h1>
            <p className="text-sm text-fg-muted">{detail}</p>
            <p className="text-sm leading-relaxed text-fg-subtle">{body}</p>
            <Link
              href={"/app/arena/play" as Route}
              className={linkButtonClasses({ variant: "primary", fullWidth: true })}
            >
              {COPY.arena.playCta}
            </Link>
          </div>
        </Card>
      </main>
    </>
  );
}
