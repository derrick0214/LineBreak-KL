import { expect, test } from "@playwright/test";
import { openDay } from "./helpers";

test("dates stay folded, slide out to the right on hover, and fold away again", async ({ page }) => {
  await page.goto("/#pick");
  await page.waitForSelector("[data-arrived]");
  const label = page.getByRole("button", { name: "Past disruptions" });
  const date = page.getByRole("button", { name: "28 May", exact: true });
  await expect(date).toBeHidden();
  await label.hover();
  await expect(date).toBeVisible();
  expect((await date.boundingBox())!.x).toBeGreaterThan((await label.boundingBox())!.x + (await label.boundingBox())!.width);
  await date.hover(); // moving from the label to a date keeps them out
  await page.waitForTimeout(400);
  await expect(date).toBeVisible();
  await page.mouse.move(600, 600);
  await expect(date).toBeHidden();
  await openDay(page, "28 May");
  await page.mouse.move(600, 600);
  await expect(date).toBeHidden();
  await expect(label).toContainText("28 May"); // still says which one is on screen
});

test("keyboard opens and closes the dates", async ({ page }) => {
  await page.goto("/#pick");
  await page.waitForSelector("[data-arrived]");
  const date = page.getByRole("button", { name: "8 Dec", exact: true });
  await page.getByRole("button", { name: "Past disruptions" }).focus();
  await page.keyboard.press("Enter");
  await expect(date).toBeVisible();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  expect(page.url()).toContain("#2026-12-08");
  await page.keyboard.press("Escape");
  await expect(date).toBeHidden();
});

test("every button in the top bar grows and lights up under the mouse", async ({ page }) => {
  await page.goto("/#pick");
  await page.waitForSelector("[data-arrived]");
  const past = page.getByRole("button", { name: "Past disruptions" });
  for (const name of ["Cut a line", "Past disruptions", "26 Nov", "28 May", "Watch demo", "Switch to day colours"]) {
    const button = page.getByRole("button", { name, exact: true });
    if (/^\d+ /.test(name)) await past.hover();
    else await page.mouse.move(600, 600);
    await button.hover();
    await expect.poll(() => button.evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).a), name).toBeGreaterThan(1.03);
    expect(await button.evaluate((e) => getComputedStyle(e).boxShadow), name).not.toBe("none");
  }
  await page.getByRole("button", { name: "Choose from a list" }).hover();
  await expect.poll(() => page.locator(".open-panel").evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).a)).toBeGreaterThan(1.03);
});

test("opening the dates does not move the other buttons", async ({ page }) => {
  await page.goto("/#pick");
  await page.waitForSelector("[data-arrived]");
  await expect(page.getByRole("button", { name: "90-second story" })).toHaveCount(0);
  const button = page.getByRole("button", { name: "Switch to day colours" });
  const before = await button.boundingBox();
  await page.getByRole("button", { name: "Past disruptions" }).hover();
  await page.waitForTimeout(400);
  expect(await button.boundingBox()).toEqual(before);
  await page.mouse.move(before!.x + before!.width + 400, 600);
  await expect(page.getByRole("button", { name: "8 Dec", exact: true })).toBeHidden();
});
