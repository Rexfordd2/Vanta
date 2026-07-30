import { redirect } from "next/navigation";
import type { Route } from "next";
import { FLAGS } from "@/config/feature-flags";

export const metadata = { title: "Vanta Trials" };

export default function AthleteTrialsPage() {
  if (!FLAGS.gameMode) {
    redirect("/app");
  }
  redirect("/app/game-modes/just-lift" as Route);
}
