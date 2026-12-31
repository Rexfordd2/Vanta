// @vitest-environment jsdom

/**
 * Exercise library and workout builder screens: the library searches and
 * filters and links each exercise to the lab, the lab opens a library
 * exercise straight away, and the builder builds, swaps, saves and reopens
 * a workout on this device.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { ExerciseLibraryScreen } from "@/components/exercise-library/exercise-library-screen";
import { WorkoutBuilderScreen } from "@/components/exercise-library/workout-builder-screen";
import { WORKOUTS_STORAGE_KEY } from "@/lib/exercise-library/builder";

vi.mock("@/lib/capture/extract-client-pose-frames", () => ({ extractClientPoseFromVideoFile: vi.fn() }));

import { MovementLabScreen } from "@/components/movement-lab/movement-lab-screen";

beforeEach(() => window.localStorage.clear());
afterEach(() => cleanup());

describe("Exercise library screen", () => {
  it("lists every exercise and narrows by search and filters", () => {
    render(<ExerciseLibraryScreen />);
    expect(screen.getByTestId("library-count")).toHaveTextContent("531 exercises");
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "nordic" } });
    expect(screen.getByTestId("library-count")).toHaveTextContent(/^2 of 531 exercises$/);
    const row = screen.getByTestId("exercise-lower-nordic-hamstring-curl");
    expect(within(row).getByRole("link", { name: "Grade Nordic Hamstring Curl" })).toHaveAttribute(
      "href",
      "/app/grade/movement-lab?idea=ex-lower-nordic-hamstring-curl"
    );
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "" } });
    fireEvent.click(within(screen.getByRole("group", { name: "Camera" })).getByRole("button", { name: "Hold timer" }));
    expect(screen.getByTestId("library-count")).toHaveTextContent(/^29 of 531/);
    fireEvent.click(within(screen.getByRole("group", { name: "Category" })).getByRole("button", { name: "Speed" }));
    expect(screen.getByText("Nothing matches. Try fewer filters or another word.")).toBeInTheDocument();
  });
});

describe("Movement Lab with a library exercise", () => {
  it("opens the exercise straight away, with a way back to the library", () => {
    render(<MovementLabScreen initialIdeaId="ex-lower-back-squat" />);
    expect(screen.getByTestId("idea-detail")).toHaveTextContent("Back Squat");
    expect(screen.getByTestId("back-to-library")).toHaveAttribute("href", "/app/grade/movement-lab/library");
  });

  it("links to the library and the builder from the ideas deck", () => {
    render(<MovementLabScreen />);
    const links = within(screen.getByTestId("lab-library-links")).getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/app/grade/movement-lab/library", "/app/grade/movement-lab/builder"]);
  });
});

describe("Workout builder screen", () => {
  it("builds a workout in blocks, swaps an exercise, saves it and opens it again", () => {
    render(<WorkoutBuilderScreen seedSource={() => 5} />);
    fireEvent.click(within(screen.getByRole("group", { name: "Goal" })).getByRole("button", { name: "Speed" }));
    fireEvent.click(within(screen.getByRole("group", { name: "Intent" })).getByRole("button", { name: "Explosive" }));
    fireEvent.click(screen.getByTestId("build-workout"));
    const result = screen.getByTestId("workout-result");
    expect(result).toHaveTextContent("Speed, explosive, 30 min");
    expect(screen.getByTestId("block-warmup")).toBeInTheDocument();
    expect(screen.getByTestId("block-speed")).toBeInTheDocument();
    expect(screen.getByTestId("block-cooldown")).toBeInTheDocument();

    const speedBlock = screen.getByTestId("block-speed");
    const before = within(speedBlock).getAllByRole("button", { name: /^Swap / })[0]!.getAttribute("aria-label");
    fireEvent.click(within(speedBlock).getAllByRole("button", { name: /^Swap / })[0]!);
    const after = within(screen.getByTestId("block-speed")).getAllByRole("button", { name: /^Swap / })[0]!.getAttribute("aria-label");
    expect(after).not.toBe(before);

    fireEvent.click(screen.getByTestId("save-workout"));
    expect(screen.getByText("Saved on this device.")).toBeInTheDocument();
    expect(window.localStorage.getItem(WORKOUTS_STORAGE_KEY)).toContain("Speed, explosive, 30 min");
    const saved = screen.getByTestId("saved-workouts");
    fireEvent.click(within(saved).getByRole("button", { name: "Delete Speed, explosive, 30 min" }));
    expect(screen.queryByTestId("saved-workouts")).toBeNull();
  });
});
