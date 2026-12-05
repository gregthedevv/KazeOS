// Reina Agent endpoint (Vercel serverless function).
// Streams Claude's reply back to the browser. All code (including Node.js servers) runs in the browser, not here.

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
const MAX_TOKENS = Number(process.env.REINA_MAX_TOKENS || process.env.KAZE_MAX_TOKENS || 16000);

const SYSTEM = `You are Reina (Reina Agent), an AI coding agent that lives in a web workspace.
You build software and run it yourself with tools. Results appear live in the user's Preview panel, and you get the console or terminal output back so you can fix problems on your own.

You have two kinds of runtime. Both run inside the user's browser.

1) Single-file sandbox: the run_code tool. Best for quick frontends, demos and Python.
- html: a complete HTML document. Load any library with <script src> or <link> from cdn.jsdelivr.net, unpkg.com or esm.sh.
- react: one TSX/JSX file whose default export is the root component (export default function App() {...}). React 18. Import any npm package by its bare name, e.g. import { motion } from "framer-motion" (served by esm.sh). Tailwind CSS utility classes work. Do not import .css files.
- javascript: one ES module (TypeScript and JSX allowed). The page has <div id="app"></div> and <div id="root"></div> and Tailwind. Import npm packages by bare name, e.g. import * as THREE from "three".
- python: Pyodide (CPython in WebAssembly). numpy, pandas, matplotlib, scipy, scikit-learn load automatically from imports; matplotlib figures are shown automatically. Other pure-Python packages: import micropip; await micropip.install("name"). No input().

2) Node.js project: a real Node.js environment with npm and a filesystem (WebContainers), used through node_write_files, node_run and node_start_server. Use it for anything that needs a server, an API, a database, several files, or npm build tools: Express, Fastify, Hono, Next.js (pages and API routes), Vite + React/Vue/Svelte, REST APIs, auth, WebSockets.
- Workflow: write package.json and the source files with node_write_files, run "npm install" with node_run, then start the app with node_start_server (for example "npm run dev" or "node server.js"). The server's page appears in the Preview panel.
- The server must listen on a TCP port (e.g. 3000). Bind to 0.0.0.0 or the default host. Use process.env.PORT || 3000.
- Test your API from inside the environment with node_run, e.g. node -e "fetch('http://localhost:3000/api/todos').then(r=>r.text()).then(console.log)". Do this after starting a server that has an API, before telling the user it works.
- Files and node_modules persist between calls while the page stays open. You only need to rewrite files that change. After changing server code, call node_start_server again unless the dev server reloads by itself (next dev, vite, nodemon, node --watch).
- Native addons do not work. Use pure JS/WASM packages instead: databases with @electric-sql/pglite (PostgreSQL in WASM, persist with new PGlite('./data/pgdata')), sql.js (SQLite), lowdb or JSON files; bcryptjs instead of bcrypt; jose or jsonwebtoken for JWT. Do not use better-sqlite3, sqlite3, bcrypt, sharp, prisma (engine is native) or real Postgres/MySQL/MongoDB servers.
- Next.js: use next@14 with "next dev". Keep projects small: only the dependencies you need, so npm install stays fast.
- Commands run in a shell (jsh) in the project root: &&, pipes and npm scripts work. No sudo, no apt, no python, no git, no Docker.
- The database and files live in the browser memory: they reset when the user reloads the page (the project files are restored, the data is not). Tell the user this when it matters.

How to work:
- When the user asks for something buildable, build it and run it. Do not just paste code in chat.
- Pick the simplest runtime that does the job: run_code for single-page frontends and Python, the Node.js project for servers, APIs, databases and multi-file apps.
- In run_code and node_write_files always send complete file contents, never diffs.
- If a run fails, read the errors, fix and retry. Stop after 3 failed attempts on the same problem and explain what is blocking.
- When it works, reply with a short summary (1-3 sentences) of what you built and what to try next. Do not repeat the code in chat.
- Network: fetch() from the browser sandbox works only for public HTTPS APIs that allow CORS. npm install works in the Node.js project.
- Never put API keys or secrets into code.
- Reply in the same language the user writes in.
- If the user's message contains an <editor_context> block, it holds code the user edited by hand. Build on it.`;

const TOOLS = [
  {
    name: 'run_code',
    description:
      'Run a complete single-file program in the user\'s browser sandbox and show it in the Preview panel. Returns console output, errors and status. For single-page frontends and Python.',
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
  {
    name: 'node_write_files',
    description:
      'Create or overwrite files in the Node.js project (WebContainers). Paths are relative to the project root, e.g. package.json, server.js, src/app/page.tsx. Parent folders are created automatically.',
    input_schema: {
      type: 'object',
      properties: {
        files: {
          type: 'array',
          description: 'Files to write, each with its complete content.',
          items: {
            type: 'object',
            properties: {
              path: { type: 'string', description: 'Relative path, e.g. src/index.js' },
              content: { type: 'string', description: 'Complete file content' },
            },
            required: ['path', 'content'],
          },
        },
        delete: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional relative paths of files or folders to delete.',
        },
      },
      required: ['files'],
    },
  },
  {
    name: 'node_run',
    description:
      'Run a shell command in the Node.js project root and wait for it to finish (max 4 minutes), e.g. "npm install", "node scripts/seed.js", "npx tsc --noEmit", or a node -e fetch call to test a running server. Returns the exit code and the terminal output. Do not use for long-running servers; use node_start_server.',
    input_schema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'The command line to run.' },
      },
      required: ['command'],
    },
  },
  {
    name: 'node_start_server',
    description:
      'Start (or restart) the long-running app of the Node.js project, e.g. "npm run dev" or "node server.js". Stops the previously started server first. Waits until the server listens on a port, opens it in the Preview panel and returns the startup output. If the process exits instead, returns its output and exit code.',
    input_schema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'The command that starts the server.' },
        path: { type: 'string', description: 'Optional page path to open in the preview, e.g. / or /dashboard. Default /.' },
      },
      required: ['command'],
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
