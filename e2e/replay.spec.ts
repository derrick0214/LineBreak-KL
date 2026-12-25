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
  test(offline ? "断网也能重播" : "从平常播到人柱最高", async ({ page }) => {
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

test("打开时停在高峰，不自动播放，但画面一直在动", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("9:00, whole trains emptied");
  await expect(page.locator(".turnback", { hasText: "Lembah Subang" })).toContainText("2,780people");
  await expect(page.locator(".turn-mark").first()).toContainText("Turnback");
  await page.waitForTimeout(2800); // 等俯冲完
  const before = await page.locator(".map").screenshot();
  await page.waitForTimeout(400);
  expect((await page.locator(".map").screenshot()).equals(before)).toBe(false);
  expect(await second(page)).toBe(44.9);
});

test("可以暂停、继续和跳到任何一段", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Play" }).click(); // 第一次按，从头讲起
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
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible(); // 播完自己停
  expect(await second(page)).toBe(72);
  await page.getByRole("button", { name: "Play" }).click(); // 再按就从头来
  await expect.poll(() => second(page)).toBeLessThan(5);
});

test("要求减少动画时，画面完全不动", async ({ page }) => {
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
