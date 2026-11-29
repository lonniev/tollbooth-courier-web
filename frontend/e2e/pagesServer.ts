// dist/ served the way Cloudflare Pages serves it: the files, with the headers
// `_headers` gives `/*`, and `_headers` itself never served. So the e2e tests
// run the real build under its real CSP.

import { readFileSync, existsSync, statSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, normalize } from "node:path";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml",
};

/** The `/*` block of a Pages `_headers` file. */
export function pagesHeaders(text: string): Record<string, string> {
  const headers: Record<string, string> = {};
  let inAll = false;
  for (const line of text.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) { inAll = line.trim() === "/*"; continue; }
    if (!inAll) continue;
    const at = line.indexOf(":");
    headers[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return headers;
}

export async function servePages(root: string): Promise<{ port: number; headers: Record<string, string>; close(): void }> {
  if (!existsSync(join(root, "index.html"))) throw new Error(`No build at ${root}: run \`npm run build\` first.`);
  const headers = pagesHeaders(readFileSync(join(root, "_headers"), "utf8"));
  const server = http.createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname));
    const file = path === "/" ? "/index.html" : path;
    const full = join(root, file);
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    if (file === "/_headers" || !full.startsWith(root) || !existsSync(full) || !statSync(full).isFile()) {
      res.statusCode = 404;
      res.end("Not found");
      return;
    }
    res.setHeader("content-type", TYPES[extname(full)] ?? "application/octet-stream");
    res.end(readFileSync(full));
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  return { port: (server.address() as AddressInfo).port, headers, close: () => server.close() };
}
