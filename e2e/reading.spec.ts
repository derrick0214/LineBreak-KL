import { expect, type Page, test } from "@playwright/test";

const panel = (page: Page) => page.getByRole("complementary", { name: "Dispatch panel" });
const form = (page: Page) => page.getByRole("form", { name: "Check" });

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
  const now = panel(page).getByRole("spinbutton", { name: "Buses now" });
  await panel(page).getByRole("button", { name: "Fill in from one sentence" }).click();
  await expect(panel(page).getByText("The AI has not passed a blind test")).toBeVisible();
  await panel(page).getByLabel("What did the controller say?").fill(said);
  await panel(page).getByRole("button", { name: "Let AI fill the form" }).click();

  await expect(form(page).getByLabel("Buses now")).toHaveValue("9");
  await expect(form(page).getByText("“只剩 12 辆”")).toBeVisible();
  await expect(form(page).getByText("“来回要 50 分钟” is not in the original")).toBeVisible(); // 引错了要警告
  await expect(form(page).getByText("The AI is not sure. Its note, in Chinese: 没说几时修好")).toBeVisible();
  await expect(form(page).getByLabel("Repair time")).toHaveValue(""); // 不知道就空着，不是 0
  await expect(now).toHaveValue("11"); // 还没确认，还是示范的数字

  await form(page).getByLabel("Buses now").fill("8"); // 人改掉
  await form(page).getByRole("button", { name: "Confirm and use" }).click();
  await expect(now).toHaveValue("8");
  await expect(panel(page).getByRole("spinbutton", { name: "Later batch 1: buses" })).toHaveValue("3");
  await panel(page).getByRole("tab", { name: "Assumptions & data" }).click();
  await expect(panel(page).getByLabel("Bus round trip")).toHaveValue("50");
  expect(asked).toEqual([{ kind: "speech", text: said }]);
});

test("没有 AI 时，同一张表自己填", async ({ page }) => {
  await page.route("**/api/**", (r) => r.abort());
  await open(page, "pick/KJ14-KJ15");
  await panel(page).getByRole("button", { name: "Fill in from one sentence" }).click();
  await expect(panel(page).getByText("AI is not available. Filling it in yourself works the same")).toBeVisible();
  await expect(panel(page).getByRole("button", { name: "Let AI fill the form" })).toHaveCount(0);
  await panel(page).getByRole("button", { name: "Fill it in myself" }).click();
  await form(page).getByLabel("Buses now").fill("12");
  await form(page).getByRole("button", { name: "Add a later batch" }).click();
  await expect(form(page).getByRole("button", { name: "Confirm and use" })).toBeDisabled(); // 不知道几时到，不能算
  await form(page).getByLabel("Later batch 1: buses").fill("4");
  await form(page).getByLabel("Later batch 1: minutes away").fill("30");
  await form(page).getByRole("button", { name: "Confirm and use" }).click();
  await expect(panel(page).getByText("16 on hand")).toBeVisible();
});

test("贴公告：核对两个折返站，确认后点断一整段", async ({ page }) => {
  const notice = "Tren dari Gombak akan berpatah balik di Stesen Lembah Subang.";
  await fakeAi(page, {
    status: "split", status_quote: "berpatah balik", from_gombak: "Lembah Subang", from_gombak_quote: "di Stesen Lembah Subang",
    from_putra: null, from_putra_quote: null, bus: null, bus_quote: null, unsure: null,
  });
  await open(page, "pick");
  await page.getByLabel("Or paste an official notice").fill(notice);
  await page.getByRole("button", { name: "Let AI fill the form" }).click();
  const yes = form(page).getByRole("button", { name: "Confirm and cut" });
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(yes).toBeInViewport({ ratio: 1 }); // 小笔电上不用往下滚
  await expect(form(page).getByLabel("Trains from Gombak turn back at")).toHaveValue("Lembah Subang");
  await expect(yes).toBeDisabled(); // 另一边没写，不猜
  await form(page).getByLabel("Trains from Putra Heights turn back at").selectOption("Subang Jaya");
  await yes.click();
  await expect(page.locator("header")).toContainText("Lembah Subang to Subang Jaya is cut");
  expect(page.url()).toContain("#pick/KJ25-KJ28");
});

test("没有公告的人可以试示例，写明不是官方公告", async ({ page }) => {
  await fakeAi(page, { status: "info", status_quote: null, from_gombak: null, from_gombak_quote: null, from_putra: null, from_putra_quote: null, bus: null, bus_quote: null, unsure: null });
  await open(page, "pick");
  await page.getByRole("button", { name: "Try an example" }).click();
  await expect(page.getByLabel("Or paste an official notice")).toHaveValue(/Tren dari Gombak berpatah balik di stesen Lembah Subang/);
  await expect(page.getByText("We wrote this example. It is not an official notice.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Let AI fill the form" })).toBeEnabled();
});

test("公告说只是慢，就没有断口可以点", async ({ page }) => {
  await fakeAi(page, {
    status: "slow", status_quote: "manual", from_gombak: null, from_gombak_quote: null, from_putra: null, from_putra_quote: null, bus: null, bus_quote: null, unsure: null,
  });
  await open(page, "pick");
  await page.getByLabel("Or paste an official notice").fill("Tren dipandu secara manual");
  await page.getByRole("button", { name: "Let AI fill the form" }).click();
  await expect(form(page).getByText("no shuttle buses are needed")).toBeVisible();
  await expect(form(page).getByRole("button", { name: "Confirm and cut" })).toBeDisabled();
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
  await panel(page).getByRole("button", { name: "Fill in from one sentence" }).click();
  await panel(page).getByLabel("What did the controller say?").fill("只剩 5 辆");
  await panel(page).getByRole("button", { name: "Let AI fill the form" }).click();
  await expect(panel(page).getByText("In a hurry? Fill it in yourself")).toBeVisible();
  await panel(page).getByRole("button", { name: "Fill it in myself" }).click();
  await form(page).getByLabel("Buses now").fill("5");
  const late = page.waitForResponse("**/api/read");
  release();
  await late;
  await page.waitForTimeout(200);
  await expect(form(page).getByLabel("Buses now")).toHaveValue("5");
});
