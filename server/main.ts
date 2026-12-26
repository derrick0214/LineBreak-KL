/**
 * The live site: npm start. Serves the page in dist and the same AI endpoints.
 * The key comes only from an environment variable. The page never gets it.
 */
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, resolve, sep } from "node:path";
import { pipeline } from "node:stream";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { limiter, PER_DAY } from "./limit.ts";
import { handle } from "./plugin.ts";

const ROOT = resolve("dist");
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".mp4": "video/mp4",
  ".pbf": "application/x-protobuf", ".bin": "application/octet-stream",
};

const allow = limiter(PER_DAY);

interface Page {
  plain: Buffer;
  /** Fonts are already compressed */
  zipped: Buffer | null;
}

/** Keep what was read once. Cloud Run does not compress, so do it here. */
const pages = new Map<string, Promise<Page | null>>();
const squeeze = promisify(gzip);
function pageOf(file: string): Promise<Page | null> {
  let page = pages.get(file);
  if (!page) {
    page = readFile(file).then(
      async (plain) => ({ plain, zipped: /\.(html|js|css|json|svg|pbf|bin)$/.test(file) ? await squeeze(plain) : null }),
      () => null,
    );
    pages.set(file, page);
    void page.then((p) => p ?? pages.delete(file)); // Do not keep misses, or random requests would fill the memory
  }
  return page;
}

/** Cloud Run refuses answers above 32 MB if their size is announced. Players ask for the next piece by themselves */
const PIECE = 4_000_000;

/** Players ask for a video piece by piece, and Safari plays nothing without it. Read from the disk each time, videos are too large to keep in memory */
function sendVideo(req: IncomingMessage, res: ServerResponse, file: string, length: number): void {
  const asked = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ""));
  const headers = { "content-type": TYPES[".mp4"]!, "accept-ranges": "bytes", "cache-control": "public, max-age=3600" };
  let [from, to] = [0, length - 1];
  if (asked && (asked[1] || asked[2])) {
    if (asked[1]) [from, to] = [Number(asked[1]), asked[2] ? Math.min(to, Number(asked[2])) : to];
    else from = Math.max(0, length - Number(asked[2]));
    to = Math.min(to, from + PIECE - 1);
    if (from > to) return void res.writeHead(416, { "content-range": `bytes */${length}` }).end();
    res.writeHead(206, { ...headers, "content-range": `bytes ${from}-${to}/${length}`, "content-length": to - from + 1 });
  } else {
    // Someone opened the address of the video itself and wants all of it: send it as a stream, without announcing the size
    res.writeHead(200, headers);
  }
  if (req.method === "HEAD") return void res.end();
  pipeline(createReadStream(file, { start: from, end: to }), res, () => {}); // Also closes the file when the viewer leaves halfway
}

async function serve(req: IncomingMessage, res: ServerResponse): Promise<void> {
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("referrer-policy", "no-referrer");
  res.setHeader("content-security-policy", "frame-ancestors 'none'");
  const path = req.url?.split("?")[0] ?? "/";
  if (path === "/api/health") return void res.setHeader("content-type", "application/json").end('{"ok":true}');
  if (await handle(req, res, undefined, allow)) return;
  if (req.method !== "GET" && req.method !== "HEAD") return void res.writeHead(405).end();

  let file: string;
  try {
    file = resolve(ROOT, `.${decodeURIComponent(path === "/" ? "/index.html" : path)}`);
  } catch {
    return void res.writeHead(400).end();
  }
  if (file.startsWith(ROOT + sep) && extname(file) === ".mp4") {
    const video = await stat(file).catch(() => null);
    if (video?.isFile()) return sendVideo(req, res, file, video.size);
  }
  const page = file.startsWith(ROOT + sep) ? await pageOf(file) : null;
  if (!page) return void res.writeHead(404, { "content-type": TYPES[".html"]! }).end('<!doctype html><meta charset="utf-8"><p>Page not found. <a href="/">Back to LineBreak KL</a>');
  const body = (/\bgzip\b/.test(String(req.headers["accept-encoding"] ?? "")) && page.zipped) || page.plain;
  res.writeHead(200, {
    "content-type": TYPES[extname(file)] ?? "application/octet-stream",
    "content-length": body.length,
    ...(body === page.zipped && { "content-encoding": "gzip" }),
    vary: "accept-encoding",
    // File names in assets contain a fingerprint of the content, so new content has a new name
    // The buildings in city hardly ever change
    "cache-control": path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : path.startsWith("/city/") ? "public, max-age=86400" : "no-cache",
  });
  res.end(req.method === "HEAD" ? undefined : body);
}

const port = Number(process.env.PORT ?? 8080);
const server = createServer((req, res) => {
  serve(req, res).catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
});
server.listen(port, "0.0.0.0", () => console.log(`LineBreak KL: http://localhost:${port}`));
process.on("SIGTERM", () => server.close(() => process.exit(0)));
