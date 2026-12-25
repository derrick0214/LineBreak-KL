import { expect, type Page, test } from "@playwright/test";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const panel = (page: Page) => page.getByRole("complementary", { name: "Dispatch panel" });

async function open(page: Page, slug: string, offline = false) {
  if (offline) await page.route((url) => url.hostname !== "localhost", (r) => r.abort());
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  await page.goto(`/#${slug}`);
  await expect(page.locator("[data-ready]")).toBeAttached({ timeout: 20_000 });
  await expect(page.locator("[data-arrived]")).toBeAttached(); // 从整个半岛飞进 KL 之后才点
  return crashes;
}

/** 指着的那段的字在哪里。等地图停下来才算，跟人一样。 */
async function settled(page: Page) {
  let last = "";
  await expect
    .poll(async () => {
      const now = JSON.stringify(await page.locator(".pointed").boundingBox());
      const same = now === last;
      last = now;
      return same;
    }, { intervals: [250] })
    .toBe(true);
  return (await page.locator(".pointed").boundingBox())!;
}

for (const offline of [false, true]) {
  test(`在地图上点一段轨道，1 秒内有答案${offline ? "（断网）" : ""}`, async ({ page }) => {
    const crashes = await open(page, "pick", offline);
    await expect(heading(page)).toHaveText("Cut any segment");
    // 先从选单指到偏远的一段，字的正下方就是那段轨道
    await page.getByRole("combobox", { name: "Line", exact: true }).selectOption({ label: "Ampang" });
    await page.getByRole("combobox", { name: "Segment", exact: true }).selectOption({ label: "Pandan Indah to Cempaka" });
    const label = (await page.locator(".pointed").boundingBox())!;
    await page.getByRole("combobox", { name: "Line", exact: true }).selectOption({ label: "Monorail" }); // 换掉，证明等一下是地图点出来的
    const [x, y] = [label.x + label.width / 2, label.y + label.height + 14];
    await page.mouse.move(x, y);
    await expect(page.locator(".pointed")).toHaveText("Pandan Indah to Cempaka");
    const start = Date.now();
    await page.mouse.click(x, y);
    await expect(page.locator("header")).toContainText("Pandan Indah to Cempaka is cut");
    await expect(panel(page).getByText(/· \d+ on hand/)).toBeVisible();
    expect(Date.now() - start).toBeLessThan(1000);
    expect(page.url()).toContain("#pick/AG15-AG16");
    expect(crashes).toEqual([]);
  });
}

test("Putrajaya 和 Shah Alam 线自动显示数据警告，其他线没有", async ({ page }) => {
  const crashes = await open(page, "pick/PYL20-PYL21");
  await expect(panel(page)).toContainText("Putrajaya line data is incomplete");
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("Not enough data to say");
  await panel(page).getByRole("button", { name: "Close" }).click();
  await expect(page.locator("header .data-warning")).toContainText("Putrajaya line data is incomplete"); // 面板收起也看得到

  await page.goto("/#pick/SA05-SA06");
  await expect(page.locator("header .data-warning")).toContainText("Shah Alam line data has no trips to or from other lines");
  await page.goto("/#pick/KJ14-KJ15");
  await expect(page.locator("header")).toContainText("Pasar Seni to KL Sentral is cut");
  await expect(page.locator(".data-warning")).toHaveCount(0);
  expect(crashes).toEqual([]);
});

test("选单换一段、关掉接驳列车、按后退", async ({ page }) => {
  await open(page, "pick/KJ14-KJ15");
  const answer = panel(page).getByRole("heading", { level: 2 });
  await expect(answer).toHaveText("Up to 11 buses short");
  await expect(panel(page)).toContainText("Example: starts with 11"); // 没有人知道手上几辆，要写明是示范
  await panel(page).getByRole("tab", { name: "Assumptions & data" }).click();
  await panel(page).getByText("None", { exact: true }).click();
  await expect(answer).not.toHaveText("Up to 11 buses short");
  await expect(panel(page)).toContainText("No shuttle train, buses only");
  await panel(page).getByRole("tab", { name: "Dispatch plan" }).click();
  await page.getByRole("combobox", { name: "Segment", exact: true }).selectOption({ label: "KL Sentral to Bank Rakyat Bangsar" });
  await page.getByRole("button", { name: "Cut this segment" }).click();
  await expect(page.locator("header")).toContainText("KL Sentral to Bank Rakyat Bangsar is cut");
  await page.goBack();
  await expect(page.locator("header")).toContainText("Pasar Seni to KL Sentral is cut");
});

test("放大、拖动之后，文字底下的轨道也点得到", async ({ page }) => {
  await open(page, "pick");
  await page.mouse.move(800, 380);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -240);
  await page.waitForTimeout(600); // 等放大停下来
  await page.getByRole("combobox", { name: "Line", exact: true }).selectOption({ label: "Kelana Jaya" });
  await page.getByRole("combobox", { name: "Segment", exact: true }).selectOption({ label: "Pasar Seni to KL Sentral" });
  // 把那一段拖到文字区里。斜着看时拖一次不够远，所以分几次。
  const top = (await page.locator(".words").boundingBox())!.y;
  for (let i = 0; i < 10; i++) {
    const now = await settled(page);
    const down = top + 60 - (now.y + now.height);
    if (down < 20) break;
    await page.mouse.move(800, 250);
    await page.mouse.down();
    await page.mouse.move(800, 250 + down * 0.45, { steps: 20 });
    await page.waitForTimeout(250); // 停住才放手，地图就不会靠惯性滑走
    await page.mouse.up();
    await page.getByRole("combobox", { name: "Line", exact: true }).selectOption({ label: "Monorail" });
    await page.getByRole("combobox", { name: "Line", exact: true }).selectOption({ label: "Kelana Jaya" });
    await page.getByRole("combobox", { name: "Segment", exact: true }).selectOption({ label: "Pasar Seni to KL Sentral" });
  }
  const label = await settled(page);
  const words = (await page.locator(".words").boundingBox())!;
  const [x, y] = [label.x + label.width / 2, label.y + label.height + 14];
  expect(y).toBeGreaterThan(words.y); // 真的在文字区里
  expect(y).toBeLessThan(1080);
  await page.mouse.click(x, y);
  await expect(page.locator("header")).toContainText("Pasar Seni to KL Sentral is cut");
});

