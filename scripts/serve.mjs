import http from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
export function serve(port = 4178) {
  const server = http.createServer(async (req, res) => {
    try {
      const path = resolve(
        root,
        "." +
          decodeURIComponent(
            new URL(req.url, "http://localhost").pathname.replace(
              /^\/$/,
              "/demo/index.html",
            ),
          ),
      );
      if (!path.startsWith(root.endsWith(sep) ? root : root + sep)) {
        res.writeHead(403).end();
        return;
      }
      const body = await readFile(path);
      res
        .writeHead(200, {
          "Content-Type":
            {
              ".html": "text/html",
              ".js": "text/javascript",
              ".css": "text/css",
              ".json": "application/json",
              ".wasm": "application/wasm",
              ".ndjson": "application/x-ndjson",
            }[extname(path)] ?? "application/octet-stream",
          "Cache-Control": "no-store",
        })
        .end(body);
    } catch {
      res.writeHead(404).end("Not found");
    }
  });
  return new Promise((resolve) =>
    server.listen(port, "127.0.0.1", () => resolve(server)),
  );
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await serve();
  console.log("Rill UI: http://127.0.0.1:4178");
}
