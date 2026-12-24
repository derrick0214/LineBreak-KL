import { expect, type Page, test } from "@playwright/test";

const slider = (page: Page) => page.getByRole("slider", { name: "时间轴" });
const second = async (page: Page) => Number(await slider(page).inputValue());

async function open(page: Page) {
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  await page.goto("/");
  await expect(page.locator("[data-ready]")).toBeAttached({ timeout: 20_000 });
  return crashes;
}

for (const offline of [false, true]) {
  test(offline ? "断网也能重播" : "从平常播到人柱最高", async ({ page }) => {
    if (offline) await page.route((url) => url.hostname !== "localhost", (r) => r.abort());
    const crashes = await open(page);
    await page.getByRole("button", { name: "暂停" }).click();
    await slider(page).fill("5");
    await expect(page.getByRole("heading")).toHaveText("平常的星期四");
    await expect(page.locator(".anchor", { hasText: "这一段断了" })).toHaveCSS("opacity", "0");
    await slider(page).fill("18");
    await expect(page.getByRole("heading")).toHaveText("11 月 26 日，轨道断电");
    await expect(page.getByText("这一段断了")).toBeInViewport();
    await slider(page).fill("44.5");
    await expect(page.getByRole("heading")).toHaveText("9:00，整车人被放下来");
    await expect(page.locator(".turnback", { hasText: "Lembah Subang" })).toContainText("2,780人");
    await expect(page.locator(".turnback", { hasText: "Lembah Subang" })).toContainText("还在等 420 人");
    await expect(page.locator(".turnback", { hasText: "Subang Jaya" })).toContainText("1,848人");
    await expect(page.getByText("模拟，不是实时人数")).toBeInViewport();
    expect(crashes).toEqual([]);
  });
}

test("可以暂停、继续和跳到任何一段", async ({ page }) => {
  await open(page);
  await expect.poll(() => second(page)).toBeGreaterThan(0.5); // 自动开始
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: "播放" })).toBeVisible();
  const stopped = await second(page);
  await page.waitForTimeout(300);
  expect(await second(page)).toBe(stopped);

  await page.getByRole("button", { name: "整车人被放下来" }).click();
  expect(await second(page)).toBe(20);
  await page.getByRole("button", { name: "播放" }).click();
  await expect.poll(() => second(page)).toBeGreaterThan(20.5);

  await slider(page).fill("71.8");
  await expect(page.getByRole("button", { name: "播放" })).toBeVisible(); // 播完自己停
  expect(await second(page)).toBe(72);
  await page.getByRole("button", { name: "播放" }).click(); // 再按就从头来
  await expect.poll(() => second(page)).toBeLessThan(5);
});

test("要求减少动画时，不自动播放，直接看人柱最高的画面", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await page.waitForTimeout(300);
  expect(await second(page)).toBe(44.9);
  await expect(page.locator(".turnback", { hasText: "Lembah Subang" })).toContainText("2,780人");
  await expect(page.getByRole("button", { name: "播放" })).toBeVisible();
});
