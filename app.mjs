import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { triage } from "./triage.mjs";

const publicFiles = {
  "/": "text/html; charset=utf-8",
  "/form.js": "text/javascript; charset=utf-8",
  "/styles.css": "text/css; charset=utf-8",
  "/assets/paper-flight.webp": "image/webp",
  "/assets/inter-latin.woff2": "font/woff2",
  "/assets/inter-cyrillic.woff2": "font/woff2",
  "/assets/cormorant-italic.woff2": "font/woff2",
  "/assets/icons.woff2": "font/woff2",
};

const assets = new Map(await Promise.all(Object.entries(publicFiles).map(async ([route, type]) => {
  const file = route === "/" ? "index.html" : route.slice(1);
  const body = await readFile(new URL(file, import.meta.url));
  return [route, { type, body }];
})));

function json(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

async function readText(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return "";
  }
  return typeof body?.text === "string" ? body.text.trim() : "";
}

export function createTriageServer() {
  return createServer(async (request, response) => {
    const asset = request.method === "GET" && assets.get(request.url);
    if (asset) {
      response.writeHead(200, { "Content-Type": asset.type });
      response.end(asset.body);
      return;
    }
    if (request.method !== "POST" || request.url !== "/api/triage") {
      return json(response, 404, { status: "not_found" });
    }
    try {
      const text = await readText(request);
      if (!text) return json(response, 400, { status: "invalid_input" });
      return json(response, 200, await triage(text));
    } catch {
      if (!response.destroyed) json(response, 500, { status: "server_error" });
    }
  });
}
