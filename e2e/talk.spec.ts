import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { expect, type Page, test } from "@playwright/test";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });

/** Walk through once from the start, check the words of every part, and that nothing breaks */
async function walk(page: Page) {
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  await expect(page.locator(".talk[data-ready]")).toBeAttached({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible(); // Waits for the speaker to press play
  const steps = [
    ["17", "26 November: the track loses power", "No through trains"],
    ["39.9", "9:00, whole trains emptied", "36%"],
    ["48", "Say one sentence. AI fills the form. A person confirms.", ""],
    ["55", "Where to send buses, and how many are missing", "4 to 10 needed"],
    ["67", "8 December: only 6 buses announced", "5,338"],
    ["72", "The peak needs 22 to 52 buses", "With 52"],
    ["85", "About 8,600 fewer trips", "real gate data"],
  ] as const;
  for (const [second, title, body] of steps) {
    await page.getByRole("slider", { name: "Timeline" }).fill(second);
    await expect(heading(page)).toHaveText(title);
    await expect(page.locator(".story")).toContainText(body);
  }
  await expect(page.locator(".fine")).not.toContainText("Simulation"); // The last page is real data
  expect(crashes).toEqual([]);
}

test("the 90-second story works offline", async ({ page }) => {
  await page.route((url) => url.hostname !== "localhost", (r) => r.abort());
  await page.goto("/#talk");
  await walk(page);
});

test("space plays and pauses, arrow keys jump a chapter, Esc leaves", async ({ page }) => {
  await page.goto("/#talk");
  await expect(page.locator(".talk[data-ready]")).toBeAttached({ timeout: 20_000 });
  await page.keyboard.press("ArrowRight");
  await expect(heading(page)).toHaveText("26 November: the track loses power");
  const second = async () => Number(await page.getByRole("slider", { name: "Timeline" }).inputValue());
  await page.keyboard.press("Space");
  await expect.poll(second).toBeGreaterThan(10.5);
  await page.keyboard.press("Space");
  const stopped = await second();
  await page.waitForTimeout(300);
  expect(await second()).toBe(stopped);
  await page.keyboard.press("Escape");
  await expect(heading(page)).toHaveText("Cut any segment");
  expect(page.url()).toContain("#pick");
});

test("opened with the button it starts by itself, and leaving goes straight to KL without another flight", async ({ page }) => {
  await page.goto("/#pick");
  await expect(page.locator("[data-arrived]")).toBeAttached({ timeout: 20_000 });
  await page.getByRole("button", { name: "90-second story" }).click();
  await expect(page.locator(".talk[data-ready]")).toBeAttached({ timeout: 20_000 });
  await expect.poll(async () => Number(await page.getByRole("slider", { name: "Timeline" }).inputValue())).toBeGreaterThan(0.5);
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
  // At 1280 wide every chapter name is written in full
  await page.setViewportSize({ width: 1280, height: 720 });
  expect(await page.locator(".chapters button").evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent))).toEqual([]);
  await page.getByRole("button", { name: "Exit" }).click();
  await expect(heading(page)).toHaveText("Cut any segment");
  await expect(page.locator("[data-arrived]")).toBeAttached({ timeout: 300 });
});

const file = "offline/LineBreak-KL.html";
test("the offline file opens with a double click and never uses the network", async ({ browser }) => {
  test.skip(!existsSync(file), "No offline version yet: npm run offline");
  const context = await browser.newContext({ offline: true });
  const page = await context.newPage();
  const asked: string[] = [];
  page.on("request", (r) => /^https?:/.test(r.url()) && asked.push(r.url()));
  await page.goto(`${pathToFileURL(file).href}#talk`);
  await walk(page);
  await expect.poll(() => page.locator(".map").getAttribute("data-settled")).toBe("true"); // The streets are drawn too
  expect(asked).toEqual([]);
  await context.close();
});
