const MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || "gemini-3.6-flash";
const MAX_MESSAGES = 20;
const MAX_MESSAGE_LENGTH = 12000;
const MAX_TOTAL_LENGTH = 30000;

function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) {
    return "Send between 1 and 20 conversation messages.";
  }
  let total = 0;
  for (const message of messages) {
    if (!message || !["user", "model"].includes(message.role) ||
        typeof message.text !== "string" || !message.text.trim()) {
      return "Each message must have a valid role and non-empty text.";
    }
    if (message.text.length > MAX_MESSAGE_LENGTH) return "A message is too long (12,000 characters maximum).";
    total += message.text.length;
  }
  if (total > MAX_TOTAL_LENGTH) return "Conversation is too long. Start a new chat or remove older messages.";
  if (messages[0].role !== "user" || messages.at(-1).role !== "user") {
    return "A conversation must start and end with a user message.";
  }
  for (let i = 1; i < messages.length; i++) {
    if (messages[i].role === messages[i - 1].role) return "Conversation roles must alternate between user and model.";
  }
  return null;
}

function extractResponseText(payload) {
  const candidate = payload?.candidates?.[0];
  if (candidate?.finishReason === "SAFETY") throw new Error("Gemini couldn't answer that request because it was blocked by safety settings.");
  const text = candidate?.content?.parts
    ?.filter(part => typeof part.text === "string")
    .map(part => part.text)
    .join("");
  if (!text) throw new Error("Gemini returned no text. Please try rephrasing your prompt.");
  return text;
}

async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  const origin = req.headers.origin;
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  if (origin && host) {
    try {
      if (new URL(origin).host !== host) return res.status(403).json({ error: "Cross-origin requests are not allowed." });
    } catch {
      return res.status(403).json({ error: "Invalid request origin." });
    }
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return res.status(503).json({ error: "The server is missing GEMINI_API_KEY. Add it to your deployment environment variables." });

  const messages = req.body?.messages;
  const validationError = validateMessages(messages);
  if (validationError) return res.status(400).json({ error: validationError });

  const contents = messages.map(message => ({
    role: message.role,
    parts: [{ text: message.text }]
  }));

  try {
    const requestModel = async model => fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({ contents, generationConfig: { maxOutputTokens: 4096 } }),
        signal: AbortSignal.timeout(60000)
      }
    );
    let upstream = await requestModel(MODEL);
    // A 503 means the selected model is temporarily overloaded. Retry via a
    // different supported Flash model instead of showing the user a dead end.
    if (upstream.status === 503 && FALLBACK_MODEL && FALLBACK_MODEL !== MODEL) {
      upstream = await requestModel(FALLBACK_MODEL);
    }
    const payload = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const message = payload?.error?.message || "The Gemini API request failed.";
      const status = upstream.status === 429 ? 429 : upstream.status >= 500 ? 502 : 400;
      return res.status(status).json({ error: message });
    }
    return res.status(200).json({ text: extractResponseText(payload) });
  } catch (error) {
    const message = error.name === "TimeoutError"
      ? "Gemini took too long to respond. Please try again."
      : error.message || "Unable to reach Gemini right now.";
    return res.status(502).json({ error: message });
  }
}

module.exports = handler;
module.exports.validateMessages = validateMessages;
module.exports.extractResponseText = extractResponseText;
