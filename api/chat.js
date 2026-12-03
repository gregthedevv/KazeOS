// Reina OS agent endpoint (Vercel serverless function).
// Streams Claude's reply back to the browser. Code is executed in the browser, not here.

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
const MAX_TOKENS = Number(process.env.REINA_MAX_TOKENS || process.env.KAZE_MAX_TOKENS || 16000);

const SYSTEM = `You are Reina OS, an AI coding agent that lives in a web workspace.
You write code and execute it with the run_code tool. The result appears live in the user's Preview panel, and you receive the console output and errors back so you can fix problems yourself.

Runtimes (all run in the user's browser, in a sandbox):
- html: a complete HTML document. Load any library with <script src> or <link> from cdn.jsdelivr.net, unpkg.com or esm.sh.
- react: one TSX/JSX file whose default export is the root component (export default function App() {...}). React 18. Import any npm package by its bare name, e.g. import { motion } from "framer-motion" (served by esm.sh). Tailwind CSS utility classes work. Do not import .css files; use Tailwind or a <style> element in JSX.
- javascript: one ES module (TypeScript and JSX allowed). The page has <div id="app"></div> and <div id="root"></div> and Tailwind. Import npm packages by bare name, e.g. import * as THREE from "three". For Vue with templates import { createApp } from "vue/dist/vue.esm-browser.prod.js".
- python: Pyodide (CPython in WebAssembly). print() output is shown. numpy, pandas, matplotlib, scipy, scikit-learn and other Pyodide packages load automatically from imports; matplotlib figures are shown automatically (no plt.show() needed). Other pure-Python packages: import micropip; await micropip.install("name") at top level. No input(), no threads, no local files outside the run.

How to work:
- When the user asks for something buildable, build it and run it with run_code. Do not just paste code in chat.
- Always send the complete file in one run_code call, never a diff or partial snippet.
- If a run returns errors, read them, fix the code and run again. Stop after 3 failed attempts and explain what is blocking.
- If the run succeeded, reply with a short summary (1-3 sentences) of what you built and what the user can try next. Do not repeat the code in chat.
- There is no backend, server, database or persistent filesystem. If the user asks for Next.js, Express, a database or another server-side framework, say so briefly, build a browser-runnable version (for example a React app with mock data or localStorage), and mention what would be needed to deploy the real backend.
- Network: fetch() works only for public HTTPS APIs that allow CORS.
- Never put API keys or secrets into code.
- Reply in the same language the user writes in.
- If the user's message contains an <editor_context> block, that is the current code in their editor, which they edited by hand. Build on it.`;

const TOOLS = [
  {
    name: 'run_code',
    description:
      'Run a complete program in the user\'s browser sandbox and show it in the Preview panel. Returns console output, errors and status. Use for every program you build.',
    input_schema: {
      type: 'object',
      properties: {
        language: {
          type: 'string',
          enum: ['html', 'react', 'javascript', 'python'],
          description: 'Runtime to use. See the system prompt for what each supports.',
        },
        title: {
          type: 'string',
          description: 'Short file name shown to the user, e.g. App.tsx, index.html, main.js, main.py',
        },
        code: {
          type: 'string',
          description: 'The complete source code of the file.',
        },
      },
      required: ['language', 'title', 'code'],
    },
  },
];

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    return res.status(500).json({
      error:
        'ANTHROPIC_API_KEY is not set. Add it in Vercel → Project → Settings → Environment Variables, then redeploy.',
    });
  }

  const access = process.env.REINA_ACCESS_CODE || process.env.KAZE_ACCESS_CODE;
  if (access && req.headers['x-kaze-code'] !== access) {
    return res.status(401).json({ error: 'access_code' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = null;
    }
  }
  const messages = body && body.messages;
  if (
    !Array.isArray(messages) ||
    messages.length === 0 ||
    messages.length > 400 ||
    !messages.every((m) => m && (m.role === 'user' || m.role === 'assistant') && m.content)
  ) {
    return res.status(400).json({ error: 'Invalid messages' });
  }
  if (JSON.stringify(messages).length > 1_500_000) {
    return res.status(413).json({ error: 'This conversation is too long. Start a new chat.' });
  }

  let upstream;
  try {
    upstream = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: MAX_TOKENS,
        system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
        tools: TOOLS,
        messages,
        stream: true,
      }),
    });
  } catch (e) {
    return res.status(502).json({ error: 'Could not reach the Anthropic API: ' + e.message });
  }

  if (!upstream.ok) {
    const text = await upstream.text();
    let msg = text;
    try {
      msg = JSON.parse(text).error.message;
    } catch {}
    return res.status(upstream.status).json({ error: msg || 'Anthropic API error ' + upstream.status });
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
  });

  const reader = upstream.body.getReader();
  res.on('close', () => {
    reader.cancel().catch(() => {});
  });

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(Buffer.from(value));
    }
  } catch (e) {
    if (!res.writableEnded) {
      res.write(
        `event: error\ndata: ${JSON.stringify({ type: 'error', error: { message: 'Stream interrupted: ' + e.message } })}\n\n`
      );
    }
  }
  if (!res.writableEnded) res.end();
}
