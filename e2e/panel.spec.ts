import { expect, type Page, test } from "@playwright/test";
import { holdAt, openDay, PEAK } from "./helpers";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const shortage = (page: Page) => panel(page).getByRole("heading", { level: 2 });
const tab = (page: Page, name: string) => panel(page).getByRole("tab", { name }).click();
const panel = (page: Page) => page.getByRole("complementary", { name: "Dispatch panel" });

async function openAt(page: Page, second: string) {
  await page.goto("/#2026-11-26");
  await expect(page.locator("[data-ready]")).toBeAttached({ timeout: 20_000 });
  await holdAt(page, second);
}

/** The numbers beside the columns on the map */
const waiting = async (page: Page, station: string) =>
  Number((await page.locator(".pillar-label", { hasText: station }).locator("strong").innerText()).replace(/\D/g, ""));

for (const offline of [false, true]) {
  test(`changing a number changes both the map and the plan${offline ? " (offline)" : ""}`, async ({ page }) => {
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

test("later buses go out only once they have arrived", async ({ page }) => {
  await openAt(page, "47.5"); // Just after 8 am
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

test("assumptions are visible and marked as not measured", async ({ page }) => {
  await openAt(page, "60");
  await expect(panel(page)).toContainText("Assumes 30 min round trip, 50% downtown"); // Visible on the first tab too
  await panel(page).getByRole("button", { name: "Change" }).click();
  for (const text of ["Assumptions, not measurements", "Drive time not checked, pure assumption", "Train type that day unknown", "About 8,600 fewer trips"]) {
    await expect(panel(page).getByText(text)).toBeVisible();
  }
  await panel(page).getByLabel("Bus round trip").fill("60");
  await page.getByRole("button", { name: "Data and assumptions" }).click();
  await expect(page.getByRole("region", { name: "Data and assumptions" })).toContainText("a 60 min bus round trip"); // The explanation changes with it
});

test("the panel can be closed, and opened from another chapter", async ({ page }) => {
  await openAt(page, "60");
  await panel(page).getByRole("button", { name: "Close" }).click();
  await expect(panel(page)).toBeHidden();
  await page.getByRole("slider", { name: "Timeline" }).fill("5");
  await page.getByRole("button", { name: "Dispatch panel" }).click();
  await expect(panel(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible(); // holds still for reading
  await page.getByRole("button", { name: "Watch the buses go out" }).click();
  await expect(heading(page)).toHaveText(/waiting/);
});

for (const [width, height] of [[1920, 1080], [1366, 768], [1280, 720]] as const) {
  test(`the right side fits on one screen: ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const slug of ["2026-11-26", "2026-12-08", "2026-05-12", "2026-05-28", "pick/KJ14-KJ15", "pick/PYL01-PYL03"]) {
      await page.goto("about:blank");
      await page.goto(`/#${slug}`);
      await page.waitForSelector("[data-ready]");
      const slider = page.getByRole("slider", { name: "Timeline" });
      await holdAt(page, slug.startsWith("pick") ? "20" : slug === "2026-12-08" ? "60" : PEAK);
      for (const last of [false, true]) {
        if (last) await slider.fill((await slider.getAttribute("max"))!);
        const over = await page.locator(".panel").evaluate((e) => e.scrollHeight - e.clientHeight);
        expect(over, slug).toBeLessThanOrEqual(0);
      }
    }
  });
}

test("the percentage against dispatching by entries follows the current settings", async ({ page }) => {
  await page.goto("/#2026-11-26");
  await page.waitForSelector("[data-ready]");
  await holdAt(page, PEAK);
  const [ours, entries] = await page.locator(".rivals tbody td:nth-child(2)").allInnerTexts();
  const n = (s: string) => Number(s.replace(/\D/g, ""));
  await expect(page.locator(".rivals .tag")).toHaveText(`−${Math.round(100 * (1 - n(ours!) / n(entries!)))}% vs entries`);
  // When all three methods give the same result, show what more buses would do instead
  await openDay(page, "8 Dec");
  await holdAt(page, "60");
  const rows = page.locator(".rivals tbody tr");
  await expect(rows.locator("th")).toHaveText(["6 buses on hand", "10 more", "20 more", "30 more"]);
  await expect(page.getByText("By station entries")).toHaveCount(0);
  await expect(page.locator(".rivals .tag")).toHaveCount(0);
  await expect(rows.last().locator("td").last()).toHaveText("864"); // docs/FINDINGS.md: 36 buses still leave 864 people
  await openDay(page, "26 Nov");
  await holdAt(page, PEAK);
  await expect(page.getByText("By station entries")).toBeVisible(); // here they differ, so compare them
  await page.getByRole("spinbutton", { name: "Buses now" }).fill("3");
  await expect(rows.first().locator("th")).toHaveText("3 buses on hand");
});

test("Close stays visible in the explanation, and it folds away when the day changes", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/#2026-11-26");
  await page.waitForSelector("[data-ready]");
  await page.getByRole("button", { name: "Data and assumptions" }).click();
  const card = page.getByRole("region", { name: "Data and assumptions" });
  const [box, close] = [(await card.boundingBox())!, (await card.getByRole("button", { name: "Close" }).boundingBox())!];
  expect(close.y + close.height).toBeLessThan(box.y + box.height);
  expect(box.y).toBeGreaterThan(0);
  await openDay(page, "8 Dec");
  await expect(card).toHaveCount(0);
});

test("typing 6 after 0 gives 6, and with only later buses it says when they arrive", async ({ page }) => {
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

test("the people waiting add up to the same number in the title, on the map and in the table", async ({ page }) => {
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

test("where the number of buses came from is only shown until it is changed", async ({ page }) => {
  await openAt(page, "60");
  const from = page.getByText("Starts with the 6 in that day's notices");
  await expect(from).toBeVisible();
  const count = page.getByRole("spinbutton", { name: "Buses now" });
  await count.fill("9");
  await expect(from).toHaveCount(0);
  await count.fill("6");
  await expect(from).toBeVisible();
});

test("the shuttle train of your own cut is marked as assumed and can be turned off", async ({ page }) => {
  await page.goto("/#pick/KJ14-KJ15");
  await page.waitForSelector("[data-ready]");
  await holdAt(page, "60");
  await expect(panel(page).getByText("Assumed", { exact: true })).toBeVisible();
  await expect(page.locator(".break-label")).toContainText("Assumed shuttle train every 12 min");
  await expect(page.locator("header")).toContainText("This assumes a shuttle train every 12 min");
  await expect(shortage(page)).toHaveText("Up to 11 buses short");
  await panel(page).getByRole("button", { name: "Turn off" }).click();
  await expect(panel(page)).toContainText("No shuttle train, buses only");
  await expect(page.locator(".break-label")).toContainText("Buses only");
  await expect(shortage(page)).toHaveText("20 to 51 buses short");
  await expect(panel(page).getByText("the calculated minimum")).toHaveCount(0); // was calculated with the train
  await panel(page).getByRole("button", { name: "Add one" }).click();
  await expect(shortage(page)).toHaveText("Up to 11 buses short");
  // Real disruptions follow the notices
  await openDay(page, "26 Nov");
  await holdAt(page, "60");
  await expect(panel(page).getByText("Assumed", { exact: true })).toHaveCount(0);
});

test("the panel says how long the slowest station takes, also when all methods are the same", async ({ page }) => {
  const line = panel(page).getByText("Slowest station");
  await page.goto("/#2026-12-08");
  await expect(page.locator("[data-ready]")).toBeAttached({ timeout: 20_000 });
  await holdAt(page, "68");
  await expect(line).toContainText(/cleared after 55\sh/);
  await expect(line).toContainText("No difference between the methods");
  await panel(page).getByRole("spinbutton", { name: "Buses now" }).fill("18");
  await expect(line).toContainText(/cleared after 7\sh\s50\smin/);
  await expect(line).toContainText(/Entries 14\sh, even split 18\sh/);
  await panel(page).getByRole("spinbutton", { name: "Buses now" }).fill("0"); // No train and no bus: nobody ever leaves
  await expect(line).toContainText("never cleared");
});
