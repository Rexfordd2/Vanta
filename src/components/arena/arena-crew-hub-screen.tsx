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
  createArenaCrewAction,
  getMyArenaCrewAction,
  joinArenaCrewAction,
  type ArenaCrewListItem,
} from "@/app/app/arena-crew-actions";
import { persistArenaCrewCode } from "@/lib/arena/crew-client";
import { ARENA_CREW_MAX_MEMBERS } from "@/lib/arena/crew-ui";

export function ArenaCrewHubScreen() {
  const router = useRouter();
  const [crew, setCrew] = useState<ArenaCrewListItem | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    void getMyArenaCrewAction().then((loaded) => {
      if (loaded.ok) setCrew(loaded.crew);
    });
  }, []);

  return (
    <>
      <AthleteHeader title={COPY.arena.crew.title} back={{ href: "/app/arena" as Route, label: "Arena" }} />
      <main className={athleteMainStack()}>
        <header className="space-y-2">
          <h1 className="font-mono text-3xl font-bold uppercase tracking-[0.14em] text-fg">
            {COPY.arena.crew.title}
          </h1>
          <p className="text-sm text-fg-muted">{COPY.arena.crew.detail}</p>
          <p className="text-xs text-fg-subtle">
            Max {ARENA_CREW_MAX_MEMBERS}. {COPY.arena.crew.compete}
          </p>
        </header>

        {crew ? (
          <Card flush>
            <div className="space-y-3 p-5">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
                Your crew
              </p>
              <button
                type="button"
                className="w-full rounded-sm border border-edge/60 px-3 py-3 text-left hover:border-edge-strong"
                onClick={() => router.push(`/app/arena/crew/${crew.crewId}` as Route)}
              >
                <p className="font-mono text-sm uppercase tracking-[0.1em] text-fg">{crew.name}</p>
                <p className="mt-1 text-xs text-fg-subtle">
                  Active{crew.isCaptain ? " · captain" : ""}
                </p>
              </button>
            </div>
          </Card>
        ) : (
          <Card flush>
            <div className="space-y-3 p-5">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
                Create crew
              </p>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                className={formControlInputClasses()}
                placeholder="Crew name"
                maxLength={40}
              />
              <Button
                type="button"
                variant="primary"
                className="w-full"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    setError(null);
                    const created = await createArenaCrewAction({ name });
                    if (!created.ok) {
                      setError(created.error);
                      return;
                    }
                    persistArenaCrewCode(created.crewId, created.issued);
                    router.push(`/app/arena/crew/${created.crewId}` as Route);
                  })
                }
              >
                {pending ? "Creating…" : "Create crew"}
              </Button>
            </div>
          </Card>
        )}

        {!crew ? (
          <Card flush>
            <form
              className="space-y-3 p-5"
              onSubmit={(event) => {
                event.preventDefault();
                startTransition(async () => {
                  setError(null);
                  const joined = await joinArenaCrewAction(code);
                  if (!joined.ok) {
                    setError(joined.error);
                    return;
                  }
                  router.push(`/app/arena/crew/${joined.crewId}` as Route);
                });
              }}
            >
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">
                Join with invite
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
                {pending ? "Joining…" : "Join crew"}
              </Button>
            </form>
          </Card>
        ) : null}
        {error ? <p className="text-sm text-signal-red">{error}</p> : null}
      </main>
    </>
  );
}
