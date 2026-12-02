import { test as base, expect } from "@playwright/test";
import { startTestServer } from "../http-server.mjs";

const test = base.extend({
  server: [async ({}, use) => {
    const server = await startTestServer();
    try {
      await use(server);
    } finally {
      await server.close();
    }
  }, { scope: "worker" }],
  baseURL: async ({ server }, use) => use(server.baseURL),
});

function form(page) {
  const input = page.getByLabel("Текст заявки");
  const submitButton = page.getByRole("button", { name: "Разобрать заявку" });
  return {
    input, submitButton,
    draft: page.getByLabel("Черновик ответа"),
    copy: page.getByRole("button", { name: "Скопировать" }),
    status: page.locator("#status"),
    topic: page.locator("#topic"),
    copyStatus: page.locator("#copy-status"),
    async submit(text) {
      await input.fill(text);
      await submitButton.click();
    },
  };
}

async function getReady(form) {
  await form.submit("Когда доставка?");
  await expect(form.topic).toHaveText("Доставка");
  await expect(form.draft).toHaveValue("Спасибо за обращение. Уточним детали заявки.");
}

async function checkCopy(page, form, text) {
  await form.draft.fill(text);
  await form.copy.click();
  await expect(form.copyStatus).toContainText(/скопирован/i);
  // Chromium uses the OS line endings for plain text in the native clipboard.
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboard.replaceAll("\r\n", "\n")).toBe(text);
}

// For A only, deliver the whole HTTP reply (or its error) to fetch at once.
// The next frame runs after the form's promise callbacks have consumed it.
function observeNextReply(page) {
  return page.evaluateHandle(() => {
    const fetch = window.fetch;
    let done;
    const rendered = new Promise(resolve => { done = resolve; });
    window.fetch = async (...args) => {
      window.fetch = fetch;
      try {
        const response = await fetch(...args);
        const body = await response.clone().text();
        response.json = async () => JSON.parse(body);
        response.text = async () => body;
        return response;
      } finally {
        requestAnimationFrame(() => done());
      }
    };
    return { rendered };
  });
}

test("копирует исправленный черновик со всеми пробелами и переносами", async ({ page }) => {
  await page.goto("/");
  const ui = form(page);
  await getReady(ui);
  await checkCopy(page, ui, "  Доставка завтра.\n\nСпасибо!  ");
});

test("после сбоя модели можно написать и скопировать ответ вручную", async ({ page }) => {
  await page.goto("/");
  const ui = form(page);
  await getReady(ui);
  await ui.copy.click();
  await expect(ui.copyStatus).toContainText(/скопирован/i);
  const request = "Уточните способ оплаты [bad-json]";
  await ui.submit(request);
  await expect(ui.status).toContainText(/ручн|самостоятельно/i);
  await expect(ui.input).toHaveValue(request);
  await expect(ui.topic).toHaveText("");
  await expect(ui.draft).toHaveValue("");
  await expect(ui.copyStatus).toHaveText("");
  await expect(ui.copy).toBeDisabled();
  await ui.draft.fill("  \n ");
  await expect(ui.copy).toBeDisabled();
  await checkCopy(page, ui, " Ответ менеджера.\nУточню детали.  ");
});

test("пробельная заявка очищает предыдущий результат", async ({ page }) => {
  await page.goto("/");
  const ui = form(page);
  await getReady(ui);
  await ui.submit("  \n ");
  await expect(page.getByText("Введите текст заявки.", { exact: true })).toBeVisible();
  await expect(ui.topic).toHaveText("");
  await expect(ui.draft).toHaveValue("");
  await expect(ui.copy).toBeDisabled();
});

test("при обрыве запроса остаётся редактор для ручного ответа", async ({ page }) => {
  await page.goto("/");
  const ui = form(page);
  await getReady(ui);
  await page.route("**/api/triage", route => route.abort("connectionreset"));
  await ui.submit("Как поменять адрес?");
  await expect(ui.status).toContainText(/не удалось|ошибк|нет связи/i);
  await expect(ui.topic).toHaveText("");
  await expect(ui.draft).toHaveValue("");
  await expect(ui.copy).toBeDisabled();
  await ui.draft.fill("Уточним адрес.");
  await expect(ui.copy).toBeEnabled();
});

