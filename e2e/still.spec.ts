import { expect, test } from "@playwright/test";

for (const offline of [false, true]) {
  test(offline ? "断网也看得到断口和人柱" : "看得到断口和人柱", async ({ page }) => {
    if (offline) await page.route((url) => url.hostname !== "localhost", (r) => r.abort());
    const crashes: string[] = [];
    page.on("pageerror", (e) => crashes.push(e.message));
    await page.goto("/");
    await expect(page.locator("[data-ready]")).toBeAttached({ timeout: 20_000 });
    await expect(page.locator(".turnback", { hasText: "Lembah Subang" })).toContainText("2,780");
    await expect(page.locator(".turnback", { hasText: "Subang Jaya" })).toContainText("1,848");
    await expect(page.getByText("这一段断了")).toBeInViewport();
    await expect(page.getByText("模拟，不是实时人数")).toBeInViewport();
    expect(crashes).toEqual([]);
  });
}
