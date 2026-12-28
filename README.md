# Gemini Clone 🤖

A responsive Gemini-style AI chat application built with HTML, CSS, and vanilla JavaScript. It connects to Google's Gemini API through a serverless backend so the API key stays on the server.

## Features

- Gemini-style responsive chat UI with light/dark themes
- Multi-turn conversation context
- Safe Markdown-formatted AI responses
- Stop generation and regenerate the last response
- Copy responses and locally saved chat history
- Server-side API key handling (the browser never receives your Gemini key)
- Request validation, useful API errors, and automated tests

## Architecture

The frontend calls `/api/chat`. The serverless function in `api/chat.js` calls the Gemini Developer API. The Gemini API key is read only from the server environment.

**Never put a Gemini API key in `js/script.js`, HTML, or any browser-delivered file.** If a key was ever committed to a public repository, revoke it in Google AI Studio and create a new one.

## Run locally

Requirements: Node.js 20 or newer and a Gemini API key.

1. Clone this repository.
2. Install the Vercel CLI: `npm install -g vercel`.
3. Create a local environment file:
   ```bash
   cp .env.example .env.local
   ```
4. Add your key to `.env.local`:
   ```env
   GEMINI_API_KEY=your_key_here
   GEMINI_MODEL=gemini-3.8-flash
   ```
5. Start the local server:
   ```bash
   vercel dev
   ```
6. Open the local URL printed by Vercel.

You can open `index.html` for a static UI preview, but AI requests need the serverless API. **GitHub Pages is static-only and cannot host this secure backend.**

## Deploy to Vercel

1. Import this GitHub repository into Vercel.
2. Add `GEMINI_API_KEY` as an encrypted Environment Variable in Project Settings for the environments you use.
3. Optionally set `GEMINI_MODEL` (defaults to `gemini-3.8-flash`).
4. Deploy. Vercel automatically serves `api/chat.js` at `/api/chat`.

Do not commit `.env.local` or expose the key through a `NEXT_PUBLIC_` or other client-side variable.

## Tests

Run:

```bash
npm run check
npm test
```

Tests use Node's built-in test runner and require no test framework dependencies.

## Chat history and privacy

Chat history is saved in this browser's localStorage and is not synced across devices. Deleting the chat removes the locally saved conversation. Avoid entering sensitive personal information.

## Model

The default model is `gemini-3.8-flash`, configurable through `GEMINI_MODEL`. Check Google's model lifecycle documentation before changing it: https://ai.google.dev/gemini-api/docs/models

---

Built at NexVerix.
