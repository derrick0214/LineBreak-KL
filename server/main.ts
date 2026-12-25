/**
 * 正式网站：npm start。放 dist 里的网页，和同一个 AI 接口。
 * key 只从环境变量来，网页拿不到。
 */
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { limiter } from "./limit.ts";
import { handle } from "./plugin.ts";

const ROOT = resolve("dist");
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
};

const allow = limiter({ perVisitor: 30, perDay: 200 });

/** Cloud Run 会把真正的访客地址加在最后面；前面的可以假造，所以不看 */
const visitorOf = (req: IncomingMessage): string => String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1)!.trim() || (req.socket.remoteAddress ?? "");

interface Page {
  plain: Buffer;
  /** 字体已经压过，不用再压 */
  zipped: Buffer | null;
}

/** 读过一次就留着。Cloud Run 不会帮忙压缩，所以自己压。 */
const pages = new Map<string, Promise<Page | null>>();
const squeeze = promisify(gzip);
function pageOf(file: string): Promise<Page | null> {
  let page = pages.get(file);
  if (!page) {
    page = readFile(file).then(
      async (plain) => ({ plain, zipped: /\.(html|js|css|json|svg)$/.test(file) ? await squeeze(plain) : null }),
      () => null,
    );
    pages.set(file, page);
    void page.then((p) => p ?? pages.delete(file)); // 不存在的不留，免得被乱问塞满
  }
  return page;
}

async function serve(req: IncomingMessage, res: ServerResponse): Promise<void> {
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("referrer-policy", "no-referrer");
  res.setHeader("content-security-policy", "frame-ancestors 'none'");
  const path = req.url?.split("?")[0] ?? "/";
  if (path === "/api/health") return void res.setHeader("content-type", "application/json").end('{"ok":true}');
  if (await handle(req, res, undefined, () => allow(visitorOf(req)))) return;
  if (req.method !== "GET" && req.method !== "HEAD") return void res.writeHead(405).end();

  let file: string;
  try {
    file = resolve(ROOT, `.${decodeURIComponent(path === "/" ? "/index.html" : path)}`);
  } catch {
    return void res.writeHead(400).end();
  }
  const page = file.startsWith(ROOT + sep) ? await pageOf(file) : null;
  if (!page) return void res.writeHead(404, { "content-type": TYPES[".html"]! }).end('<!doctype html><meta charset="utf-8"><p>Page not found. <a href="/">Back to LineBreak KL</a>');
  const body = (/\bgzip\b/.test(String(req.headers["accept-encoding"] ?? "")) && page.zipped) || page.plain;
  res.writeHead(200, {
    "content-type": TYPES[extname(file)] ?? "application/octet-stream",
    "content-length": body.length,
    ...(body === page.zipped && { "content-encoding": "gzip" }),
    vary: "accept-encoding",
    // assets 里的文件名带内容的指纹，内容变了名字就变
    "cache-control": path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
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
