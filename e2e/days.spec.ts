import { expect, type Page, test } from "@playwright/test";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const goTo = (page: Page, second: string) => page.getByRole("slider", { name: "Timeline" }).fill(second);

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
    const board = page.getByRole("complementary", { name: "Notices" });
    await goTo(page, "26");
    await expect(heading(page)).toHaveText("10:20, trains turn back at both ends");
    await expect(board.getByText("Time of posting is estimated")).toBeVisible();

    for (const [second, other] of [["29", "10:20"], ["36", "12:34"], ["39", "12:34"]] as const) {
      await goTo(page, second);
      await expect(heading(page)).toHaveText(/official accounts disagree$/);
      const claims = board.getByRole("alert");
      await expect(claims).toContainText("Restored11:06");
      await expect(claims).toContainText(`Still turning back${other}`);
      await expect(claims).toContainText("We do not know which is right");
      await expect(page.locator(".break-label")).toContainText("Cut, or running?");
    }
    await goTo(page, "42");
    await expect(heading(page)).toHaveText("14:12, service restored");
    await expect(board.getByRole("alert")).toHaveCount(0);

    // 派车时要说清楚这是假设
    await goTo(page, "60");
    await expect(page.locator(".break-label")).toContainText("Assumed still cut");
    await expect(page.getByRole("complementary", { name: "Dispatch panel" })).toContainText("If that is true, these buses are not needed");
    expect(crashes).toEqual([]);
  });
}

test("5 月 12 日：巴士数量找不到，就说不知道", async ({ page }) => {
  const crashes = await open(page, "2026-05-12");
  await goTo(page, "44.5");
  await expect(heading(page)).toHaveText("19:34, whole trains emptied");
  await expect(page.getByText("Grey line: Shah Alam, no data that day")).toBeVisible();
  await goTo(page, "60");
  await expect(page.getByText("The notices do not say how many buses ran")).toBeVisible();
  await expect(page.getByText("How many ran that day is unknown")).toBeVisible();
  expect(crashes).toEqual([]);
});

test("5 月 28 日：分叉的断口、转线和假期提醒", async ({ page }) => {
  const crashes = await open(page, "2026-05-28");
  await goTo(page, "44.5");
  for (const [name, people] of [["Pudu", "2,681"], ["Pandan Jaya", "2,014"], ["Cheras", "1,622"]] as const) {
    await expect(page.locator(".turnback", { hasText: name })).toContainText(people);
  }
  await goTo(page, "52");
  await expect(heading(page)).toHaveText("Who can switch lines, and who cannot");
  await expect(page.locator("header")).toContainText("with another route fell 26%. Trips with none fell 55%");
  await expect(page.locator("header")).toContainText("The day before was a holiday");
  expect(crashes).toEqual([]);
});

test("正在播放时换一场，也会停在那一场的高峰", async ({ page }) => {
  await open(page, "2026-05-28");
  await page.getByRole("button", { name: "Play" }).click();
  await page.getByRole("navigation").getByRole("button", { name: "12 May" }).click();
  await expect(heading(page)).toHaveText("19:34, whole trains emptied");
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
});

test("换一场就停在那一场的高峰，改过的数字还在", async ({ page }) => {
  await open(page, "2026-12-08");
  await goTo(page, "60");
  const count = page.getByRole("spinbutton", { name: "Buses now" });
  await count.fill("36");
  await page.getByRole("navigation", { name: "Choose a disruption" }).getByRole("button", { name: "26 Nov" }).click();
  await expect(heading(page)).toHaveText("9:00, whole trains emptied");
  expect(page.url()).toContain("#2026-11-26");
  await page.getByRole("navigation").getByRole("button", { name: "8 Dec" }).click();
  await expect(heading(page)).toHaveText(/^[\d,]+ people waiting at 13:20$/);
  await goTo(page, "60");
  await expect(count).toHaveValue("36");
});

test("画面上没有漏掉的中文", async ({ page }) => {
  for (const slug of ["2026-11-26", "2026-12-08", "2026-05-12", "2026-05-28", "pick", "pick/PYL20-PYL21"]) {
    await page.goto(`/#${slug}`);
    await page.reload();
    await page.waitForSelector("[data-ready]");
    const slider = page.getByRole("slider", { name: "Timeline" });
    const last = (await slider.count()) ? Number(await slider.getAttribute("max")) : 0;
    for (let t = 0; t <= last; t += 4) {
      if (last) await slider.fill(String(t));
      const words = await page.evaluate(() => [document.title, document.body.innerText, ...[...document.querySelectorAll("[aria-label], [placeholder], [aria-valuetext]")].flatMap((e) => ["aria-label", "placeholder", "aria-valuetext"].map((a) => e.getAttribute(a) ?? ""))].join("\n"));
      expect(words.match(/.*[\u4e00-\u9fff].*/g), `${slug} 第 ${t} 秒`).toBeNull();
    }
    const facts = page.getByRole("tab", { name: "Assumptions & data" });
    if (await facts.count()) {
      await facts.click();
      expect(await page.locator("body").innerText()).not.toMatch(/[\u4e00-\u9fff]/);
    }
  }
});