test("при запрете записи в буфер текст можно выделить вручную", async ({ page, context, baseURL }) => {
  await context.grantPermissions([], { origin: baseURL });
  await page.goto("/");
  const ui = form(page);
  await getReady(ui);
  const draft = await ui.draft.inputValue();
  await ui.copy.click();
  await expect(ui.copyStatus).toContainText(/вручную|выделите|не удалось/i);
  await ui.draft.focus();
  await ui.draft.press("ControlOrMeta+a");
  expect(await ui.draft.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd))).toBe(draft);
});

test("примеры заполняют поле, а сочетание клавиш запускает разбор", async ({ page }) => {
  await page.goto("/");
  const ui = form(page);
  const examples = page.getByRole("group", { name: "Примеры" });
  let requests = 0;
  page.on("request", request => {
    if (request.method() === "POST" && request.url().endsWith("/api/triage")) requests++;
  });
  await ui.submit("   ");
  await expect(ui.input).toHaveAttribute("aria-invalid", "true");
  await expect(examples).toBeVisible();
  for (const [index, topic] of ["Доставка", "Цены", "Другое"].entries()) {
    await examples.getByRole("button", { name: topic }).click();
    await expect(ui.input).toBeFocused();
    await expect(ui.input).toHaveValue(/\S/);
    expect(requests).toBe(index);
    await ui.input.press("ControlOrMeta+Enter");
    await expect(ui.topic).toHaveText(topic);
    expect(requests).toBe(index + 1);
  }
  await ui.input.fill("Моё обращение");
  await expect(examples).toBeHidden();
  await ui.input.fill("");
  await expect(examples).toBeVisible();
});

test("на телефоне можно перейти к ответу и вернуться из справки с сохранённым текстом", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/");
  const ui = form(page);
  const jump = page.getByRole("link", { name: "К ответу" });
  await expect(jump).toBeHidden();
  await getReady(ui);
  await jump.click();
  await expect(ui.draft).toBeFocused();
  await ui.draft.fill("Уточню время доставки.");
  const help = page.getByRole("button", { name: "Справка", exact: true });
  await help.click();
  const dialog = page.getByRole("dialog", { name: "Как работать с заявкой" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(help).toBeFocused();
  await expect(ui.draft).toHaveValue("Уточню время доставки.");
});

for (const outcome of ["успех", "обрыв соединения"]) {
  test(`поздний результат A (${outcome}) сохраняет правки в B`, async ({ page }) => {
    await page.goto("/");
    const ui = form(page);
    await getReady(ui);

    let hold;
    const heldRoute = new Promise(resolve => { hold = resolve; });
    await page.route("**/api/triage", hold, { times: 1 });
    const nextReply = await observeNextReply(page);
    await ui.submit("Заявка A");
    const routeA = await heldRoute;
    await expect(ui.status).toContainText(/разбираем|ожида|обработ/i);
    await expect(ui.topic).toHaveText("");
    await expect(ui.draft).toHaveValue("");
    await expect(ui.copyStatus).toHaveText("");
    await expect(ui.copy).toBeDisabled();
    await expect(ui.input).toBeEditable();
    await expect(ui.submitButton).toBeEnabled();

    await ui.submit("Заявка B: какая цена?");
    await expect(ui.topic).toHaveText("Цены");
    await expect(ui.status).toContainText(/готов/i);
    const statusB = await ui.status.innerText();
    const edited = "Для вас уточнили цену.\nСпасибо!";
    await ui.draft.fill(edited);

    if (outcome === "успех") {
      await routeA.fulfill({ json: { status: "ready", topic: "other", draft: "Старый ответ A" } });
    } else {
      await routeA.abort("connectionreset");
    }
    await nextReply.evaluate(reply => reply.rendered);
    await nextReply.dispose();
    await expect(ui.topic).toHaveText("Цены");
    await expect(ui.status).toHaveText(statusB);
    await expect(ui.draft).toHaveValue(edited);
    await expect(ui.draft).toBeEditable();
    await expect(ui.copyStatus).toHaveText("");
    await expect(ui.copy).toBeEnabled();
    await expect(ui.submitButton).toBeEnabled();
  });
}
