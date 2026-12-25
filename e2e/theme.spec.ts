import { expect, type Page, test } from "@playwright/test";
import { holdAt, openDay } from "./helpers";

const theme = (page: Page) => page.locator("html").getAttribute("data-theme");
const toDay = (page: Page) => page.getByRole("button", { name: "Switch to day colours" });

/** How bright the empty left part of the map is, 0 to 255 */
async function brightness(page: Page) {
  const shot = (await page.screenshot({ clip: { x: 6, y: 300, width: 40, height: 200 } })).toString("base64");
  return page.evaluate(async (data) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const pen = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
    pen.drawImage(image, 0, 0);
    const all = pen.getImageData(0, 0, image.width, image.height).data;
    return all.reduce((n, v) => n + v, 0) / all.length;
  }, shot);
}

test("opens at night, switching to day brightens the map, and it is remembered", async ({ page }) => {
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  await page.goto("/#2026-11-26");
  await page.waitForSelector("[data-arrived]");
  await expect(page.getByText("LineBreak KL")).toBeVisible();
  expect(await theme(page)).toBe("night");
  expect(await brightness(page)).toBeLessThan(110);
  await toDay(page).click();
  expect(await theme(page)).toBe("day");
  await expect.poll(() => brightness(page)).toBeGreaterThan(200);
  // Still day after changing the day, reloading and opening the story
  await openDay(page, "8 Dec");
  await expect.poll(() => brightness(page)).toBeGreaterThan(200);
  await page.reload();
  await page.waitForSelector("[data-arrived]");
  await expect.poll(() => brightness(page)).toBeGreaterThan(200);
  await page.getByRole("button", { name: "90-second story" }).click();
  await page.waitForSelector(".talk[data-ready]");
  await page.getByRole("button", { name: "Switch to night colours" }).click();
  await expect.poll(() => brightness(page)).toBeLessThan(110);
  expect(crashes).toEqual([]);
});

test("switching while playing neither stops nor restarts it", async ({ page }) => {
  await page.goto("/#2026-11-26");
  await page.waitForSelector("[data-arrived]");
  const slider = page.getByRole("slider", { name: "Timeline" });
  await holdAt(page, "50");
  await page.getByRole("button", { name: "Play" }).click();
  await toDay(page).click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(50.5);
});

for (const [width, height] of [[1920, 1080], [1366, 768], [1280, 720], [1024, 768], [390, 844]] as const) {
  test(`the top bar fits and the switch can be pressed: ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const slug of ["pick", "2026-11-26"]) {
      await page.goto("about:blank"); // Changing only the end of the URL leaves the old panel mid-change and gives wrong measurements
      await page.goto(`/#${slug}`);
      await page.waitForSelector("[data-arrived]");
      const panel = page.locator(".panel");
      const edge = (await panel.count()) ? (await panel.boundingBox())!.x : width;
      if (width >= 900) await page.getByRole("button", { name: "Past disruptions" }).hover(); // widest when the dates are out
      else await page.getByRole("button", { name: "Past disruptions" }).dispatchEvent("click");
      await page.waitForTimeout(400);
      for (const part of await page.locator(".days > :visible, .dates button").all()) {
        const box = (await part.boundingBox())!;
        expect(box.x + box.width, `${slug}: ${await part.innerText()}`).toBeLessThanOrEqual(edge);
      }
      await page.mouse.move(3, height / 2);
      await page.waitForTimeout(300);
      await page.locator(".theme").click({ trial: true });
    }
  });
}
