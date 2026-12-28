import { expect, type Page, test } from "@playwright/test";
import { holdAt } from "./helpers";

const demo = (page: Page) => page.getByRole("dialog", { name: "Demo video" });
const state = (page: Page) => demo(page).locator("video").evaluate((v: HTMLVideoElement) => ({
  time: v.currentTime, length: v.duration, paused: v.paused, failed: v.error !== null,
  showing: [...v.textTracks].filter((t) => t.mode === "showing").map((t) => t.language),
  cues: [...v.textTracks].find((t) => t.mode === "showing")?.cues?.length,
}));

test("Watch demo plays the video and shows subtitles in three languages", async ({ page }) => {
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  await page.goto("/#2026-12-08");
  await page.waitForSelector("[data-arrived]");
  await page.getByRole("button", { name: "Watch demo" }).click();
  await expect.poll(async () => (await state(page)).time).toBeGreaterThan(0.3);
  expect((await state(page)).length).toBeCloseTo(217.5, 0);
  expect((await state(page)).showing).toEqual(["en"]);
  expect(await demo(page).locator("video").evaluate((v: HTMLVideoElement) => v.currentSrc)).toContain("demo-sharp.mp4");

  for (const [name, code] of [["\u4e2d\u6587", "zh"], ["Bahasa Melayu", "ms"], ["English", "en"]] as const) {
    await demo(page).getByRole("button", { name }).click();
    const { showing, cues } = await state(page);
    expect(showing).toEqual([code]);
    expect(cues).toBe(67);
  }
  await demo(page).getByRole("button", { name: "No subtitles" }).click();
  expect((await state(page)).showing).toEqual([]);
  await expect(demo(page)).toContainText("The voice is AI-generated");
  await demo(page).getByRole("button", { name: "Close" }).click();
  await expect(demo(page)).toHaveCount(0);
  expect(crashes).toEqual([]);
});

test("the replay behind the video stands still, and keys only reach the video", async ({ page }) => {
  await page.goto("/#2026-11-26");
  await page.waitForSelector("[data-arrived]");
  await holdAt(page, "20");
  await page.getByRole("button", { name: "Play" }).click();
  await page.getByRole("button", { name: "Watch demo" }).click();
  await expect.poll(async () => (await state(page)).time).toBeGreaterThan(0.2);
  const second = () => page.locator(".timeline input").inputValue();
  const before = await second();
  await demo(page).locator("video").focus();
  await page.keyboard.press("Space");
  await expect.poll(async () => (await state(page)).paused).toBe(true);
  await page.waitForTimeout(500);
  expect(await second()).toBe(before);
  await page.keyboard.press("Escape");
  await expect(demo(page)).toHaveCount(0);
});

for (const [width, height] of [[1920, 1080], [1280, 720], [390, 780]] as const) {
  test(`the video window fits: ${width}\u00d7${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/#pick");
    await page.waitForSelector("[data-arrived]");
    await page.getByRole("button", { name: "Watch demo" }).click();
    const box = (await demo(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
    // The picture is as large as the window allows, or its details blur
    const picture = (await demo(page).locator("video").boundingBox())!;
    expect(picture.width).toBeGreaterThan(Math.min(width, ((height - 60) * 16) / 9) - 2);
    const close = (await demo(page).getByRole("button", { name: "Close" }).boundingBox())!;
    expect(close.y + close.height).toBeLessThanOrEqual(height);
    expect(picture.y + picture.height).toBeLessThanOrEqual(close.y + 1);
  });
}

test("on a phone, long subtitles get the whole width instead of being cut off", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto("/#pick");
  await page.waitForSelector("[data-arrived]");
  await page.getByRole("button", { name: "Watch demo" }).click();
  await expect.poll(async () => (await state(page)).cues).toBe(67);
  const narrow = await demo(page).locator("video").evaluate((v: HTMLVideoElement) =>
    [...(v.textTracks[0]!.cues as unknown as VTTCue[])].filter((c) => c.size < 100).map((c) => c.text.length / c.size));
  expect(narrow.length).toBeGreaterThan(0);
  expect(Math.max(...narrow)).toBeLessThanOrEqual(0.8);
});
