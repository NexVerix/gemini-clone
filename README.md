# Gemini Clone

This is a small Gemini-powered chat app built with plain HTML, CSS and JavaScript. I made it as a simple place to chat with Gemini, keep conversations organised and try out a few useful chat features.

The app is called **Nex AI** in the interface.

## What it can do

- Start separate conversations and switch between them.
- Save chat history in your browser, so it is still there when you come back on the same device.
- Delete one conversation or clear the whole history.
- Upload or change your profile picture. It appears next to your messages.
- Switch between light and dark themes.
- Stream Gemini's reply as it is generated.
- Stop a reply, regenerate it or copy it.
- Display basic Markdown formatting in responses.

Your profile picture, theme and chat history are stored locally in your browser. They are not linked to an account and won't automatically follow you to another device. The profile picture is only used in the interface; this app does not send it to Gemini.

## How it works

The browser sends chat messages to `/api/chat`. That serverless function makes the request to Google's Gemini API and streams the answer back to the page.

The API key stays on the server. **Don't put your Gemini API key in the HTML or JavaScript files, and don't commit your `.env.local` file.** If a key has been exposed in a public repository, revoke it in Google AI Studio and make a new one.

## Run it on your machine

You'll need **Node.js 20 or newer**, a Gemini API key and the Vercel CLI.

1. Clone the repository and open the project folder.
2. Install the Vercel CLI if you don't already have it:

   ```bash
   npm install -g vercel
   ```

3. Copy the example environment file:

   ```bash
   cp .env.example .env.local
   ```

   On Windows, you can copy `.env.example` to `.env.local` using File Explorer instead.

4. Open `.env.local` and add your key:

   ```env
   GEMINI_API_KEY=your_key_here
   ```

   You can also set `GEMINI_MODEL` there. If you leave it out, the app uses `gemini-3.8-flash`. The fallback model defaults to `gemini-3.5-flash-lite`.

5. Start the local Vercel server:

   ```bash
   vercel dev
   ```

6. Open the local address shown in your terminal.

Opening `index.html` directly is fine for looking at the layout, but chat won't work without the `/api/chat` backend. For the same reason, a static host such as GitHub Pages isn't enough to run the complete app.

## Deploy on Vercel

1. Import this repository into your Vercel account.
2. In the project's **Settings → Environment Variables**, add `GEMINI_API_KEY`.
3. Add `GEMINI_MODEL` only if you want to use a different model.
4. Deploy the project.

Vercel will run `api/chat.js` as the `/api/chat` endpoint. Make sure the environment variables are set for the environments you plan to use.

## Run the checks

The project uses Node's built-in test runner, so there's no separate test framework to install.

```bash
npm run check
npm test
```

## A note about chat history

Chats are saved in your browser's local storage, not in a user account or database. Clearing your browser storage will remove them. If you use a different browser or device, your conversations won't be there. Avoid saving sensitive information in the app.

## Gemini model information

The default model is `gemini-3.8-flash`. You can change it with the `GEMINI_MODEL` environment variable. Check [Google's Gemini model documentation](https://ai.google.dev/gemini-api/docs/models) for current model availability.

---

Made by NexVerix.
