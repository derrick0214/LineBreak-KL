import { expect, type Page, test } from "@playwright/test";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const shortage = (page: Page) => panel(page).getByRole("heading", { level: 2 });
const tab = (page: Page, name: string) => panel(page).getByRole("tab", { name }).click();
const panel = (page: Page) => page.getByRole("complementary", { name: "Dispatch panel" });

async function openAt(page: Page, second: string) {
  await page.goto("/#2026-11-26");
  await expect(page.locator("[data-ready]")).toBeAttached({ timeout: 20_000 });
  await page.getByRole("slider", { name: "Timeline" }).fill(second);
}

/** 画面上人柱旁边的数字 */
const waiting = async (page: Page, station: string) =>
  Number((await page.locator(".pillar-label", { hasText: station }).locator("strong").innerText()).replace(/\D/g, ""));

for (const offline of [false, true]) {
  test(`改数字，画面和方案一起变${offline ? "（断网）" : ""}`, async ({ page }) => {
    if (offline) await page.route((url) => url.hostname !== "localhost", (r) => r.abort());
    await openAt(page, "57.5");
    await expect(heading(page)).toHaveText("339 people waiting at 8:57");
    await expect(shortage(page)).toHaveText("Up to 4 buses short");
    await expect(page.locator("header")).toContainText("A shuttle train every 12 min is also carrying people across");
    await expect(panel(page)).toContainText("Shuttle train every 12 min");
    await expect(panel(page)).toContainText("Where buses go, 8:50 to 9:00");
    const before = await waiting(page, "Subang Jaya");

    await tab(page, "Assumptions & data");
    await panel(page).getByLabel("Heading downtown").fill("0.8");
    await expect(shortage(page)).toHaveText("13 to 18 buses short");
    const busier = await waiting(page, "Subang Jaya");
    expect(busier).toBeGreaterThan(before);

    await tab(page, "Dispatch plan");
    await panel(page).getByRole("spinbutton", { name: "Buses now" }).fill("30");
    await expect(shortage(page)).toHaveText("Enough buses");
    expect(await waiting(page, "Subang Jaya")).toBeLessThan(busier);

    await panel(page).getByText("3 hours").click();
    await expect(heading(page)).toHaveText(/9:25$/);
    await tab(page, "Assumptions & data");
    await panel(page).getByRole("button", { name: "Reset assumptions" }).click();
    await expect(panel(page).getByLabel("Heading downtown")).toHaveValue("0.5");
  });
}

test("晚到的巴士，到了才派得出去", async ({ page }) => {
  await openAt(page, "47.5"); // 8 点刚过
  const now = panel(page).getByRole("spinbutton", { name: "Buses now" });
  await now.fill("0");
  await panel(page).getByRole("button", { name: "Add a later batch" }).click();
  const sent = async () => {
    const cells = await panel(page).getByRole("table").last().locator("tbody td:nth-child(2)").allInnerTexts();
    return cells.reduce((n, c) => n + Number(c), 0);
  };
  expect(await sent()).toBe(0);
  await page.getByRole("slider", { name: "Timeline" }).fill("52"); // 8:27
  await expect.poll(sent).toBe(3);
});

test("假设值看得到，也写明不是量出来的", async ({ page }) => {
  await openAt(page, "60");
  await expect(panel(page)).toContainText("Assumes 30 min round trip, 50% downtown"); // 第一页也看得到
  await panel(page).getByRole("button", { name: "Change" }).click();
  for (const text of ["Assumptions, not measurements", "Drive time not checked, pure assumption", "Train type that day unknown", "About 8,600 fewer trips"]) {
    await expect(panel(page).getByText(text)).toBeVisible();
  }
  await panel(page).getByLabel("Bus round trip").fill("60");
  await page.getByRole("button", { name: "Data and assumptions" }).click();
  await expect(page.getByRole("region", { name: "Data and assumptions" })).toContainText("a 60 min bus round trip"); // 说明也跟着变
});

test("面板可以收起，也可以从别的章节打开", async ({ page }) => {
  await openAt(page, "60");
  await panel(page).getByRole("button", { name: "Close" }).click();
  await expect(panel(page)).toBeHidden();
  await page.getByRole("slider", { name: "Timeline" }).fill("5");
  await page.getByRole("button", { name: "Dispatch panel" }).click();
  await expect(panel(page)).toBeVisible();
  await page.getByRole("button", { name: "Watch the buses go out" }).click();
  await expect(heading(page)).toHaveText(/waiting/);
});

