const form = document.querySelector("form");
const message = document.querySelector("#message");
const messageHint = document.querySelector("#message-hint");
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

function resetCopyFeedback() {
  latestCopy += 1;
  copyStatus.textContent = "";
  copy.disabled = draft.disabled || !draft.value.trim();
}

function showInvalidInput() {
  status.textContent = "";
  message.setAttribute("aria-invalid", "true");
  messageHint.textContent = "Введите текст заявки.";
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
      status.textContent = "Черновик готов.";
    } else if (response.ok && result?.status === "manual_review") {
      status.textContent = "Нужен ручной разбор. Напишите ответ самостоятельно.";
    } else {
      throw new Error("Unexpected triage response");
    }
  } catch {
    if (submission !== latestSubmission) return;
    status.textContent = "Не удалось получить результат. Напишите ответ самостоятельно.";
  }

  draft.disabled = false;
  resetCopyFeedback();
});

draft.addEventListener("input", resetCopyFeedback);

copy.addEventListener("click", async () => {
  const text = draft.value;
  if (copy.disabled || !text.trim()) return;

  const attempt = ++latestCopy;
  copyStatus.textContent = "";

  let feedback;
  try {
    await navigator.clipboard.writeText(text);
    feedback = "Ответ скопирован.";
  } catch {
    feedback = "Не удалось скопировать. Выделите текст черновика и скопируйте вручную.";
  }

  if (attempt === latestCopy) {
    copyStatus.textContent = feedback;
  }
});
