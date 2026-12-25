import { expect, type Page, test } from "@playwright/test";
import { holdAt, openDay } from "./helpers";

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
  test(`8 December: when notices disagree, both stay visible${offline ? " (offline)" : ""}`, async ({ page }) => {
    const crashes = await open(page, "2026-12-08", offline);
    const board = page.getByRole("complementary", { name: "Notices" });
    await goTo(page, "26");
    await expect(heading(page)).toHaveText("10:20, trains turn back at both ends");
    await expect(board.getByText("Time of posting is estimated")).toBeVisible();

    for (const [second, other] of [["29", "10:20"], ["33", "12:34"], ["36", "12:34"]] as const) {
      await goTo(page, second);
      await expect(heading(page)).toHaveText(/official accounts disagree$/);
      const claims = board.getByRole("alert");
      await expect(claims).toContainText("Restored11:06");
      await expect(claims).toContainText(`Still turning back${other}`);
      await expect(claims).toContainText("We do not know which is right");
      await expect(page.locator(".break-label")).toContainText("Cut, or running?");
    }
    await goTo(page, "39");
    await expect(heading(page)).toHaveText("14:12, service restored");
    await expect(board.getByRole("alert")).toHaveCount(0);

    // The bus chapter must say that this is an assumption
    await goTo(page, "57");
    await expect(page.locator(".break-label")).toContainText("Assumed still cut");
    await expect(page.getByRole("complementary", { name: "Dispatch panel" })).toContainText("If that is true, these buses are not needed");
    expect(crashes).toEqual([]);
  });
}

test("12 May: if the number of buses was not found, say it is unknown", async ({ page }) => {
  const crashes = await open(page, "2026-05-12");
  await goTo(page, "44.5");
  await expect(heading(page)).toHaveText("19:34, whole trains emptied");
  await expect(page.getByText("Grey line: Shah Alam, no data that day")).toBeVisible();
  await goTo(page, "60");
  await expect(page.getByText("The notices do not say how many buses ran")).toBeVisible();
  await expect(page.getByText("Unknown how many ran")).toBeVisible();
  expect(crashes).toEqual([]);
});

test("28 May: a break with branches, switching lines and the holiday warning", async ({ page }) => {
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

test("every date and every cut plays by itself, up to the buses", async ({ page }) => {
  await open(page, "pick");
  const slider = page.getByRole("slider", { name: "Timeline" });
  const now = async () => Number(await slider.inputValue());
  for (const [date, first] of [["26 Nov", "An ordinary Thursday"], ["8 Dec", "An ordinary Tuesday"], ["12 May", "An ordinary Tuesday"], ["28 May", "An ordinary Thursday"]] as const) {
    await openDay(page, date); // also while the last one is still playing
    await expect(heading(page)).toHaveText(first);
    await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
    const start = await now();
    expect(start).toBeLessThan(10);
    await expect.poll(now).toBeGreaterThan(start + 1);
  }
  await page.goto("/#pick/KJ14-KJ15");
  await expect(heading(page)).toHaveText("Pasar Seni to KL Sentral is cut");
  await expect.poll(now).toBeGreaterThan(1);
  await slider.fill("46"); // keeps going into the last chapter
  await expect(heading(page)).toHaveText(/waiting at 8:/);
});

test("a new day starts over and keeps the numbers that were changed", async ({ page }) => {
  await open(page, "2026-12-08");
  await holdAt(page, "60");
  const count = page.getByRole("spinbutton", { name: "Buses now" });
  await count.fill("36");
  await openDay(page, "26 Nov");
  await expect(heading(page)).toHaveText("An ordinary Thursday");
  expect(page.url()).toContain("#2026-11-26");
  await openDay(page, "8 Dec");
  await expect(heading(page)).toHaveText("An ordinary Tuesday");
  await holdAt(page, "60");
  await expect(count).toHaveValue("36");
});

test("no Chinese left on screen", async ({ page }) => {
  test.setTimeout(90_000); // walks through six pages
  for (const slug of ["2026-11-26", "2026-12-08", "2026-05-12", "2026-05-28", "pick", "pick/PYL20-PYL21"]) {
    await page.goto(`/#${slug}`);
    await page.reload();
    await page.waitForSelector("[data-ready]");
    const slider = page.getByRole("slider", { name: "Timeline" });
    const last = (await slider.count()) ? Number(await slider.getAttribute("max")) : 0;
    for (let t = 0; t <= last; t += 4) {
      if (last) await slider.fill(String(t));
      const words = await page.evaluate(() => [document.title, document.body.innerText, ...[...document.querySelectorAll("[aria-label], [placeholder], [aria-valuetext]")].flatMap((e) => ["aria-label", "placeholder", "aria-valuetext"].map((a) => e.getAttribute(a) ?? ""))].join("\n"));
      expect(words.match(/.*[\u4e00-\u9fff].*/g), `${slug} at second ${t}`).toBeNull();
    }
    const facts = page.getByRole("tab", { name: "Assumptions & data" });
    if (await facts.count()) {
      await facts.click();
      expect(await page.locator("body").innerText()).not.toMatch(/[\u4e00-\u9fff]/);
    }
  }
});
