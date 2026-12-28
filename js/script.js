const typingForm = document.querySelector(".typing-form");
const typingInput = document.querySelector(".typing-input");
const chatContainer = document.querySelector(".chat-list");
const suggestions = document.querySelectorAll(".suggestion");
const toggleThemeButton = document.querySelector("#theme-toggle-button");
const deleteChatButton = document.querySelector("#delete-chat-button");
const stopButton = document.querySelector("#stop-generation-button");
const regenerateButton = document.querySelector("#regenerate-button");

const STORAGE_KEY = "gemini-chat-messages-v2";
const MAX_HISTORY = 100;
const API_ENDPOINT = "/api/chat";

let messages = loadMessages();
let isGenerating = false;
let activeController = null;

function loadMessages() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    if (!Array.isArray(stored)) return [];
    return stored.filter(item =>
      item && ["user", "model"].includes(item.role) &&
      typeof item.text === "string"
    ).slice(-MAX_HISTORY);
  } catch {
    return [];
  }
}

function saveMessages() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-MAX_HISTORY)));
  } catch (error) {
    console.warn("Chat history could not be saved:", error);
  }
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

// A small, dependency-free Markdown renderer. All source HTML is escaped first.
function renderMarkdown(source) {
  const blocks = [];
  let text = escapeHtml(source).replace(/\r\n?/g, "\n");
  text = text.replace(/```([\w-]*)\n?([\s\S]*?)```/g, (_, lang, code) => {
    const index = blocks.push(`<pre><code class="language-${lang || "text"}">${code.replace(/\n$/, "")}</code></pre>`) - 1;
    return `\n@@CODEBLOCK${index}@@\n`;
  });
  text = text.replace(/^### (.+)$/gm, "<h3>$1</h3>")
    .replace(/^## (.+)$/gm, "<h2>$1</h2>")
    .replace(/^# (.+)$/gm, "<h1>$1</h1>")
    .replace(/^&gt; (.+)$/gm, "<blockquote>$1</blockquote>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  text = text.split(/\n{2,}/).map(part => {
    const trimmed = part.trim();
    if (!trimmed) return "";
    if (/^@@CODEBLOCK\d+@@$/.test(trimmed)) return trimmed;
    if (/^<(h[1-3]|blockquote)>/.test(trimmed)) return trimmed;
    if (/^(\s*[-*] .+(\n|$))+/.test(trimmed)) {
      return "<ul>" + trimmed.split("\n").filter(Boolean).map(line => "<li>" + line.replace(/^\s*[-*] /, "") + "</li>").join("") + "</ul>";
    }
    if (/^\d+\. .+/.test(trimmed)) {
      return "<ol>" + trimmed.split("\n").map(line => "<li>" + line.replace(/^\d+\. /, "") + "</li>").join("") + "</ol>";
    }
    return "<p>" + trimmed.replace(/\n/g, "<br>") + "</p>";
  }).join("");
  return text.replace(/@@CODEBLOCK(\d+)@@/g, (_, index) => blocks[Number(index)]);
}

function renderMessage(message, index) {
  const item = document.createElement("div");
  item.className = `message ${message.role === "user" ? "outgoing" : "incoming"}`;
  const content = document.createElement("div");
  content.className = "message-content";
  const avatar = document.createElement("img");
  avatar.className = "avatar";
  avatar.src = message.role === "user" ? "images/user.jpg" : "images/gemini.svg";
  avatar.alt = message.role === "user" ? "You" : "Gemini";
  const body = document.createElement("div");
  body.className = "text";
  if (message.role === "model") body.innerHTML = renderMarkdown(message.text);
  else body.textContent = message.text;
  content.append(avatar, body);
  item.append(content);

  if (message.role === "model") {
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "icon material-symbols-rounded message-action";
    copy.textContent = "content_copy";
    copy.setAttribute("aria-label", "Copy response");
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(message.text);
        copy.textContent = "done";
        window.setTimeout(() => { copy.textContent = "content_copy"; }, 1200);
      } catch {
        copy.textContent = "error";
        window.setTimeout(() => { copy.textContent = "content_copy"; }, 1200);
      }
    });
    item.append(copy);
  }
  item.dataset.index = String(index);
  return item;
}

function renderChat() {
  chatContainer.replaceChildren(...messages.map(renderMessage));
  document.body.classList.toggle("hide-header", messages.length > 0);
  chatContainer.scrollTop = chatContainer.scrollHeight;
  regenerateButton.disabled = isGenerating || !messages.some(message => message.role === "user");
}

function setGenerating(value) {
  isGenerating = value;
  typingInput.disabled = value;
  document.querySelector("#send-message-button").disabled = value;
  stopButton.hidden = !value;
  regenerateButton.disabled = value || !messages.some(message => message.role === "user");
  typingForm.classList.toggle("generating", value);
}

