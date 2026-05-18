import { expect, test } from "@playwright/test";

test.describe("@launch-critical demo upload path", () => {
  test("mp4 upload reaches graded rep result screen", async ({ page }) => {
    await page.goto("/app/grade");

    await page.getByLabel("Choose a video file to upload").setInputFiles({
      name: "smoke.mp4",
      mimeType: "video/mp4",
      buffer: Buffer.from("fake-mp4-placeholder"),
    });

    await expect(page).toHaveURL(/\/app\/processing\/rep-/, { timeout: 30_000 });
    await expect(page).toHaveURL(/\/app\/result\/rep-/, { timeout: 30_000 });

    await expect(page.getByRole("heading", { name: "Rep Result", exact: true })).toBeVisible();
    await expect(page.locator("main").getByText("Confidence score", { exact: false })).toBeVisible();
  });

  test("non-video file surfaces validation banner", async ({ page }) => {
    await page.goto("/app/grade");

    await page.getByLabel("Choose a video file to upload").setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("x"),
    });

    await expect(page.getByRole("alert").filter({ hasText: /MP4, MOV/ })).toContainText(
      "MP4, MOV, or WebM",
      {
        timeout: 10_000,
      }
    );
  });
});
