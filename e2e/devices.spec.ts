import { devices, expect, type Page, test } from "@playwright/test";

const { defaultBrowserType: _, ...phone } = devices["Pixel 7"];

test.describe("phones", () => {
  test.use(phone);

  for (const width of [390, 360]) {
    test(`the top bar fits, and it talks about fingers, not mice: ${width} wide`, async ({ page }) => {
      await page.setViewportSize({ width, height: 780 });
      await page.goto("/#pick");
      await page.waitForSelector("[data-arrived]");
      // The description waits behind the arrow, so the map gets the screen
      const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
      const about = page.getByText("Tap a track");
      await expect(about).toBeHidden();
      await expect(page.locator(".credit")).toContainText("Student project");
      expect((await box(".words")).height).toBeLessThan(80);
      const arrow = page.getByRole("button", { name: "Description" });
      await arrow.tap();
      await expect(about).toBeVisible();
      await expect(page.locator("header")).toContainText("pinch to zoom");
      await expect(page.getByRole("button", { name: "Data and assumptions" })).toBeVisible();
      await arrow.tap();
      await expect(about).toBeHidden();
      // The name and the demo on the first row, what to look at on the second
      const [name, demo, cut, past] = [await box(".brand"), await box(".to-demo"), await box(".days > button:first-of-type"), await box(".past")];
      expect(demo.x).toBeGreaterThan(name.x + name.width);
      expect(demo.y).toBeLessThan(name.y + name.height);
      for (const below of [cut, past]) expect(below.y).toBeGreaterThanOrEqual(demo.y + demo.height);
      await page.locator(".past-label").tap();
      await page.waitForTimeout(400);
      const dates = await page.locator(".dates button").all();
      expect(dates.length).toBe(4);
      for (const date of dates) {
        const { x, width: wide } = (await date.boundingBox())!;
        expect(x + wide, await date.innerText()).toBeLessThanOrEqual(width);
      }
      expect(await page.locator("body").innerText()).not.toMatch(/click|scroll/i);
      const last = page.getByRole("button", { name: "Switch to day colours" });
      const inside = async () => {
        const box = (await last.boundingBox())!;
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      };
      await inside();
      await page.goto("/#2026-12-08"); // the date in the top bar takes some room too
      await page.waitForSelector("[data-arrived]");
      await inside();
      await page.goto("/#talk");
      await page.waitForSelector(".talk[data-ready]");
      for (const second of ["5", "39", "46", "56", "66", "72", "85"]) {
        await page.getByRole("slider", { name: "Timeline" }).fill(second);
        const at = (selector: string) => page.locator(selector).boundingBox();
        const [title, story, fine] = [(await at(".story h1"))!, (await at(".story"))!, (await at(".fine"))!];
        expect(title.x + title.width, second).toBeLessThanOrEqual(width);
        expect(story.y + story.height, `${second}: words above the small print`).toBeLessThanOrEqual(fine.y + 1);
        const form = second === "46" ? await at(".heard") : null;
        if (form) expect(form.y + form.height, "the form ends above the words").toBeLessThan(title.y);
      }
      await page.getByRole("button", { name: "Exit" }).tap();
      await expect(page.locator("header")).toContainText("Cut any segment");
    });
  }
});

test.describe("dates of past disruptions, by finger", () => {
  test.use(phone);

  for (const says of ["touch", "mouse"]) {
    test(`a tap opens them and a second tap goes there, on a phone whose clicks say "${says}"`, async ({ page }) => {
      await page.addInitScript((kind) => {
        Object.defineProperty(PointerEvent.prototype, "pointerType", { get() { return this.type === "click" ? kind : "touch"; } });
      }, says);
      await page.goto("/#pick");
      await page.waitForSelector("[data-arrived]");
      const label = page.locator(".past-label");
      const date = page.getByRole("button", { name: "12 May", exact: true });
      await label.tap();
      await expect(date).toBeVisible();
      await label.tap();
      await expect(date).toBeHidden();
      await label.tap();
      await date.tap();
      await expect(page).toHaveURL(/#2026-05-12$/);
      await expect(page.locator("h1")).toContainText("12 May");
    });
  }
});

test.describe("without 3D graphics", () => {
  const noGraphics = (page: Page) => page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return /webgl/.test(kind) ? null : (real as (...a: unknown[]) => unknown).call(this, kind, ...rest);
    } as typeof real;
  });

  test("plays the demo video and still shows the numbers and the plan", async ({ page }) => {
    const crashes: string[] = [];
    page.on("pageerror", (e) => crashes.push(e.message));
    await noGraphics(page);
    await page.goto("/#2026-12-08");
    await page.waitForSelector("[data-ready]");
    await expect(page.getByText("This device cannot draw the 3D map.")).toBeVisible();
    const video = page.locator("video");
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => Math.round(v.duration))).toBe(218);
    await video.evaluate((v: HTMLVideoElement) => v.play());
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.3);
    await page.getByRole("button", { name: "Pause" }).click();
    await page.getByRole("slider", { name: "Timeline" }).fill("70");
    await expect(page.locator(".flat tbody tr", { hasText: "Taman Jaya" })).toContainText("2,593");
    const panel = page.getByRole("complementary", { name: "Dispatch panel" });
    await expect(panel).toContainText("16 to 46 buses short");
    await panel.getByRole("spinbutton", { name: "Buses now" }).fill("52");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Nobody (left )?waiting/);

    await page.goto("/#pick"); // cutting works from the list
    await page.getByRole("combobox", { name: "Line", exact: true }).selectOption({ label: "Ampang" });
    await page.getByRole("button", { name: "Cut the line" }).click();
    await expect(page.locator("header")).toContainText("is cut");
    await expect(page.getByRole("button", { name: "90-second story" })).toHaveCount(0);
    await page.goto("/#talk");
    await expect(page.locator(".flat-story video")).toBeVisible();
    await page.getByRole("button", { name: "Exit" }).click();
    await expect(page.locator("header")).toContainText("Cut any segment");
    expect(crashes).toEqual([]);
  });

  test("a graphics card that fails later also ends up there", async ({ page }) => {
    await page.addInitScript(() => {
      const real = HTMLCanvasElement.prototype.getContext;
      let asked = 0;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
        return /webgl/.test(kind) && asked++ > 0 ? null : (real as (...a: unknown[]) => unknown).call(this, kind, ...rest);
      } as typeof real;
    });
    await page.goto("/#2026-11-26");
    await expect(page.getByText("This device cannot draw the 3D map.")).toBeVisible();
    await expect(page.locator("video")).toBeVisible();
  });
});
