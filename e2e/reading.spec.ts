import { expect, type Page, test } from "@playwright/test";

const panel = (page: Page) => page.getByRole("complementary", { name: "Dispatch panel" });
const form = (page: Page) => page.getByRole("form", { name: "Check" });

/** A fake AI, so tests cost nothing */
async function fakeAi(page: Page, reading: unknown, examined = false) {
  const asked: unknown[] = [];
  await page.route("**/api/ai", (r) => r.fulfill({ json: { speech: { ready: reading !== null, examined }, notice: { ready: reading !== null, examined } } }));
  await page.route("**/api/read", async (r) => {
    asked.push(r.request().postDataJSON());
    await r.fulfill({ json: { reading } });
  });
  return asked;
}

async function open(page: Page, hash: string) {
  await page.goto(`/#${hash}`);
  await expect(page.locator("[data-ready]")).toBeAttached({ timeout: 20_000 });
  if (hash === "pick") await page.getByRole("button", { name: "Choose from a list" }).click();
}

test("filling the form from one sentence: nothing changes until it is confirmed", async ({ page }) => {
  const said = "Tinggal 12 bas je sekarang, 3 bas sampai dalam 20 minit, round trip about 50 minutes";
  const asked = await fakeAi(page, {
    now: 9, now_quote: "Tinggal 12 bas", arriving: [{ buses: 3, in_min: 20, quote: "3 bas sampai dalam 20 minit" }],
    duration_min: null, duration_quote: null, round_trip_min: 50, round_trip_quote: "round trip takes 50 minutes", unsure: "Nobody said when it will be fixed.",
  });
  await open(page, "pick/KJ14-KJ15");
  const now = panel(page).getByRole("spinbutton", { name: "Buses now" });
  await panel(page).getByRole("button", { name: "Fill in from one sentence" }).click();
  await expect(panel(page).getByText("The AI has not passed a blind test")).toBeVisible();
  await panel(page).getByLabel("What did the controller say?").fill(said);
  await panel(page).getByRole("button", { name: "Let AI fill the form" }).click();

  await expect(form(page).getByLabel("Buses now")).toHaveValue("9");
  await expect(form(page).getByText("“Tinggal 12 bas”")).toBeVisible();
  await expect(form(page).getByText("“round trip takes 50 minutes” is not in the original")).toBeVisible(); // A wrong quote must be flagged
  await expect(form(page).getByText("The AI is not sure: Nobody said when it will be fixed.")).toBeVisible();
  await expect(form(page).getByLabel("Repair time")).toHaveValue(""); // Unknown stays blank, it is not 0
  await expect(now).toHaveValue("11"); // Not confirmed yet, so still the example number

  await form(page).getByLabel("Buses now").fill("8"); // Changed by a person
  await form(page).getByRole("button", { name: "Confirm and use" }).click();
  await expect(now).toHaveValue("8");
  await expect(panel(page).getByRole("spinbutton", { name: "Later batch 1: buses" })).toHaveValue("3");
  await panel(page).getByRole("tab", { name: "Assumptions & data" }).click();
  await expect(panel(page).getByLabel("Bus round trip")).toHaveValue("50");
  expect(asked).toEqual([{ kind: "speech", text: said }]);
});

test("without AI, the same form is filled in by hand", async ({ page }) => {
  await page.route("**/api/**", (r) => r.abort());
  await open(page, "pick/KJ14-KJ15");
  await panel(page).getByRole("button", { name: "Fill in from one sentence" }).click();
  await expect(panel(page).getByText("AI is not available. Filling it in yourself works the same")).toBeVisible();
  await expect(panel(page).getByRole("button", { name: "Let AI fill the form" })).toHaveCount(0);
  await panel(page).getByRole("button", { name: "Fill it in myself" }).click();
  await form(page).getByLabel("Buses now").fill("12");
  await form(page).getByRole("button", { name: "Add a later batch" }).click();
  await expect(form(page).getByRole("button", { name: "Confirm and use" })).toBeDisabled(); // No arrival time, so it cannot be calculated
  await form(page).getByLabel("Later batch 1: buses").fill("4");
  await form(page).getByLabel("Later batch 1: minutes away").fill("30");
  await form(page).getByRole("button", { name: "Confirm and use" }).click();
  await expect(panel(page).getByText("16 on hand")).toBeVisible();
});

