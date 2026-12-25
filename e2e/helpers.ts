import type { Page } from "@playwright/test";

/** The real disruptions are folded into one button: point at it, then pick a date. */
export async function openDay(page: Page, date: string) {
  await page.getByRole("button", { name: "Past disruptions" }).hover();
  await page.getByRole("button", { name: date, exact: true }).click();
}