for (const [width, height] of [[1920, 1080], [1366, 768], [1280, 720]] as const) {
  test(`右栏一屏看得完：${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const slug of ["2026-11-26", "2026-12-08", "2026-05-12", "2026-05-28", "pick/KJ14-KJ15", "pick/PYL01-PYL03"]) {
      await page.goto("about:blank");
      await page.goto(`/#${slug}`);
      await page.waitForSelector("[data-ready]");
      const slider = page.getByRole("slider", { name: "Timeline" });
      for (const last of [false, true]) {
        if (last) await slider.fill((await slider.getAttribute("max"))!);
        const over = await page.locator(".panel").evaluate((e) => e.scrollHeight - e.clientHeight);
        expect(over, slug).toBeLessThanOrEqual(0);
      }
    }
  });
}

test("跟按进站人数派比的百分比，照现在的设定算", async ({ page }) => {
  await page.goto("/#2026-11-26");
  await page.waitForSelector("[data-ready]");
  const [ours, entries] = await page.locator(".rivals tbody td:nth-child(2)").allInnerTexts();
  const n = (s: string) => Number(s.replace(/\D/g, ""));
  await expect(page.locator(".rivals .tag")).toHaveText(`−${Math.round(100 * (1 - n(ours!) / n(entries!)))}% vs entries`);
  // 三种派法一样时，不能写谁比较好
  await page.goto("/#2026-12-08");
  await expect(page.getByText("All three tie with this many buses")).toBeVisible();
  await expect(page.locator(".rivals .tag")).toHaveCount(0);
  // 写出来的数字差 1 人，就不能说平手
  await page.goto("/#2026-11-26");
  await page.getByRole("spinbutton", { name: "Buses now" }).fill("3");
  await expect(page.getByText("All three are within 1 person with this many buses")).toBeVisible();
});

test("说明的 Close 一直看得到，换一场就自己收起", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/#2026-11-26");
  await page.waitForSelector("[data-ready]");
  await page.getByRole("button", { name: "Data and assumptions" }).click();
  const card = page.getByRole("region", { name: "Data and assumptions" });
  const [box, close] = [(await card.boundingBox())!, (await card.getByRole("button", { name: "Close" }).boundingBox())!];
  expect(close.y + close.height).toBeLessThan(box.y + box.height);
  expect(box.y).toBeGreaterThan(0);
  await page.getByRole("button", { name: "8 Dec" }).click();
  await expect(card).toHaveCount(0);
});

test("0 后面打 6 是 6；只有晚到的巴士时，写几点到", async ({ page }) => {
  await page.goto("/#2026-11-26");
  await page.waitForSelector("[data-ready]");
  const now = page.getByRole("spinbutton", { name: "Buses now" });
  await now.fill("0");
  await now.press("End");
  await now.pressSequentially("6");
  expect(await now.inputValue()).toBe("6");
  await now.fill("0");
  await page.getByRole("button", { name: "Add a later batch" }).click();
  await page.getByRole("spinbutton", { name: "Later batch 1: buses" }).fill("6");
  await page.getByRole("slider", { name: "Timeline" }).fill("60");
  await expect(page.locator("header")).toContainText("If 6 buses arrive at 8:20,");
  await page.getByRole("button", { name: "Add a later batch" }).click();
  await page.getByRole("spinbutton", { name: "Later batch 2: minutes away" }).fill("40");
  await expect(page.locator("header")).toContainText("If 9 buses arrive from 8:20,");
});

test("标题、地图和表格上在等的人数加起来一样", async ({ page }) => {
  await page.goto("/#2026-11-26");
  await page.waitForSelector("[data-arrived]");
  const slider = page.getByRole("slider", { name: "Timeline" });
  await slider.fill("50");
  await page.getByRole("spinbutton", { name: "Buses now" }).fill("0");
  const n = (s: string) => Number(s.replace(/\D/g, ""));
  for (let t = 48; t < 60; t += 0.7) {
    await slider.fill(t.toFixed(1));
    const seen = await page.evaluate(() => ({
      title: document.querySelector("h1")!.innerText,
      rows: [...document.querySelectorAll<HTMLElement>(".panel section:not(.card) tbody tr")].map((r) => [r.querySelector("th")!.innerText, (r.lastElementChild as HTMLElement).innerText]),
      map: [...document.querySelectorAll<HTMLElement>(".pillar-label")].map((p) => [p.querySelector<HTMLElement>(".station")!.innerText, p.querySelector("strong")!.firstElementChild!.textContent!]),
    }));
    expect(seen.rows.length).toBeGreaterThan(0);
    expect(seen.rows.reduce((a, r) => a + n(r[1]!), 0), seen.title).toBe(/^[\d,]+ people/.test(seen.title) ? n(seen.title.split(" ")[0]!) : 0);
    for (const [name, count] of seen.map) expect(n(count!)).toBe(n(seen.rows.find((r) => r[0] === name)![1]!));
  }
});
