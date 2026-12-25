import { expect, type Page, test } from "@playwright/test";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const panel = (page: Page) => page.getByRole("complementary", { name: "派车面板" });

async function open(page: Page, slug: string, offline = false) {
  if (offline) await page.route((url) => url.hostname !== "localhost", (r) => r.abort());
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  await page.goto(`/#${slug}`);
  await expect(page.locator("[data-ready]")).toBeAttached({ timeout: 20_000 });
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
    await expect(heading(page)).toHaveText("点断任何一段");
    // 先从选单指到偏远的一段，字的正下方就是那段轨道
    await page.getByLabel("哪条线").selectOption({ label: "Ampang" });
    await page.getByLabel("哪一段").selectOption({ label: "Pandan Indah 至 Cempaka" });
    const label = (await page.locator(".pointed").boundingBox())!;
    await page.getByLabel("哪条线").selectOption({ label: "Monorail" }); // 换掉，证明等一下是地图点出来的
    const [x, y] = [label.x + label.width / 2, label.y + label.height + 14];
    await page.mouse.move(x, y);
    await expect(page.locator(".pointed")).toHaveText("Pandan Indah 至 Cempaka");
    const start = Date.now();
    await page.mouse.click(x, y);
    await expect(page.locator("header")).toContainText("Pandan Indah 至 Cempaka断了");
    await expect(panel(page).getByText("最忙时需要")).toBeVisible();
    expect(Date.now() - start).toBeLessThan(1000);
    expect(page.url()).toContain("#pick/AG15-AG16");
    expect(crashes).toEqual([]);
  });
}

test("Putrajaya 和 Shah Alam 线自动显示数据警告，其他线没有", async ({ page }) => {
  const crashes = await open(page, "pick/PYL20-PYL21");
  await expect(panel(page)).toContainText("Putrajaya 线的资料不齐");
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("资料不齐，说不准");
  await panel(page).getByRole("button", { name: "收起" }).click();
  await expect(page.locator("header .data-warning")).toContainText("Putrajaya 线的资料不齐"); // 面板收起也看得到

  await page.goto("/#pick/SA05-SA06");
  await expect(page.locator("header .data-warning")).toContainText("Shah Alam 线没有跟其他线之间的行程");
  await page.goto("/#pick/KJ14-KJ15");
  await expect(page.locator("header")).toContainText("Pasar Seni 至 KL Sentral断了");
  await expect(page.locator(".data-warning")).toHaveCount(0);
  expect(crashes).toEqual([]);
});

test("选单换一段、关掉接驳列车、按后退", async ({ page }) => {
  await open(page, "pick/KJ14-KJ15");
  const answer = panel(page).getByRole("heading", { level: 2 });
  await expect(answer).toHaveText("最多还差 11 辆");
  await expect(panel(page)).toContainText("示范：先当作有 11 辆"); // 没有人知道手上几辆，要写明是示范
  await panel(page).getByRole("tab", { name: "假设与真实数据" }).click();
  await panel(page).getByText("没有", { exact: true }).click();
  await expect(answer).not.toHaveText("最多还差 11 辆");
  await expect(panel(page)).toContainText("没有接驳列车，全部靠巴士");
  await panel(page).getByRole("tab", { name: "派车方案" }).click();
  await page.getByLabel("哪一段").selectOption({ label: "KL Sentral 至 Bank Rakyat Bangsar" });
  await page.getByRole("button", { name: "点断这一段" }).click();
  await expect(page.locator("header")).toContainText("KL Sentral 至 Bank Rakyat Bangsar断了");
  await page.goBack();
  await expect(page.locator("header")).toContainText("Pasar Seni 至 KL Sentral断了");
});

test("放大、拖动之后，文字底下的轨道也点得到", async ({ page }) => {
  await open(page, "pick");
  await page.mouse.move(800, 380);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -240);
  await page.waitForTimeout(600); // 等放大停下来
  await page.getByLabel("哪条线").selectOption({ label: "Kelana Jaya" });
  await page.getByLabel("哪一段").selectOption({ label: "Pasar Seni 至 KL Sentral" });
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
    await page.getByLabel("哪条线").selectOption({ label: "Monorail" });
    await page.getByLabel("哪条线").selectOption({ label: "Kelana Jaya" });
    await page.getByLabel("哪一段").selectOption({ label: "Pasar Seni 至 KL Sentral" });
  }
  const label = await settled(page);
  const words = (await page.locator(".words").boundingBox())!;
  const [x, y] = [label.x + label.width / 2, label.y + label.height + 14];
  expect(y).toBeGreaterThan(words.y); // 真的在文字区里
  expect(y).toBeLessThan(1080);
  await page.mouse.click(x, y);
  await expect(page.locator("header")).toContainText("Pasar Seni 至 KL Sentral断了");
});
