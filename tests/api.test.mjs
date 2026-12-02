import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { startTestServer } from "./http-server.mjs";

describe("POST /api/triage", () => {
  let app;
  before(async () => { app = await startTestServer(); });
  after(() => app?.close());

  async function assertTriage(body, status, expected) {
    const response = await fetch(`${app.baseURL}/api/triage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    assert.equal(response.status, status);
    assert.match(response.headers.get("content-type"), /^application\/json\b/);
    assert.deepEqual(await response.json(), expected);
  }

  for (const [label, body] of [
    ["пустое тело", ""],
    ["битый JSON", '{"text":'],
    ["null", "null"],
    ["массив", "[]"],
    ["строка вместо объекта", '"Когда доставка?"'],
    ["отсутствующее поле", "{}"],
    ["null в поле text", '{"text":null}'],
    ["число в поле text", '{"text":42}'],
    ["объект в поле text", '{"text":{}}'],
    ["пустая строка", '{"text":""}'],
    ["пробельные символы", JSON.stringify({ text: " \t\n\u00a0 " })],
  ]) {
    test(`400 invalid_input — ${label}`, async () => {
      await assertTriage(body, 400, { status: "invalid_input" });
    });
  }

  const draft = "Спасибо за обращение. Уточним детали заявки.";
  for (const [text, topic] of [
    ["Когда доставка?", "delivery"],
    ["Какая цена?", "pricing"],
    ["Как изменить заказ?", "other"],
    ["  Какова стоимость доставки?\n", "pricing"],
  ]) {
    test(`200 ready — ${text.trim()}`, async () => {
      await assertTriage(JSON.stringify({ text }), 200, { status: "ready", topic, draft });
    });
  }

  const manualReview = { status: "manual_review", topic: null, draft: null };
  for (const marker of ["[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
    test(`200 manual_review — ${marker}`, async () => {
      await assertTriage(JSON.stringify({ text: marker }), 200, manualReview);
    });
  }

  test("таймаут прерывает ожидание 1200 мс и даёт 200 manual_review", async () => {
    const start = performance.now();
    await assertTriage(JSON.stringify({ text: "[timeout]" }), 200, manualReview);
    const elapsed = performance.now() - start;
    assert.ok(elapsed >= 240 && elapsed < 1100, `Ответ получен через ${Math.round(elapsed)} мс`);
  });
});