function appendLoadingMessage() {
  const loading = document.createElement("div");
  loading.className = "message incoming loading";
  loading.id = "active-loading-message";
  const content = document.createElement("div");
  content.className = "message-content";
  const avatar = document.createElement("img");
  avatar.className = "avatar";
  avatar.src = "images/gemini.svg";
  avatar.alt = "Gemini";
  const indicator = document.createElement("div");
  indicator.className = "loading-indicator";
  indicator.setAttribute("aria-label", "Gemini is thinking");
  for (let i = 0; i < 3; i++) {
    const bar = document.createElement("div");
    bar.className = "loading-bar";
    indicator.append(bar);
  }
  content.append(avatar, indicator);
  loading.append(content);
  chatContainer.append(loading);
  chatContainer.scrollTop = chatContainer.scrollHeight;
}

async function requestResponse() {
  let requestError = "";
  let streamedText = "";
  setGenerating(true);
  appendLoadingMessage();
  activeController = new AbortController();
  try {
    const history = messages.slice(-12);
    if (history[0]?.role === "model") history.shift();
    const response = await fetch(API_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: history }),
      signal: activeController.signal
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || `Request failed (${response.status}). Please try again.`);
    }
    if (!response.body) throw new Error("Your browser does not support streamed responses. Please update your browser.");
    const loading = document.querySelector("#active-loading-message");
    const textNode = document.createElement("div");
    textNode.className = "text";
    const body = document.createElement("div");
    body.className = "message-content";
    const avatar = document.createElement("img");
    avatar.className = "avatar";
    avatar.src = "images/gemini.svg";
    avatar.alt = "Gemini";
    body.append(avatar, textNode);
    loading?.replaceChildren(body);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      streamedText += decoder.decode(value, { stream: true });
      textNode.textContent = streamedText;
      chatContainer.scrollTop = chatContainer.scrollHeight;
    }
    streamedText += decoder.decode();
    if (!streamedText.trim()) throw new Error("Gemini returned an empty response. Please try again.");
    messages.push({ role: "model", text: streamedText.trim() });
    messages = messages.slice(-MAX_HISTORY);
    saveMessages();
  } catch (error) {
    if (error.name !== "AbortError") requestError = error.message || "Something went wrong. Please try again.";
  } finally {
    document.querySelector("#active-loading-message")?.remove();
    activeController = null;
    setGenerating(false);
    renderChat();
    if (requestError) {
      const notice = document.createElement("p");
      notice.className = "request-error";
      notice.textContent = requestError;
      chatContainer.append(notice);
    }
    typingInput.focus();
  }
}

function sendMessage(value) {
  const text = value.trim();
  if (!text || isGenerating) return;
  // Replace an unanswered prompt after a failed or stopped request.
  if (messages.at(-1)?.role === "user") messages.pop();
  messages.push({ role: "user", text });
  messages = messages.slice(-MAX_HISTORY);
  saveMessages();
  typingForm.reset();
  renderChat();
  requestResponse();
}

typingForm.addEventListener("submit", event => {
  event.preventDefault();
  sendMessage(typingInput.value);
});

suggestions.forEach(suggestion => {
  const submitSuggestion = () => sendMessage(suggestion.querySelector(".text")?.textContent || "");
  suggestion.addEventListener("click", submitSuggestion);
  suggestion.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      submitSuggestion();
    }
  });
});

stopButton.addEventListener("click", () => activeController?.abort());

regenerateButton.addEventListener("click", () => {
  if (isGenerating) return;
  if (messages.at(-1)?.role === "model") messages.pop();
  if (messages.at(-1)?.role !== "user") return;
  saveMessages();
  renderChat();
  requestResponse();
});

toggleThemeButton.addEventListener("click", () => {
  const light = document.body.classList.toggle("light_mode");
  localStorage.setItem("themeColor", light ? "light_mode" : "dark_mode");
  toggleThemeButton.textContent = light ? "dark_mode" : "light_mode";
  toggleThemeButton.setAttribute("aria-label", light ? "Switch to dark mode" : "Switch to light mode");
});

deleteChatButton.addEventListener("click", () => {
  if (!messages.length || !window.confirm("Delete this chat history?")) return;
  activeController?.abort();
  messages = [];
  saveMessages();
  document.querySelectorAll(".request-error").forEach(item => item.remove());
  renderChat();
});

const lightMode = localStorage.getItem("themeColor") === "light_mode";
document.body.classList.toggle("light_mode", lightMode);
toggleThemeButton.textContent = lightMode ? "dark_mode" : "light_mode";
toggleThemeButton.setAttribute("aria-label", lightMode ? "Switch to dark mode" : "Switch to light mode");
renderChat();
