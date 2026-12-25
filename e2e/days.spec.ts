import { expect, type Page, test } from "@playwright/test";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const goTo = (page: Page, second: string) => page.getByRole("slider", { name: "时间轴" }).fill(second);

async function open(page: Page, slug: string, offline = false) {
  if (offline) await page.route((url) => url.hostname !== "localhost", (r) => r.abort());
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  await page.goto(`/#${slug}`);
  await expect(page.locator("[data-ready]")).toBeAttached({ timeout: 20_000 });
  return crashes;
}

for (const offline of [false, true]) {
  test(`12 月 8 日：公告互相矛盾时，两份都看得到${offline ? "（断网）" : ""}`, async ({ page }) => {
    const crashes = await open(page, "2026-12-08", offline);
    const board = page.getByRole("complementary", { name: "公告" });
    await goTo(page, "26");
    await expect(heading(page)).toHaveText("10:20，列车在两端掉头");
    await expect(board.getByText("发布时间是估计")).toBeVisible();

    for (const [second, other] of [["29", "10:20"], ["36", "12:34"], ["39", "12:34"]] as const) {
      await goTo(page, second);
      await expect(heading(page)).toHaveText(/官方说法互相矛盾$/);
      const claims = board.getByRole("alert");
      await expect(claims).toContainText("已经恢复11:06");
      await expect(claims).toContainText(`还在两端掉头${other}`);
      await expect(claims).toContainText("我们不知道哪一份对");
      await expect(page.locator(".break-label")).toContainText("断了，还是通了？");
    }
    await goTo(page, "42");
    await expect(heading(page)).toHaveText("14:12，恢复");
    await expect(board.getByRole("alert")).toHaveCount(0);

    // 派车时要说清楚这是假设
    await goTo(page, "60");
    await expect(page.locator(".break-label")).toContainText("假设这一段一直断着");
    await expect(page.getByRole("complementary", { name: "派车面板" })).toContainText("如果那是真的，就不用派这些车");
    expect(crashes).toEqual([]);
  });
}

test("5 月 12 日：巴士数量找不到，就说不知道", async ({ page }) => {
  const crashes = await open(page, "2026-05-12");
  await goTo(page, "44.5");
  await expect(heading(page)).toHaveText("19:34，整车人被放下来");
  await expect(page.getByText("灰线是 Shah Alam 线，这一天没有资料")).toBeVisible();
  await goTo(page, "60");
  await expect(page.getByText("当天有没有巴士，公告里找不到")).toBeVisible();
  await expect(page.getByText("当天有几辆：不知道")).toBeVisible();
  expect(crashes).toEqual([]);
});

test("5 月 28 日：分叉的断口、转线和假期提醒", async ({ page }) => {
  const crashes = await open(page, "2026-05-28");
  await goTo(page, "44.5");
  for (const [name, people] of [["Pudu", "2,681"], ["Pandan Jaya", "2,014"], ["Cheras", "1,622"]] as const) {
    await expect(page.locator(".turnback", { hasText: name })).toContainText(people);
  }
  await goTo(page, "52");
  await expect(heading(page)).toHaveText("有路可转，和没路可转");
  await expect(page.locator("header")).toContainText("少了 26%，没路可转的少了 55%");
  await expect(page.locator("header")).toContainText("前一天是假期");
  expect(crashes).toEqual([]);
});

test("正在播放时换一场，也会停在那一场的高峰", async ({ page }) => {
  await open(page, "2026-05-28");
  await page.getByRole("button", { name: "播放" }).click();
  await page.getByRole("navigation").getByRole("button", { name: "5 月 12 日" }).click();
  await expect(heading(page)).toHaveText("19:34，整车人被放下来");
  await expect(page.getByRole("button", { name: "播放" })).toBeVisible();
});

test("换一场就停在那一场的高峰，改过的数字还在", async ({ page }) => {
  await open(page, "2026-12-08");
  await goTo(page, "60");
  const count = page.getByRole("spinbutton", { name: "现在几辆" });
  await count.fill("36");
  await page.getByRole("navigation", { name: "选哪一场断线" }).getByRole("button", { name: "11 月 26 日" }).click();
  await expect(heading(page)).toHaveText("9:00，整车人被放下来");
  expect(page.url()).toContain("#2026-11-26");
  await page.getByRole("navigation").getByRole("button", { name: "12 月 8 日" }).click();
  await expect(heading(page)).toHaveText(/^13:20，还有 [\d,]+ 人在等$/);
  await goTo(page, "60");
  await expect(count).toHaveValue("36");
});
