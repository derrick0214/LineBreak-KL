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
    await slider(page).fill("5");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("平常的星期四");
    await expect(page.locator(".anchor", { hasText: "这一段断了" })).toHaveCSS("opacity", "0");
    await slider(page).fill("18");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("11 月 26 日，轨道断电");
    await expect(page.getByText("这一段断了")).toBeInViewport();
    await slider(page).fill("44.5");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("9:00，整车人被放下来");
    await expect(page.locator(".turnback", { hasText: "Lembah Subang" })).toContainText("2,780人");
    await expect(page.locator(".turnback", { hasText: "Lembah Subang" })).toContainText("还在等 420 人");
    await expect(page.locator(".turnback", { hasText: "Subang Jaya" })).toContainText("1,848人");
    for (const text of ["模拟，不是实时", "学生项目，跟 Rapid KL 没有关系", "© OpenStreetMap"]) await expect(page.getByText(text).first()).toBeInViewport();
    expect(crashes).toEqual([]);
  });
}

test("打开时停在高峰，不自动播放，但画面一直在动", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("9:00，整车人被放下来");
  await expect(page.locator(".turnback", { hasText: "Lembah Subang" })).toContainText("2,780人");
  await expect(page.locator(".turn-mark").first()).toContainText("列车折返");
  await page.waitForTimeout(2800); // 等俯冲完
  const before = await page.locator(".map").screenshot();
  await page.waitForTimeout(400);
  expect((await page.locator(".map").screenshot()).equals(before)).toBe(false);
  expect(await second(page)).toBe(44.9);
});

test("可以暂停、继续和跳到任何一段", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "播放" }).click(); // 第一次按，从头讲起
  await expect.poll(() => second(page)).toBeLessThan(5);
  await expect.poll(() => second(page)).toBeGreaterThan(0.5);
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

test("要求减少动画时，画面完全不动", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await page.waitForTimeout(300);
  expect(await second(page)).toBe(44.9);
  await expect(page.locator(".turnback", { hasText: "Lembah Subang" })).toContainText("2,780人");
  await expect(page.getByRole("button", { name: "播放" })).toBeVisible();
  await page.waitForTimeout(700);
  const before = await page.locator(".map").screenshot();
  await page.waitForTimeout(400);
  expect((await page.locator(".map").screenshot()).equals(before)).toBe(true);
});
