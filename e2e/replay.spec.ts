import { expect, type Page, test } from "@playwright/test";

const slider = (page: Page) => page.getByRole("slider", { name: "Timeline" });
const second = async (page: Page) => Number(await slider(page).inputValue());

async function open(page: Page) {
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  await page.goto("/#2026-11-26");
  await expect(page.locator("[data-ready]")).toBeAttached({ timeout: 20_000 });
  return crashes;
}

for (const offline of [false, true]) {
  test(offline ? "replay works offline" : "plays from an ordinary day to the tallest columns", async ({ page }) => {
    if (offline) await page.route((url) => url.hostname !== "localhost", (r) => r.abort());
    const crashes = await open(page);
    await slider(page).fill("5");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("An ordinary Thursday");
    await expect(page.locator(".anchor", { hasText: "Line cut here" })).toHaveCSS("opacity", "0");
    await slider(page).fill("18");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("26 November: the track loses power");
    await expect(page.getByText("Line cut here")).toBeInViewport();
    await slider(page).fill("44.5");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("9:00, whole trains emptied");
    await expect(page.locator(".turnback", { hasText: "Lembah Subang" })).toContainText("2,780people");
    await expect(page.locator(".turnback", { hasText: "Lembah Subang" })).toContainText("420 still waiting");
    await expect(page.locator(".turnback", { hasText: "Subang Jaya" })).toContainText("1,848people");
    for (const text of ["Simulation, not live", "Student project, not affiliated with Rapid KL", "© OpenStreetMap"]) await expect(page.getByText(text).first()).toBeInViewport();
    expect(crashes).toEqual([]);
  });
}

test("opens at the peak without playing, but the picture keeps moving", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("9:00, whole trains emptied");
  await expect(page.locator(".turnback", { hasText: "Lembah Subang" })).toContainText("2,780people");
  await expect(page.locator(".turn-mark").first()).toContainText("Turnback");
  await page.waitForTimeout(2800); // Wait for the dive to finish
  const before = await page.locator(".map").screenshot();
  await page.waitForTimeout(400);
  expect((await page.locator(".map").screenshot()).equals(before)).toBe(false);
  expect(await second(page)).toBe(44.9);
});

test("pause, resume and jump to any chapter", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Play" }).click(); // The first press starts from the beginning
  await expect.poll(() => second(page)).toBeLessThan(5);
  await expect.poll(() => second(page)).toBeGreaterThan(0.5);
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
  const stopped = await second(page);
  await page.waitForTimeout(300);
  expect(await second(page)).toBe(stopped);

  await page.getByRole("button", { name: "Trains emptied" }).click();
  expect(await second(page)).toBe(20);
  await page.getByRole("button", { name: "Play" }).click();
  await expect.poll(() => second(page)).toBeGreaterThan(20.5);

  await slider(page).fill("71.8");
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible(); // Stops by itself at the end
  expect(await second(page)).toBe(72);
  await page.getByRole("button", { name: "Play" }).click(); // Pressing again starts over
  await expect.poll(() => second(page)).toBeLessThan(5);
});

test("nothing moves at all when less motion is requested", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await page.waitForTimeout(300);
  expect(await second(page)).toBe(44.9);
  await expect(page.locator(".turnback", { hasText: "Lembah Subang" })).toContainText("2,780people");
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
  await page.waitForTimeout(700);
  const before = await page.locator(".map").screenshot();
  await page.waitForTimeout(400);
  expect((await page.locator(".map").screenshot()).equals(before)).toBe(true);
});
