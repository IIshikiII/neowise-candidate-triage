const form = document.querySelector("#triage-form");
const message = document.querySelector("#message");
const messageHint = document.querySelector("#message-hint");
const examples = document.querySelector(".examples");
const exampleButtons = Array.from(examples.querySelectorAll("button"));
const resultPanel = document.querySelector(".result");
const status = document.querySelector("#status");
const topicRow = document.querySelector("#topic-row");
const topic = document.querySelector("#topic");
const draft = document.querySelector("#draft");
const copy = document.querySelector("#copy");
const copyStatus = document.querySelector("#copy-status");

const topicLabels = new Map([
  ["delivery", "Доставка"],
  ["pricing", "Цены"],
  ["other", "Другое"],
]);

let latestSubmission = 0;
let latestCopy = 0;

function updateExamples() {
  const text = message.value.trim();
  const selected = exampleButtons.find(button => button.dataset.example === text);
  examples.hidden = Boolean(text && !selected);
  for (const button of exampleButtons) {
    if (button === selected) button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
  }
}

for (const button of exampleButtons) {
  button.addEventListener("click", () => {
    message.value = button.dataset.example;
    message.dispatchEvent(new Event("input", { bubbles: true }));
    message.focus();
  });
}

message.addEventListener("keydown", event => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing) {
    event.preventDefault();
    if (!event.repeat) form.requestSubmit();
  }
});

const platform = navigator.userAgentData?.platform ?? navigator.platform;
if (/Mac|iPhone|iPad/.test(platform)) {
  for (const label of document.querySelectorAll("[data-modifier]")) label.textContent = "⌘";
}

const help = document.querySelector("#help");
document.querySelector("#open-help").addEventListener("click", () => help.showModal());
help.addEventListener("click", event => {
  if (event.target === help) help.close();
});

function resetCopyFeedback() {
  latestCopy += 1;
  copyStatus.textContent = "";
  resultPanel.removeAttribute("data-copied");
  copy.disabled = draft.disabled || !draft.value.trim();
}

function showInvalidInput() {
  resultPanel.dataset.state = "idle";
  status.textContent = "";
  message.setAttribute("aria-invalid", "true");
  messageHint.textContent = "Введите текст заявки.";
  updateExamples();
  message.focus();
}

function clearInputError() {
  message.removeAttribute("aria-invalid");
  messageHint.textContent = "";
}

message.addEventListener("input", () => {
  if (message.hasAttribute("aria-invalid") && message.value.trim()) {
    clearInputError();
  }
  updateExamples();
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submission = ++latestSubmission;
  const text = message.value;

  clearInputError();
  topic.textContent = "";
  topicRow.hidden = true;
  draft.value = "";
  draft.disabled = true;
  resetCopyFeedback();

  if (!text.trim()) {
    showInvalidInput();
    return;
  }

  resultPanel.dataset.state = "loading";
  status.textContent = "Разбираем заявку…";

  try {
    const response = await fetch("/api/triage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    const result = await response.json();
    if (submission !== latestSubmission) return;

    if (response.status === 400 && result?.status === "invalid_input") {
      showInvalidInput();
      return;
    }

    if (response.ok && result?.status === "ready" && topicLabels.has(result.topic)
        && typeof result.draft === "string" && result.draft.trim()) {
      topic.textContent = topicLabels.get(result.topic);
      topicRow.hidden = false;
      draft.value = result.draft;
      resultPanel.dataset.state = "ready";
      status.textContent = "Черновик готов.";
    } else if (response.ok && result?.status === "manual_review") {
      resultPanel.dataset.state = "manual";
      status.textContent = "Нужен ручной разбор. Напишите ответ самостоятельно.";
    } else {
      throw new Error("Unexpected triage response");
    }
  } catch {
    if (submission !== latestSubmission) return;
    resultPanel.dataset.state = "error";
    status.textContent = "Не удалось получить результат. Напишите ответ самостоятельно.";
  }

  draft.disabled = false;
  resetCopyFeedback();
});

draft.addEventListener("input", resetCopyFeedback);

copy.addEventListener("click", async () => {
  const text = draft.value;
  if (copy.disabled || !text.trim()) return;

  resetCopyFeedback();
  const attempt = latestCopy;

  let feedback;
  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
    feedback = "Ответ скопирован.";
  } catch {
    feedback = "Не удалось скопировать. Выделите текст черновика и скопируйте вручную.";
  }

  if (attempt === latestCopy) {
    resultPanel.toggleAttribute("data-copied", copied);
    copyStatus.textContent = feedback;
  }
});
