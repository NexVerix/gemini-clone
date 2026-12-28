const MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || "gemini-3.5-flash-lite";
const MAX_MESSAGES = 20;
const MAX_MESSAGE_LENGTH = 12000;
const MAX_TOTAL_LENGTH = 30000;
const REQUEST_TIMEOUT_MS = 18000;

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

function isTemporaryFailure(status) {
  return [500, 502, 503, 504].includes(status);
}

function friendlyApiError(status, payload) {
  const apiError = payload?.error || {};
  const detail = apiError.message || "";
  const reason = apiError.status || "";

  if (status === 401 || status === 403) {
    return "Gemini rejected the API key. Check that GEMINI_API_KEY is valid and that the Gemini API is enabled for its Google project.";
  }
  if (status === 404) {
    return "The configured Gemini model was not found. Check GEMINI_MODEL and GEMINI_FALLBACK_MODEL in your deployment settings.";
  }
  if (status === 429) {
    if (/quota|billing|limit: 0|free.?tier/i.test(detail + " " + reason)) {
      return "The Gemini API quota for this Google project has been reached. Check Google AI Studio billing and API usage limits, then try again.";
    }
    return "Gemini is rate-limiting requests right now. Wait a moment and try again.";
  }
  if (isTemporaryFailure(status)) {
    return "Gemini is temporarily overloaded or unavailable. Please wait a short time and try again.";
  }
  if (status === 400) {
    return detail || "Gemini rejected the request. Check the model and request settings.";
  }
  return detail || "The Gemini API request failed. Please try again.";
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

  const requestModel = async model => {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({ contents, generationConfig: { maxOutputTokens: 4096 } }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      }
    );
    const payload = await response.json().catch(() => ({}));
    return { response, payload };
  };

  const models = [...new Set([MODEL, FALLBACK_MODEL].filter(Boolean))];
  let lastFailure = null;

  try {
    for (let index = 0; index < models.length; index++) {
      // Give the fallback one additional attempt if it is also briefly overloaded.
      const attempts = index === 0 ? 1 : 2;
      for (let attempt = 0; attempt < attempts; attempt++) {
        try {
          const { response, payload } = await requestModel(models[index]);
          if (response.ok) {
            return res.status(200).json({ text: extractResponseText(payload) });
          }
          lastFailure = { status: response.status, payload };
          if (!isTemporaryFailure(response.status)) {
            return res.status(response.status === 429 ? 429 : response.status >= 500 ? 502 : 400)
              .json({ error: friendlyApiError(response.status, payload) });
          }
        } catch (error) {
          if (error.name !== "TimeoutError" && error.name !== "AbortError") throw error;
          lastFailure = { timeout: true };
        }
        if (attempt < attempts - 1) {
          await new Promise(resolve => setTimeout(resolve, 500));
        }
      }
    }

    if (lastFailure?.timeout) {
      return res.status(504).json({ error: "Gemini took too long to respond, even after trying the backup model. Please try again shortly." });
    }
    return res.status(503).json({
      error: friendlyApiError(lastFailure?.status || 503, lastFailure?.payload)
    });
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
module.exports.friendlyApiError = friendlyApiError;
module.exports.isTemporaryFailure = isTemporaryFailure;
