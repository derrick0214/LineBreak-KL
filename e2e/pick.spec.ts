import { expect, type Page, test } from "@playwright/test";
import { CUT_PEAK, holdAt, openDay } from "./helpers";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const panel = (page: Page) => page.getByRole("complementary", { name: "Dispatch panel" });

async function open(page: Page, slug: string, offline = false) {
  if (offline) await page.route((url) => url.hostname !== "localhost", (r) => r.abort());
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  await page.goto(`/#${slug}`);
  await expect(page.locator("[data-ready]")).toBeAttached({ timeout: 20_000 });
  await expect(page.locator("[data-arrived]")).toBeAttached(); // Click only after the flight from the peninsula into KL
  if (slug === "pick") await page.getByRole("button", { name: "Choose from a list" }).click(); // The list opens on request
  if (slug === "pick") await page.waitForTimeout(1100); // and the camera backs away until every line is in view
  return crashes;
}

/** Where the pointed track is on screen (its label hangs from that point) */
const pointAt = (page: Page) => page.locator(".anchor", { has: page.locator(".pointed") }).evaluate((e) => {
  const { x, y } = e.getBoundingClientRect();
  return { x, y };
});

/** Wait until the map stops, as a person would */
async function settled(page: Page) {
  let last = "";
  await expect
    .poll(async () => {
      const now = JSON.stringify(await pointAt(page));
      const same = now === last;
      last = now;
      return same;
    }, { intervals: [250] })
    .toBe(true);
  return pointAt(page);
}

for (const offline of [false, true]) {
  test(`clicking a track on the map gives an answer within 1 second${offline ? " (offline)" : ""}`, async ({ page }) => {
    const crashes = await open(page, "pick", offline);
    await expect(heading(page)).toHaveText("Cut any segment");
    // Point at a remote segment in the list first, to see where it is on screen
    await page.getByRole("combobox", { name: "Line", exact: true }).selectOption({ label: "Ampang" });
    await page.getByRole("combobox", { name: "Segment", exact: true }).selectOption({ label: "Pandan Indah to Cempaka" });
    const { x, y } = await settled(page);
    await page.getByRole("combobox", { name: "Line", exact: true }).selectOption({ label: "Monorail" }); // Change it, to prove that the map click does the work
    await page.mouse.move(x, y);
    await expect(page.locator(".pointed .which")).toHaveText("Pandan Indah to Cempaka");
    const start = Date.now();
    await page.mouse.click(x, y);
    await expect(page.locator("header")).toContainText("Pandan Indah to Cempaka is cut");
    await expect(panel(page).getByText(/· \d+ on hand/)).toBeVisible();
    expect(Date.now() - start).toBeLessThan(1000);
    expect(page.url()).toContain("#pick/AG15-AG16");
    expect(crashes).toEqual([]);
  });
}

test("Putrajaya and Shah Alam show a data warning by themselves, other lines do not", async ({ page }) => {
  const crashes = await open(page, "pick/PYL20-PYL21");
  await expect(panel(page)).toContainText("Putrajaya line data is incomplete");
  await expect(panel(page).getByRole("heading", { level: 2 })).toHaveText("Not enough data to say");
  await panel(page).getByRole("button", { name: "Close" }).click();
  await expect(page.locator("header .data-warning")).toContainText("Putrajaya line data is incomplete"); // Still visible with the panel closed

  await page.goto("/#pick/SA05-SA06");
  await expect(page.locator("header .data-warning")).toContainText("Shah Alam line data has no trips to or from other lines");
  await page.goto("/#pick/KJ14-KJ15");
  await expect(page.locator("header")).toContainText("Pasar Seni to KL Sentral is cut");
  await expect(page.locator(".data-warning")).toHaveCount(0);
  expect(crashes).toEqual([]);
});

test("change the segment in the list, turn off the shuttle train, go back", async ({ page }) => {
  await open(page, "pick/KJ14-KJ15");
  const answer = panel(page).getByRole("heading", { level: 2 });
  await expect(answer).toHaveText("Up to 11 buses short");
  await expect(panel(page)).toContainText("Example: starts with 11"); // Nobody knows how many buses are on hand, so it must say this is an example
  await panel(page).getByRole("tab", { name: "Assumptions & data" }).click();
  await panel(page).getByText("None", { exact: true }).click();
  await expect(answer).not.toHaveText("Up to 11 buses short");
  await expect(panel(page)).toContainText("No shuttle train, buses only");
  await panel(page).getByRole("tab", { name: "Dispatch plan" }).click();
  await page.getByRole("combobox", { name: "Segment", exact: true }).selectOption({ label: "KL Sentral to Bank Rakyat Bangsar" });
  await page.getByRole("button", { name: "Cut the line" }).click();
  await expect(page.locator("header")).toContainText("KL Sentral to Bank Rakyat Bangsar is cut");
  await page.goBack();
  await expect(page.locator("header")).toContainText("Pasar Seni to KL Sentral is cut");
});

