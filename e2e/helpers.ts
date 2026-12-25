import { expect, type Page } from "@playwright/test";

/** The real disruptions are folded into one button: point at it, then pick a date. */
export async function openDay(page: Page, date: string) {
  await page.getByRole("button", { name: "Past disruptions" }).hover();
  await page.getByRole("button", { name: date, exact: true }).click();
}

/** A disruption plays by itself. Pause it, then go to a second, so the picture holds still. */
export async function holdAt(page: Page, second: string) {
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
  await page.getByRole("slider", { name: "Timeline" }).fill(second);
}

/** The second with the most people waiting after trains are emptied: real disruptions, and your own cut */
export const PEAK = "44.9";
export const CUT_PEAK = "34.9";
