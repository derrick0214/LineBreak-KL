import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { expect, type Page, test } from "@playwright/test";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });

/** 从头走一遍，确认每一段的字，也没有坏掉 */
async function walk(page: Page) {
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  await expect(page.locator(".talk[data-ready]")).toBeAttached({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "播放" })).toBeVisible(); // 等讲的人按才开始
  const steps = [
    ["17", "11 月 26 日，轨道断电", "列车过不去"],
    ["39.9", "9:00，整车人被放下来", "36%"],
    ["48", "说一句话，AI 填表，人来确认", ""],
    ["55", "派去哪里，还差几辆", "4 至 10 辆"],
    ["67", "12 月 8 日，公告里只有 6 辆", "5,338"],
    ["72", "最忙时需要 22 至 52 辆", "52 辆"],
    ["85", "少了约 8,600 趟行程", "真实的闸机资料"],
  ] as const;
  for (const [second, title, body] of steps) {
    await page.getByRole("slider", { name: "时间轴" }).fill(second);
    await expect(heading(page)).toHaveText(title);
    await expect(page.locator(".story")).toContainText(body);
  }
  await expect(page.locator(".fine")).not.toContainText("模拟"); // 最后一页是真实资料
  expect(crashes).toEqual([]);
}

test("90 秒故事，断网也能讲", async ({ page }) => {
  await page.route((url) => url.hostname !== "localhost", (r) => r.abort());
  await page.goto("/#talk");
  await walk(page);
});

test("空白键开始和暂停，左右键跳一段，Esc 离开", async ({ page }) => {
  await page.goto("/#talk");
  await expect(page.locator(".talk[data-ready]")).toBeAttached({ timeout: 20_000 });
  await page.keyboard.press("ArrowRight");
  await expect(heading(page)).toHaveText("11 月 26 日，轨道断电");
  const second = async () => Number(await page.getByRole("slider", { name: "时间轴" }).inputValue());
  await page.keyboard.press("Space");
  await expect.poll(second).toBeGreaterThan(10.5);
  await page.keyboard.press("Space");
  const stopped = await second();
  await page.waitForTimeout(300);
  expect(await second()).toBe(stopped);
  await page.keyboard.press("Escape");
  await expect(heading(page)).toHaveText("9:00，整车人被放下来");
  expect(page.url()).toContain("#2026-11-26");
});

const file = "offline/KL断线.html";
test("离线文件双击就能开，完全不用网络", async ({ browser }) => {
  test.skip(!existsSync(file), "还没做离线版：npm run offline");
  const context = await browser.newContext({ offline: true });
  const page = await context.newPage();
  const asked: string[] = [];
  page.on("request", (r) => /^https?:/.test(r.url()) && asked.push(r.url()));
  await page.goto(`${pathToFileURL(file).href}#talk`);
  await walk(page);
  await expect.poll(() => page.locator(".map").getAttribute("data-settled")).toBe("true"); // 街道也画好了
  expect(asked).toEqual([]);
  await context.close();
});