test("没有写日期时，打开的是自己点断；日期可以选", async ({ page }) => {
  await page.goto("/");
  await expect(heading(page)).toHaveText("Cut any segment");
  const days = page.getByRole("navigation", { name: "Choose a disruption" });
  await expect(days.getByRole("button").first()).toHaveText("Cut a segment");
  await days.getByRole("button", { name: "26 Nov" }).click();
  await expect(heading(page)).toHaveText("9:00, whole trains emptied");
});

test("从半岛飞进来的路上，柱子和断口的字不会跑出来", async ({ page }) => {
  await page.goto("/#2026-11-26");
  await page.waitForSelector("[data-ready]");
  const seen = () => page.locator(".anchor", { has: page.locator(".pillar-label, .break-label, .turn-mark") }).evaluateAll((all) => Math.max(...all.map((e) => Number(getComputedStyle(e).opacity))));
  expect(await seen()).toBe(0);
  await expect(page.locator("[data-arrived]")).toBeAttached();
  await expect.poll(seen).toBe(1);
});

test("改了巴士数量，马上看到巴士开出去；用不到的，写明原因", async ({ page }) => {
  await open(page, "pick/KJ14-KJ15");
  const count = panel(page).getByRole("spinbutton", { name: "Buses now" });
  const caption = page.locator("header");
  await expect(heading(page)).toHaveText("9:00, whole trains emptied");
  await count.fill("5");
  await expect(heading(page)).toHaveText(/people waiting at 8:/); // 自己跳到派车，开始播放
  await expect(caption).toContainText("If 5 buses go out at 8:00");
  await expect(page.locator(".break-label")).toContainText("plus buses");
  // 接驳列车就载得完的地方，巴士不会出动，要说明为什么
  await page.goto("/#pick/AG15-AG16");
  await expect(caption).toContainText("Pandan Indah to Cempaka is cut");
  await count.fill("8");
  await expect(caption).toContainText("8 buses on hand, but none are needed.");
  await expect(caption).toContainText("No buses are on the road right now. The shuttle train can carry everyone.");
  await expect(page.locator(".break-label")).not.toContainText("plus buses");
});

test("滑鼠经过轨道只在地图上亮起来，不会改掉右边的选单", async ({ page }) => {
  await open(page, "pick");
  const [line, segment] = ["Line", "Segment"].map((name) => page.getByRole("combobox", { name, exact: true }));
  await line!.selectOption({ label: "Ampang" });
  await segment!.selectOption({ label: "Pandan Indah to Cempaka" });
  const seen = new Set<string>();
  for (let x = 500; x < 1510; x += 12) {
    await page.mouse.move(x, 420);
    seen.add(await page.locator(".pointed").innerText());
  }
  expect(seen.size).toBeGreaterThan(1); // 真的经过了别的轨道
  await page.mouse.move(1700, 210);
  await expect(page.locator(".pointed")).toHaveText("Pandan Indah to Cempaka"); // 离开地图就变回选单选的
  await expect(segment!.locator("option:checked")).toHaveText("Pandan Indah to Cempaka");
  await page.getByRole("button", { name: "Cut this segment" }).click();
  await expect(page.locator("header")).toContainText("Pandan Indah to Cempaka is cut");
});

test("换乘站旁边的几段，点断后不会黑屏", async ({ page }) => {
  const crashes = await open(page, "pick");
  await page.getByRole("combobox", { name: "Line", exact: true }).selectOption({ label: "Putrajaya" });
  await page.getByRole("button", { name: "Cut this segment" }).click(); // 选单一开始的那一段
  await expect(page.locator("header")).toContainText("Kwasa Damansara to Kampung Selamat is cut");
  for (const slug of ["PYL22-PYL23", "PYL23-PYL24", "SP11-SP12", "SP29-SP31"]) {
    await page.goto(`/#pick/${slug}`);
    await expect.poll(() => page.locator("[data-ready]").count()).toBe(1);
    await expect(page.locator("header")).toContainText("is cut");
    const slider = page.getByRole("slider", { name: "Timeline" });
    await slider.fill((await slider.getAttribute("max"))!);
    await expect(heading(page)).toContainText(/waiting at/);
  }
  expect(crashes).toEqual([]);
});

test("画面出错时有说明和按钮，不会只剩黑屏", async ({ page }) => {
  await page.goto("/#talk");
  await expect(page.locator(".talk[data-ready]")).toBeAttached({ timeout: 20_000 });
  await page.evaluate(() => {
    const real = window.matchMedia;
    window.matchMedia = () => { throw new Error("故意弄坏"); };
    Object.assign(window, { repair: () => (window.matchMedia = real) });
  });
  await page.getByRole("button", { name: "Exit" }).click();
  await expect(page.getByRole("alert")).toContainText("This view could not be drawn.");
  await page.evaluate(() => (window as unknown as { repair: () => void }).repair());
  await page.getByRole("button", { name: "Back to Cut a segment" }).click();
  await expect(heading(page)).toHaveText("Cut any segment");
});
