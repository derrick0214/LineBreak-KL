import { expect, type Page, test } from "@playwright/test";

const panel = (page: Page) => page.getByRole("complementary", { name: "派车面板" });
const form = (page: Page) => page.getByRole("form", { name: "核对" });

/** 假的 AI，测试不花钱 */
async function fakeAi(page: Page, reading: unknown, examined = false) {
  const asked: unknown[] = [];
  await page.route("**/api/ai", (r) => r.fulfill({ json: { speech: { ready: reading !== null, examined }, notice: { ready: reading !== null, examined } } }));
  await page.route("**/api/read", async (r) => {
    asked.push(r.request().postDataJSON());
    await r.fulfill({ json: { reading } });
  });
  return asked;
}

async function open(page: Page, hash: string) {
  await page.goto(`/#${hash}`);
  await expect(page.locator("[data-ready]")).toBeAttached({ timeout: 20_000 });
}

test("一句话填表：确认前面板不变，确认后才重算", async ({ page }) => {
  const said = "现在只剩 12 辆，3 辆 20 分钟后才到，来回大概 50 分钟";
  const asked = await fakeAi(page, {
    now: 9, now_quote: "只剩 12 辆", arriving: [{ buses: 3, in_min: 20, quote: "3 辆 20 分钟后才到" }],
    duration_min: null, duration_quote: null, round_trip_min: 50, round_trip_quote: "来回要 50 分钟", unsure: "没说几时修好",
  });
  await open(page, "pick/KJ14-KJ15");
  const now = panel(page).getByRole("spinbutton", { name: "现在几辆" });
  await panel(page).getByRole("button", { name: "用一句话填" }).click();
  await expect(panel(page).getByText("AI 还没通过盲测")).toBeVisible();
  await panel(page).getByLabel("调度员说了什么").fill(said);
  await panel(page).getByRole("button", { name: "让 AI 填表" }).click();

  await expect(form(page).getByLabel("现在几辆")).toHaveValue("9");
  await expect(form(page).getByText("“只剩 12 辆”")).toBeVisible();
  await expect(form(page).getByText("原话里找不到“来回要 50 分钟”")).toBeVisible(); // 引错了要警告
  await expect(form(page).getByText("AI 拿不准：没说几时修好")).toBeVisible();
  await expect(form(page).getByLabel("还要修多久")).toHaveValue(""); // 不知道就空着，不是 0
  await expect(now).toHaveValue("11"); // 还没确认，还是示范的数字

  await form(page).getByLabel("现在几辆").fill("8"); // 人改掉
  await form(page).getByRole("button", { name: "确认，放进面板" }).click();
  await expect(now).toHaveValue("8");
  await expect(panel(page).getByRole("spinbutton", { name: "晚到第 1 批几辆" })).toHaveValue("3");
  await panel(page).getByRole("tab", { name: "假设与真实数据" }).click();
  await expect(panel(page).getByLabel("巴士来回一趟")).toHaveValue("50");
  expect(asked).toEqual([{ kind: "speech", text: said }]);
});

test("没有 AI 时，同一张表自己填", async ({ page }) => {
  await page.route("**/api/**", (r) => r.abort());
  await open(page, "pick/KJ14-KJ15");
  await panel(page).getByRole("button", { name: "用一句话填" }).click();
  await expect(panel(page).getByText("现在没有 AI，自己填也一样能算")).toBeVisible();
  await expect(panel(page).getByRole("button", { name: "让 AI 填表" })).toHaveCount(0);
  await panel(page).getByRole("button", { name: "自己填表" }).click();
  await form(page).getByLabel("现在几辆").fill("12");
  await form(page).getByRole("button", { name: "加一批晚到的" }).click();
  await expect(form(page).getByRole("button", { name: "确认，放进面板" })).toBeDisabled(); // 不知道几时到，不能算
  await form(page).getByLabel("晚到第 1 批几辆").fill("4");
  await form(page).getByLabel("晚到第 1 批几分钟后到").fill("30");
  await form(page).getByRole("button", { name: "确认，放进面板" }).click();
  await expect(panel(page).getByText("手上有 16 辆")).toBeVisible();
});

test("贴公告：核对两个折返站，确认后点断一整段", async ({ page }) => {
  const notice = "Tren dari Gombak akan berpatah balik di Stesen Lembah Subang.";
  await fakeAi(page, {
    status: "split", status_quote: "berpatah balik", from_gombak: "Lembah Subang", from_gombak_quote: "di Stesen Lembah Subang",
    from_putra: null, from_putra_quote: null, bus: null, bus_quote: null, unsure: null,
  });
  await open(page, "pick");
  await page.getByLabel("或者贴上官方公告").fill(notice);
  await page.getByRole("button", { name: "让 AI 填表" }).click();
  const yes = form(page).getByRole("button", { name: "确认，点断这一段" });
  await expect(form(page).getByLabel("Gombak 来的列车折返")).toHaveValue("Lembah Subang");
  await expect(yes).toBeDisabled(); // 另一边没写，不猜
  await form(page).getByLabel("Putra Heights 来的折返").selectOption("Subang Jaya");
  await yes.click();
  await expect(page.locator("header")).toContainText("Lembah Subang 至 Subang Jaya断了");
  expect(page.url()).toContain("#pick/KJ25-KJ28");
});

test("公告说只是慢，就没有断口可以点", async ({ page }) => {
  await fakeAi(page, {
    status: "slow", status_quote: "manual", from_gombak: null, from_gombak_quote: null, from_putra: null, from_putra_quote: null, bus: null, bus_quote: null, unsure: null,
  });
  await open(page, "pick");
  await page.getByLabel("或者贴上官方公告").fill("Tren dipandu secara manual");
  await page.getByRole("button", { name: "让 AI 填表" }).click();
  await expect(form(page).getByText("不用派接驳巴士")).toBeVisible();
  await expect(form(page).getByRole("button", { name: "确认，点断这一段" })).toBeDisabled();
});

test("AI 还没回答时可以改成自己填，晚到的答案不会盖掉", async ({ page }) => {
  await fakeAi(page, {});
  let release = () => {};
  const waiting = new Promise<void>((done) => (release = done));
  await page.route("**/api/read", async (r) => {
    await waiting;
    await r.fulfill({ json: { reading: { now: 99, now_quote: null, arriving: [], duration_min: null, duration_quote: null, round_trip_min: null, round_trip_quote: null, unsure: null } } });
  });
  await open(page, "pick/KJ14-KJ15");
  await panel(page).getByRole("button", { name: "用一句话填" }).click();
  await panel(page).getByLabel("调度员说了什么").fill("只剩 5 辆");
  await panel(page).getByRole("button", { name: "让 AI 填表" }).click();
  await expect(panel(page).getByText("急的话可以自己填")).toBeVisible();
  await panel(page).getByRole("button", { name: "自己填表" }).click();
  await form(page).getByLabel("现在几辆").fill("5");
  const late = page.waitForResponse("**/api/read");
  release();
  await late;
  await page.waitForTimeout(200);
  await expect(form(page).getByLabel("现在几辆")).toHaveValue("5");
});
