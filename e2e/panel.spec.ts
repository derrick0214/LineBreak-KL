import { expect, type Page, test } from "@playwright/test";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const panel = (page: Page) => page.getByRole("complementary", { name: "派车面板" });

async function openAt(page: Page, second: string) {
  await page.goto("/");
  await expect(page.locator("[data-ready]")).toBeAttached({ timeout: 20_000 });
  await page.getByRole("button", { name: "暂停" }).click();
  await page.getByRole("slider", { name: "时间轴" }).fill(second);
}

/** 画面上人柱旁边的数字 */
const waiting = async (page: Page, station: string) =>
  Number((await page.locator(".pillar-label", { hasText: station }).locator("strong").innerText()).replace(/\D/g, ""));

for (const offline of [false, true]) {
  test(`改数字，画面和方案一起变${offline ? "（断网）" : ""}`, async ({ page }) => {
    if (offline) await page.route((url) => url.hostname !== "localhost", (r) => r.abort());
    await openAt(page, "57.5");
    await expect(heading(page)).toHaveText("8:57，最多还差 4 辆");
    await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("最多还差 4 辆");
    const before = await waiting(page, "Subang Jaya");

    await panel(page).getByLabel("往市中心的人").fill("0.8");
    await expect(heading(page)).toHaveText("8:57，还差 13 至 18 辆");
    const busier = await waiting(page, "Subang Jaya");
    expect(busier).toBeGreaterThan(before);

    await panel(page).getByRole("spinbutton", { name: "现在几辆" }).fill("30");
    await expect(heading(page)).toHaveText("8:57，巴士数量够");
    expect(await waiting(page, "Subang Jaya")).toBeLessThan(busier);

    await panel(page).getByText("3 小时").click();
    await expect(heading(page)).toHaveText(/^9:25/);
    await panel(page).getByRole("button", { name: "改回原本的假设" }).click();
    await expect(panel(page).getByLabel("往市中心的人")).toHaveValue("0.5");
  });
}

test("晚到的巴士，到了才派得出去", async ({ page }) => {
  await openAt(page, "47.5"); // 8 点刚过
  const now = panel(page).getByRole("spinbutton", { name: "现在几辆" });
  await now.fill("0");
  await panel(page).getByRole("button", { name: "加一批晚到的" }).click();
  const sent = async () => {
    const cells = await panel(page).getByRole("table").first().locator("tbody td:nth-child(2)").allInnerTexts();
    return cells.reduce((n, c) => n + Number(c), 0);
  };
  expect(await sent()).toBe(0);
  await page.getByRole("slider", { name: "时间轴" }).fill("52"); // 8:27
  await expect.poll(sent).toBe(3);
});

test("假设值看得到，也写明不是量出来的", async ({ page }) => {
  await openAt(page, "60");
  for (const text of ["假设，不是量出来的", "还没查过车程，纯假设", "当天的车型不明", "少了约 8,600 趟行程"]) {
    await expect(panel(page).getByText(text)).toBeVisible();
  }
  await panel(page).getByLabel("巴士来回一趟").fill("60");
  await expect(page.getByText("巴士来回 60 分钟")).toBeVisible(); // 页脚也跟着变
});

test("面板可以收起，也可以从别的章节打开", async ({ page }) => {
  await openAt(page, "60");
  await panel(page).getByRole("button", { name: "收起" }).click();
  await expect(panel(page)).toBeHidden();
  await page.getByRole("slider", { name: "时间轴" }).fill("5");
  await page.getByRole("button", { name: "派车面板" }).click();
  await expect(panel(page)).toBeVisible();
});
