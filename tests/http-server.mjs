import { once } from "node:events";
import { promisify } from "node:util";
import { createTriageServer } from "../app.mjs";

export async function startTestServer() {
  const server = createTriageServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    baseURL: `http://127.0.0.1:${server.address().port}`,
    close: promisify(server.close.bind(server)),
  };
}