test("pasting a notice: check both turn-back stations, then cut the whole section", async ({ page }) => {
  const notice = "Tren dari Gombak akan berpatah balik di Stesen Lembah Subang.";
  await fakeAi(page, {
    status: "split", status_quote: "berpatah balik", from_gombak: "Lembah Subang", from_gombak_quote: "di Stesen Lembah Subang",
    from_putra: null, from_putra_quote: null, bus: null, bus_quote: null, unsure: null,
  });
  await open(page, "pick");
  await page.getByLabel("Or paste an official notice").fill(notice);
  await page.getByRole("button", { name: "Let AI fill the form" }).click();
  const yes = form(page).getByRole("button", { name: "Confirm and cut" });
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(yes).toBeInViewport({ ratio: 1 }); // No scrolling on a small laptop
  await expect(form(page).getByLabel("Trains from Gombak turn back at")).toHaveValue("Lembah Subang");
  await expect(yes).toBeDisabled(); // The other end was not written, so do not guess
  await form(page).getByLabel("Trains from Putra Heights turn back at").selectOption("Subang Jaya");
  await yes.click();
  await expect(page.locator("header")).toContainText("Lembah Subang to Subang Jaya is cut");
  expect(page.url()).toContain("#pick/KJ25-KJ28");
});

test("the example shows a saved answer at once, says so, and asks no AI", async ({ page }) => {
  await page.route("**/api/**", (r) => r.abort()); // Works offline and without a key too
  await open(page, "pick");
  await page.getByRole("button", { name: "Try an example" }).click();
  await expect(form(page).getByText("Saved answer. The AI read this on 25 December 2026. We wrote the example, it is not an official notice.")).toBeVisible();
  await expect(form(page).getByLabel("Trains from Gombak turn back at")).toHaveValue("Lembah Subang");
  await expect(form(page).getByLabel("Trains from Putra Heights turn back at")).toHaveValue("Subang Jaya");
  await expect(page.getByRole("combobox", { name: "Line", exact: true })).toHaveCount(0); // While checking, no other line can be cut by mistake
  await form(page).getByRole("button", { name: "Confirm and cut" }).click();
  await expect(page.locator("header")).toContainText("Lembah Subang to Subang Jaya is cut");
  // The menu shows the section that is really cut, and has no button until another one is chosen
  const [line, segment] = ["Line", "Segment"].map((name) => page.getByRole("combobox", { name, exact: true }).locator("option:checked"));
  await expect(line!).toHaveText("Kelana Jaya");
  await expect(segment!).toHaveText("Lembah Subang to Subang Jaya");
  await expect(page.getByRole("button", { name: "Cut the line" })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Segment", exact: true }).selectOption({ label: "Pasar Seni to KL Sentral" });
  await page.getByRole("button", { name: "Cut the line" }).click();
  await expect(page.locator("header")).toContainText("Pasar Seni to KL Sentral is cut");
  await page.goBack();
  await expect(segment!).toHaveText("Lembah Subang to Subang Jaya");
  await page.getByRole("button", { name: "Cut a line" }).click(); // Coming back, the menu is there again
  await expect(line!).toHaveText("Choose a line");
});

test("if the notice only says trains are slow, there is no break to cut", async ({ page }) => {
  await fakeAi(page, {
    status: "slow", status_quote: "manual", from_gombak: null, from_gombak_quote: null, from_putra: null, from_putra_quote: null, bus: null, bus_quote: null, unsure: null,
  });
  await open(page, "pick");
  await page.getByLabel("Or paste an official notice").fill("Tren dipandu secara manual");
  await page.getByRole("button", { name: "Let AI fill the form" }).click();
  await expect(form(page).getByText("no shuttle buses are needed")).toBeVisible();
  await expect(form(page).getByRole("button", { name: "Confirm and cut" })).toBeDisabled();
});

test("you can switch to filling it in by hand while the AI is thinking, and its late answer changes nothing", async ({ page }) => {
  await fakeAi(page, {});
  let release = () => {};
  const waiting = new Promise<void>((done) => (release = done));
  await page.route("**/api/read", async (r) => {
    await waiting;
    await r.fulfill({ json: { reading: { now: 99, now_quote: null, arriving: [], duration_min: null, duration_quote: null, round_trip_min: null, round_trip_quote: null, unsure: null } } });
  });
  await open(page, "pick/KJ14-KJ15");
  await panel(page).getByRole("button", { name: "Fill in from one sentence" }).click();
  await panel(page).getByLabel("What did the controller say?").fill("Tinggal 5 bas");
  await panel(page).getByRole("button", { name: "Let AI fill the form" }).click();
  await expect(panel(page).getByText("In a hurry? Fill it in yourself")).toBeVisible();
  await panel(page).getByRole("button", { name: "Fill it in myself" }).click();
  await form(page).getByLabel("Buses now").fill("5");
  const late = page.waitForResponse("**/api/read");
  release();
  await late;
  await page.waitForTimeout(200);
  await expect(form(page).getByLabel("Buses now")).toHaveValue("5");
});