test("after zooming and dragging, tracks under the text can still be clicked", async ({ page }) => {
  await open(page, "pick");
  await page.mouse.move(800, 380);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -240);
  await page.waitForTimeout(600); // Wait for the zoom to stop
  await page.getByRole("combobox", { name: "Line", exact: true }).selectOption({ label: "Kelana Jaya" });
  await page.getByRole("combobox", { name: "Segment", exact: true }).selectOption({ label: "Pasar Seni to KL Sentral" });
  // Drag that segment into the text area. One drag is not enough in a tilted view, so do it in steps.
  const top = (await page.locator(".words").boundingBox())!.y;
  for (let i = 0; i < 10; i++) {
    const now = await settled(page);
    const down = top + 60 - now.y;
    if (down < 20) break;
    await page.mouse.move(800, 250);
    await page.mouse.down();
    await page.mouse.move(800, 250 + down * 0.45, { steps: 20 });
    await page.waitForTimeout(250); // Hold still before letting go, so the map does not slide on
    await page.mouse.up();
    await page.getByRole("combobox", { name: "Line", exact: true }).selectOption({ label: "Monorail" });
    await page.getByRole("combobox", { name: "Line", exact: true }).selectOption({ label: "Kelana Jaya" });
    await page.getByRole("combobox", { name: "Segment", exact: true }).selectOption({ label: "Pasar Seni to KL Sentral" });
  }
  const { x, y } = await settled(page);
  const words = (await page.locator(".words").boundingBox())!;
  expect(y).toBeGreaterThan(words.y); // Really inside the text area
  expect(y).toBeLessThan(1080);
  await page.mouse.click(x, y);
  await expect(page.locator("header")).toContainText("Pasar Seni to KL Sentral is cut");
});

test("without a date the page opens on cutting your own line, and dates can be chosen", async ({ page }) => {
  await page.goto("/");
  await expect(heading(page)).toHaveText("Cut any segment");
  const days = page.getByRole("navigation", { name: "Choose a disruption" });
  await expect(days.getByRole("button").first()).toHaveText("Cut a line");
  await openDay(page, "26 Nov");
  await expect(heading(page)).toHaveText("An ordinary Thursday");
});

test("columns and the label of the break stay hidden during the flight from the peninsula", async ({ page }) => {
  await page.goto("/#2026-11-26");
  await page.waitForSelector("[data-ready]");
  const seen = () => page.locator(".anchor", { has: page.locator(".pillar-label, .break-label, .turn-mark") }).evaluateAll((all) => Math.max(...all.map((e) => Number(getComputedStyle(e).opacity))));
  expect(await seen()).toBe(0);
  await expect(page.locator("[data-arrived]")).toBeAttached();
  await expect.poll(seen).toBe(1);
});

test("changing the number of buses shows them leaving at once, and unneeded ones are explained", async ({ page }) => {
  await open(page, "pick/KJ14-KJ15");
  const count = panel(page).getByRole("spinbutton", { name: "Buses now" });
  const caption = page.locator("header");
  await holdAt(page, CUT_PEAK);
  await expect(heading(page)).toHaveText("9:00, whole trains emptied");
  await count.fill("5");
  await expect(heading(page)).toHaveText(/people waiting at 8:/); // Jumps to the bus chapter and starts playing
  await expect(caption).toContainText("If 5 buses go out at 8:00");
  await expect(page.locator(".break-label")).toContainText("plus buses");
  // Where shuttle trains can carry everyone no bus goes out, and it must say why
  await page.goto("/#pick/AG15-AG16");
  await expect(caption).toContainText("Pandan Indah to Cempaka is cut");
  await count.fill("8");
  await expect(caption).toContainText("8 buses on hand, but none are needed.");
  await expect(caption).toContainText("No buses are on the road right now. The shuttle train can carry everyone.");
  await expect(page.locator(".break-label")).not.toContainText("plus buses");
});

test("moving over tracks only lights them up on the map and leaves the list alone", async ({ page }) => {
  await open(page, "pick");
  const [line, segment] = ["Line", "Segment"].map((name) => page.getByRole("combobox", { name, exact: true }));
  await line!.selectOption({ label: "Ampang" });
  await segment!.selectOption({ label: "Pandan Indah to Cempaka" });
  const seen = new Set<string>();
  for (let x = 500; x < 1510; x += 12) {
    await page.mouse.move(x, 420);
    seen.add(await page.locator(".pointed .which").innerText());
  }
  expect(seen.size).toBeGreaterThan(1); // Really passed over other tracks
  await page.mouse.move(1700, 210);
  await expect(page.locator(".pointed .which")).toHaveText("Pandan Indah to Cempaka"); // Leaving the map brings back the one chosen in the list
  await expect(segment!.locator("option:checked")).toHaveText("Pandan Indah to Cempaka");
  await page.getByRole("button", { name: "Cut the line" }).click();
  await expect(page.locator("header")).toContainText("Pandan Indah to Cempaka is cut");
});

