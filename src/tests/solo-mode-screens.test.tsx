// @vitest-environment jsdom
/**
 * Solo mode screens: setup in 3 taps, the Today doors, and results that never
 * tell a solo athlete to wait for a coach.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useParams: () => ({}) }));

import { SoloSetupScreen } from "@/components/solo/solo-setup-screen";
import { SoloTodayHero, TrainOnMyOwnCard, soloDoors } from "@/components/solo/solo-today-hero";
import { RepConfidenceCallouts, SOLO_PROVISIONAL_TITLE } from "@/components/athlete/result-screen";
import { loadSoloProfile, saveSoloProfile } from "@/lib/solo/profile";

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("Solo setup", () => {
  it("takes 3 taps, saves the choices in this browser and opens a first session for the sport", () => {
    render(<SoloSetupScreen access={{ movementLab: true, arcade: true }} now={() => new Date("2026-12-30T00:00:00Z")} />);
    fireEvent.click(screen.getByRole("button", { name: "Basketball" }));
    fireEvent.click(screen.getByRole("button", { name: /Compete/ }));
    fireEvent.click(screen.getByRole("button", { name: /Hype/ }));
    expect(screen.getByTestId("solo-setup")).toHaveAttribute("data-step", "first");
    expect(loadSoloProfile()).toMatchObject({ sport: "Basketball", goal: "compete", music: "hype" });
    expect(screen.getByTestId("solo-first-go")).toHaveAttribute(
      "href",
      "/app/grade/movement-lab?sport=Basketball&idea=vertical-hop"
    );
    expect(screen.getByTestId("solo-first-music")).toHaveAttribute("href", "/app/metronome");
  });

  it("offers every requested sport", () => {
    render(<SoloSetupScreen access={{ movementLab: false, arcade: false }} />);
    for (const s of ["Football", "Basketball", "Volleyball", "Baseball", "Softball", "Track", "Soccer"]) {
      expect(screen.getByRole("button", { name: s })).toBeInTheDocument();
    }
  });

  it("falls back to upload, with no music door, when Movement Lab and game mode are off", () => {
    render(<SoloSetupScreen access={{ movementLab: false, arcade: false }} />);
    fireEvent.click(screen.getByRole("button", { name: "Soccer" }));
    fireEvent.click(screen.getAllByRole("button")[0]);
    fireEvent.click(screen.getAllByRole("button")[0]);
    expect(screen.getByTestId("solo-first-go")).toHaveAttribute("href", "/app/grade");
    expect(screen.queryByTestId("solo-first-music")).not.toBeInTheDocument();
  });
});

describe("Solo Today", () => {
  it("shows only the doors that are switched on, with upload always last", () => {
    expect(soloDoors({ movementLab: false, arcade: false }, null).map((d) => d.id)).toEqual(["upload"]);
    expect(soloDoors({ movementLab: true, arcade: true }, null).map((d) => d.id)).toEqual(["grade", "music", "play", "upload"]);
  });

  it("asks to set up when nothing is saved, and shows the sport once it is", async () => {
    const { unmount } = render(<SoloTodayHero access={{ movementLab: true, arcade: false }} />);
    expect(await screen.findByTestId("solo-today-setup")).toHaveAttribute("href", "/app/start");
    unmount();
    saveSoloProfile({ sport: "Track", goal: "get-better", music: "none" }, new Date());
    render(<SoloTodayHero access={{ movementLab: true, arcade: false }} />);
    expect(await screen.findByTestId("solo-today-profile")).toHaveTextContent("Training for Track");
    expect(screen.queryByTestId("solo-today-setup")).not.toBeInTheDocument();
    expect(screen.getByTestId("solo-door-grade")).toHaveAttribute("href", "/app/grade/movement-lab?sport=Track");
  });
});

describe("Train on my own, for athletes on a team", () => {
  it("offers the 3-tap setup and the solo doors", async () => {
    render(<TrainOnMyOwnCard access={{ movementLab: true, arcade: true }} />);
    expect(screen.getByRole("heading", { name: "Train on my own" })).toBeInTheDocument();
    expect(await screen.findByTestId("train-on-my-own-setup")).toHaveAttribute("href", "/app/start");
    expect(screen.getByTestId("train-door-grade")).toHaveAttribute("href", "/app/grade/movement-lab");
    expect(screen.getByTestId("train-door-music")).toHaveAttribute("href", "/app/metronome");
    expect(screen.getByTestId("train-door-upload")).toHaveAttribute("href", "/app/grade");
  });

  it("shows the saved sport and opens its drills once set up", async () => {
    saveSoloProfile({ sport: "Basketball", goal: "get-better", music: "none" }, new Date());
    render(<TrainOnMyOwnCard access={{ movementLab: true, arcade: false }} />);
    expect(await screen.findByTestId("train-on-my-own-profile")).toHaveTextContent("Training for Basketball");
    expect(screen.queryByTestId("train-on-my-own-setup")).not.toBeInTheDocument();
    expect(screen.getByTestId("train-door-grade")).toHaveAttribute("href", "/app/grade/movement-lab?sport=Basketball");
  });
});

describe("Results for a solo athlete", () => {
  const review = {
    confidenceKnown: true,
    requiresReview: true,
    publishedToAthlete: false,
    confidenceLevel: "low",
    confidenceReasons: [],
  } as never;

  it("calls a review rep a provisional grade instead of waiting on a coach", () => {
    render(<RepConfidenceCallouts data={review} solo />);
    expect(screen.getByText(SOLO_PROVISIONAL_TITLE)).toBeInTheDocument();
    expect(screen.queryByText(/coach/i)).not.toBeInTheDocument();
  });

  it("keeps the coach review copy for athletes on a team", () => {
    render(<RepConfidenceCallouts data={review} />);
    expect(screen.getByText("Coach review required")).toBeInTheDocument();
  });
});
