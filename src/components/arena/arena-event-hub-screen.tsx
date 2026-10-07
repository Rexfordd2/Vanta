"use client";

import { useEffect, useState, useTransition } from "react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formControlInputClasses } from "@/components/ui/form-field";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { COPY } from "@/config/brand";
import {
  joinArenaEventAction,
  listArenaEventsAction,
  type ArenaEventListItem,
} from "@/app/app/arena-event-actions";

function statusLabel(status: ArenaEventListItem["status"]): string {
  if (status === "complete") return "Complete";
  if (status === "live" || status === "final") return "Live";
  if (status === "cancelled") return "Cancelled";
  return "Lobby";
}

export function ArenaEventHubScreen() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [events, setEvents] = useState<ArenaEventListItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    void listArenaEventsAction().then(setEvents);
  }, []);

  return (
    <>
      <AthleteHeader
        title={COPY.arena.event.title}
        back={{ href: "/app/arena" as Route, label: "Arena" }}
      />
      <main className={athleteMainStack()}>
        <header className="space-y-2">
          <h2 className="font-mono text-3xl font-bold uppercase tracking-[0.14em] text-fg">
            {COPY.arena.event.title}
          </h2>
          <p className="text-sm text-fg-muted">{COPY.arena.event.detail}</p>
          <p className="text-xs text-fg-subtle">{COPY.arena.event.noPrize}</p>
        </header>

        <Card flush>
          <div className="space-y-3 p-5">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
              Host
            </p>
            <p className="text-sm text-fg-muted">
              Rent a gym, hire a DJ, put the display on a projector. Existing Vanta accounts join.
            </p>
            <Button
              type="button"
              variant="primary"
              className="w-full"
              onClick={() => router.push("/app/arena/event/new" as Route)}
            >
              {COPY.arena.event.host}
            </Button>
          </div>
        </Card>

        <Card flush>
          <form
            className="space-y-3 p-5"
            onSubmit={(event) => {
              event.preventDefault();
              startTransition(async () => {
                setError(null);
                const joined = await joinArenaEventAction(code);
                if (!joined.ok) {
                  setError(joined.error);
                  return;
                }
                router.push(`/app/arena/event/${joined.eventId}` as Route);
              });
            }}
          >
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
              Join with code
            </p>
            <input
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              className={formControlInputClasses()}
              placeholder="ABCD2345"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
            />
            <Button type="submit" variant="secondary" className="w-full" disabled={pending || !code.trim()}>
              {pending ? "Joining…" : COPY.arena.event.join}
            </Button>
            {error ? <p className="text-sm text-signal-red">{error}</p> : null}
          </form>
        </Card>

        {events.length > 0 ? (
          <Card flush>
            <div className="space-y-3 p-5">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
                Your events
              </p>
              <ul className="space-y-2">
                {events.map((row) => (
                  <li key={row.eventId}>
                    <button
                      type="button"
                      className="w-full rounded-sm border border-edge/60 px-3 py-3 text-left hover:border-edge-strong"
                      onClick={() => router.push(`/app/arena/event/${row.eventId}` as Route)}
                    >
                      <p className="font-mono text-sm uppercase tracking-[0.1em] text-fg">{row.name}</p>
                      <p className="mt-1 text-xs text-fg-subtle">
                        {row.locationLabel} · {row.formatLabel} · {statusLabel(row.status)}
                        {row.isHost ? " · host" : ""}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </Card>
        ) : null}
      </main>
    </>
  );
}
