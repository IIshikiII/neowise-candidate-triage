import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { triage } from "./triage.mjs";

const assets = new Map([
  ["/", { type: "text/html", body: await readFile(new URL("./index.html", import.meta.url)) }],
  ["/form.js", { type: "text/javascript", body: await readFile(new URL("./form.js", import.meta.url)) }],
]);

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
      response.writeHead(200, { "Content-Type": asset.type + "; charset=utf-8" });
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
