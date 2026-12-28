const MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || "gemini-3.5-flash-lite";
const MAX_MESSAGES = 20;
const MAX_MESSAGE_LENGTH = 12000;
const MAX_TOTAL_LENGTH = 24000;
const REQUEST_TIMEOUT_MS = 25000;
const MAX_OUTPUT_TOKENS = 2048;

function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) return "Send between 1 and 20 conversation messages.";
  let total = 0;
  for (const message of messages) {
    if (!message || !["user", "model"].includes(message.role) || typeof message.text !== "string" || !message.text.trim()) return "Each message must have a valid role and non-empty text.";
    if (message.text.length > MAX_MESSAGE_LENGTH) return "A message is too long (12,000 characters maximum).";
    total += message.text.length;
  }
  if (total > MAX_TOTAL_LENGTH) return "Conversation is too long. Start a new chat or remove older messages.";
  if (messages[0].role !== "user" || messages.at(-1).role !== "user") return "A conversation must start and end with a user message.";
  for (let i = 1; i < messages.length; i++) if (messages[i].role === messages[i - 1].role) return "Conversation roles must alternate between user and model.";
  return null;
}
function extractResponseText(payload) {
  const candidate = payload?.candidates?.[0];
  if (candidate?.finishReason === "SAFETY") throw new Error("Gemini couldn't answer that request because it was blocked by safety settings.");
  const text = candidate?.content?.parts?.filter(part => typeof part.text === "string").map(part => part.text).join("");
  if (!text) throw new Error("Gemini returned no text. Please try rephrasing your prompt.");
  return text;
}
function isTemporaryFailure(status) { return [500, 502, 503, 504].includes(status); }
function friendlyApiError(status, payload) {
  const apiError = payload?.error || {};
  const detail = apiError.message || "";
  const reason = apiError.status || "";
  if (status === 401 || status === 403) return "Gemini rejected the API key. Check GEMINI_API_KEY and ensure the Gemini API is enabled.";
  if (status === 404) return "The configured Gemini model was not found. Check GEMINI_MODEL and GEMINI_FALLBACK_MODEL.";
  if (status === 429) return /quota|billing|limit: 0|free.?tier/i.test(detail + " " + reason) ? "The Gemini API quota for this Google project has been reached. Check Google AI Studio billing and API usage limits." : "Gemini is rate-limiting requests right now. Wait a moment and try again.";
  if (isTemporaryFailure(status)) return "Gemini is temporarily overloaded or unavailable. Please try again shortly.";
  return detail || "The Gemini API request failed. Please try again.";
}
async function handler(req, res) {
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "Method not allowed." }); }
  const origin = req.headers.origin;
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  if (origin && host) {
    try { if (new URL(origin).host !== host) return res.status(403).json({ error: "Cross-origin requests are not allowed." }); }
    catch { return res.status(403).json({ error: "Invalid request origin." }); }
  }
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return res.status(503).json({ error: "The server is missing GEMINI_API_KEY. Add it to deployment environment variables." });
  const messages = req.body?.messages;
  const validationError = validateMessages(messages);
  if (validationError) return res.status(400).json({ error: validationError });
  const contents = messages.map(message => ({ role: message.role, parts: [{ text: message.text }] }));
  const models = [...new Set([MODEL, FALLBACK_MODEL].filter(Boolean))];
  let lastFailure = null;
  try {
    for (const model of models) {
      let upstream;
      try {
        upstream = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({ contents, generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS } }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        });
      } catch (error) {
        if (error.name === "TimeoutError" || error.name === "AbortError") { lastFailure = { timeout: true }; continue; }
        throw error;
      }
      if (!upstream.ok) {
        const payload = await upstream.json().catch(() => ({}));
        lastFailure = { status: upstream.status, payload };
        if (isTemporaryFailure(upstream.status)) continue;
        return res.status(upstream.status === 429 ? 429 : upstream.status >= 500 ? 502 : 400).json({ error: friendlyApiError(upstream.status, payload) });
      }
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("X-Accel-Buffering", "no");
      if (typeof res.flushHeaders === "function") res.flushHeaders();
      const reader = upstream.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const consume = line => {
        if (!line.startsWith("data:")) return;
        const data = line.slice(5).trim();
        if (!data || data === "[DONE]") return;
        let event;
        try { event = JSON.parse(data); } catch { return; }
        const parts = event?.candidates?.[0]?.content?.parts || [];
        for (const part of parts) if (typeof part.text === "string" && part.text) res.write(part.text);
      };
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() || "";
          for (const line of lines) consume(line);
        }
        buffer += decoder.decode();
        if (buffer.trim()) consume(buffer.trim());
        return res.end();
      } catch {
        res.write("\n\n[Response interrupted. Please retry.]");
        return res.end();
      }
    }
    if (lastFailure?.timeout) return res.status(504).json({ error: "Gemini took too long to start responding. Please try again shortly." });
    return res.status(503).json({ error: friendlyApiError(lastFailure?.status || 503, lastFailure?.payload) });
  } catch (error) { return res.status(502).json({ error: error.message || "Unable to reach Gemini right now." }); }
}
module.exports = handler;
module.exports.validateMessages = validateMessages;
module.exports.extractResponseText = extractResponseText;
module.exports.friendlyApiError = friendlyApiError;
module.exports.isTemporaryFailure = isTemporaryFailure;