test("cutting the segments beside interchanges never gives a black screen", async ({ page }) => {
  const crashes = await open(page, "pick");
  await page.getByRole("combobox", { name: "Line", exact: true }).selectOption({ label: "Putrajaya" });
  await page.getByRole("button", { name: "Cut the line" }).click(); // The first segment of the chosen line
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

test("if drawing fails there is a message and a button, not just a black screen", async ({ page }) => {
  await page.goto("/#talk");
  await expect(page.locator(".talk[data-ready]")).toBeAttached({ timeout: 20_000 });
  await page.evaluate(() => {
    const real = window.matchMedia;
    window.matchMedia = () => { throw new Error("broken on purpose"); };
    Object.assign(window, { repair: () => (window.matchMedia = real) });
  });
  await page.getByRole("button", { name: "Exit" }).click();
  await expect(page.getByRole("alert")).toContainText("This view could not be drawn.");
  await page.evaluate(() => (window as unknown as { repair: () => void }).repair());
  await page.getByRole("button", { name: "Back to Cut a line" }).click();
  await expect(heading(page)).toHaveText("Cut any segment");
});

test("it opens pointing at nothing, points at whatever the mouse is on, and the list opens on request", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("[data-arrived]")).toBeAttached({ timeout: 20_000 });
  const hint = page.locator(".pointed");
  await expect(hint).toHaveCount(0);
  await expect(page.locator(".panel")).toHaveCount(0);
  for (let x = 500; x < 1500 && !(await hint.count()); x += 12) await page.mouse.move(x, 420);
  await expect(hint).toHaveText(/^Click to cut · .+ to .+/);
  await page.getByRole("button", { name: "Choose from a list" }).click();
  await expect(hint).toHaveCount(0); // the mouse has left the map
  await expect(page.getByRole("button", { name: "Cut the line" })).toHaveCount(0); // nothing chosen, so nothing can be cut by mistake
  await page.getByRole("combobox", { name: "Line", exact: true }).selectOption({ label: "Ampang" });
  await page.getByRole("button", { name: "Cut the line" }).click();
  await expect(page.locator("header")).toContainText("is cut");
  await expect(panel(page)).toBeVisible(); // The panel still opens by itself after a cut
  await page.getByRole("button", { name: "Cut a line" }).click();
  await expect(heading(page)).toHaveText("Cut any segment");
  await page.mouse.move(600, 1000);
  await expect(hint).toHaveCount(0); // and nothing is left over when coming back
});

for (const [width, height] of [[1920, 1080], [1366, 768], [1280, 720]] as const) {
  test(`line names never cover each other, and the list shows all seven: ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/#pick");
    await expect(page.locator("[data-arrived]")).toBeAttached({ timeout: 20_000 });
    for (const list of [false, true]) {
      // It opens close above the city centre, where Shah Alam is out of sight. The list shows the whole network
      if (list) {
        await page.getByRole("button", { name: "Choose from a list" }).click();
        await page.waitForTimeout(1500);
      }
      // All at once, because the city turns
      const boxes = await page.locator(".anchor.line:not([aria-hidden]) .line-name").evaluateAll((all) => all.map((e) => {
        const { x, y, width, height } = e.getBoundingClientRect();
        return { name: (e as HTMLElement).innerText, x, y, width, height };
      }));
      if (list) expect(boxes).toHaveLength(7);
      else expect(boxes.length).toBeGreaterThanOrEqual(4);
      for (const [i, a] of boxes.entries()) {
        for (const b of boxes.slice(i + 1)) {
          const over = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
          expect(over, `${a.name} and ${b.name}`).toBe(false);
        }
      }
    }
  });
}

test("the city turns slowly by itself, holds still under the mouse, and turns on afterwards", async ({ page }) => {
  await page.goto("/#pick");
  await expect(page.locator("[data-arrived]")).toBeAttached({ timeout: 20_000 });
  const trx = page.locator(".anchor", { has: page.getByText("TRX", { exact: true }) });
  const place = () => trx.evaluate((e) => e.getBoundingClientRect().x);
  /** How many pixels TRX moves on screen in a second and a half */
  const moved = async () => {
    const before = await place();
    await page.waitForTimeout(1500);
    return Math.abs((await place()) - before);
  };
  await expect.poll(moved, { timeout: 15_000 }).toBeGreaterThan(3);
  await page.mouse.move(300, 800); // Not on a track, there it would wait for a click
  await page.waitForTimeout(700);
  expect(await moved()).toBeLessThan(0.5);
  await expect.poll(moved, { timeout: 15_000 }).toBeGreaterThan(3);
});

test("without the building files the page still opens and a line can be cut", async ({ page }) => {
  await page.route(/\/city\//, (r) => r.abort());
  const crashes = await open(page, "pick");
  await page.getByRole("combobox", { name: "Line", exact: true }).selectOption({ label: "Ampang" });
  await page.getByRole("button", { name: "Cut the line" }).click();
  await expect(page.locator("header")).toContainText("is cut");
  expect(crashes).toEqual([]);
});
