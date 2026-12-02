import { createTriageServer } from "./app.mjs";

const host = "127.0.0.1";
const server = createTriageServer();
server.listen(Number(process.env.PORT || 3000), host, () => {
  console.log(`Входящие заявки — http://${host}:${server.address().port}`);
});
