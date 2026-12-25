/**
 * Records the 90-second story as an MP4: npm run record
 *
 * Shoots the offline version frame by frame and then puts it together, so a slow computer never stutters and every recording is the same. No sound, the speaker talks over it.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { pathToFileURL } from "node:url";
import { type Browser, chromium } from "@playwright/test";

const PAGE = "offline/LineBreak-KL.html";
const OUT = "offline/LineBreak-KL-90s.mp4";
/** A smaller copy for the website, shown on devices without 3D graphics */
const SMALL = "public/story.mp4";
const FRAMES = "offline/frames";
const FPS = 30;
const SECONDS = 90;
const SIZE = { width: 1920, height: 1080 };

if (!existsSync(PAGE)) throw new Error("Run npm run offline first");
const total = FPS * SECONDS;
const frameFile = (i: number) => `${FRAMES}/${String(i).padStart(5, "0")}.jpg`;
rmSync(FRAMES, { recursive: true, force: true });
mkdirSync(FRAMES, { recursive: true });
mkdirSync("public", { recursive: true });

/** Shoot frames from up to to */
async function shoot(browser: Browser, from: number, to: number) {
  const page = await browser.newPage({ viewport: SIZE });
  await page.goto(`${pathToFileURL(PAGE).href}#talk`);
  await page.waitForSelector(".talk[data-ready]", { timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  const settled = () => page.waitForFunction(() => document.querySelector<HTMLElement>(".map")?.dataset.settled === "true", null, { timeout: 20_000 });
  const seek = (i: number) =>
    page.evaluate(
      (t) =>
        new Promise<void>((done) => {
          window.dispatchEvent(new CustomEvent("linebreak:seek", { detail: t }));
          requestAnimationFrame(() => requestAnimationFrame(() => done()));
        }),
      i / FPS,
    );
  await seek(from); // Wait for fonts and the base map before the first frame
  await page.waitForTimeout(1500);
  for (let i = from; i < to; i++) {
    await seek(i);
    await settled();
    await page.screenshot({ path: frameFile(i), type: "jpeg", quality: 93 });
  }
  await page.close();
}

const workers = Math.max(1, Math.min(6, Math.floor(cpus().length / 2)));
const started = Date.now();
await Promise.all(
  Array.from({ length: workers }, async (_, w) => {
    const browser = await chromium.launch({ channel: "msedge" });
    await shoot(browser, Math.floor((total * w) / workers), Math.floor((total * (w + 1)) / workers));
    await browser.close();
  }),
);
console.log(`Shot ${total} frames in ${Math.round((Date.now() - started) / 1000)} seconds`);

const browser = await chromium.launch({ channel: "msedge" });
/** Each copy gets its own page, so both can be made at the same time */
const encode = async (out: string, width: number, height: number, bitrate: number) => {
  const page = await browser.newPage();
  await page.route("http://localhost/**", (r) => {
    const name = new URL(r.request().url()).pathname.slice(1);
    if (name === "") return r.fulfill({ contentType: "text/html", body: "<canvas></canvas>" });
    if (name === "mediabunny.js") return r.fulfill({ contentType: "text/javascript", body: readFileSync("node_modules/mediabunny/dist/bundles/mediabunny.mjs") });
    return r.fulfill({ contentType: "image/jpeg", body: readFileSync(frameFile(Number(name))) });
  });
  await page.goto("http://localhost/");
  const saving = page.waitForEvent("download", { timeout: 0 });
  await page.evaluate(
    async ({ total, fps, width, height, bitrate }) => {
      const m = (await import("http://localhost/mediabunny.js" as string)) as typeof import("mediabunny");
      const canvas = Object.assign(document.querySelector("canvas")!, { width, height });
      const pen = canvas.getContext("2d")!;
      const target = new m.BufferTarget();
      const output = new m.Output({ format: new m.Mp4OutputFormat({ fastStart: "in-memory" }), target });
      const video = new m.CanvasSource(canvas, { codec: "avc", bitrate, keyFrameInterval: 2 });
      output.addVideoTrack(video, { frameRate: fps });
      await output.start();
      for (let i = 0; i < total; i++) {
        pen.drawImage(await createImageBitmap(await (await fetch(`/${i}`)).blob()), 0, 0, width, height);
        await video.add(i / fps, 1 / fps);
      }
      await output.finalize();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([target.buffer!], { type: "video/mp4" }));
      link.download = "talk.mp4";
      link.click();
    },
    { total, fps: FPS, width, height, bitrate },
  );
  await (await saving).saveAs(out);
  await page.close();
};
await Promise.all([encode(OUT, SIZE.width, SIZE.height, 6_000_000), encode(SMALL, 1280, 720, 900_000)]);
await browser.close();
rmSync(FRAMES, { recursive: true, force: true });
writeFileSync("offline/README.txt", "Double-click LineBreak-KL.html. It needs no internet.\r\nLineBreak-KL-90s.mp4 is a silent recording of the old 90-second story. Keep it in the same folder: it is shown on computers that cannot draw the 3D map.\r\n");
console.log(`Done: ${SMALL}, ${(readFileSync(SMALL).length / 1e6).toFixed(1)} MB`);
console.log(`Done: ${OUT}, ${(readFileSync(OUT).length / 1e6).toFixed(1)} MB, took ${Math.round((Date.now() - started) / 1000)} seconds`);
