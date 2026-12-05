# Reina Agent

**Reina Agent** is an AI coding agent in the browser. Describe what you want; Reina Agent (Claude) writes the code, runs it in your browser (including Node.js servers, APIs and databases), reads the errors and fixes them on its own.

- `/` — landing page (icy glassmorphism style)
- `/app/` — the agent workspace: chat on the left, **Preview / Code / Console** on the right (on phones, switch with the Chat / Workspace toggle)

## What it can run

Everything runs in the visitor's browser, so there is no code-execution server to pay for.

**Single-file sandbox** (`run_code`, sandboxed iframe)

| Runtime | What works |
| --- | --- |
| **React** | One TSX/JSX file, React 18, any npm package imported by name (via esm.sh), Tailwind classes |
| **JavaScript / TS** | One ES module, any npm package by name: Three.js, Vue, D3, GSAP, Chart.js… |
| **HTML** | A full HTML page, any library from a CDN |
| **Python** | Pyodide: numpy, pandas, matplotlib (plots shown automatically), scikit-learn, micropip |

**Node.js projects** (WebContainers: Node.js + npm inside the browser)

- Servers and APIs: Express, Fastify, Hono, Next.js (pages and API routes), Vite apps, WebSockets
- Databases: PostgreSQL via `@electric-sql/pglite`, SQLite via `sql.js`, lowdb / JSON files
- The agent writes the files, runs `npm install`, starts the server, tests the API itself, and shows the app in Preview (the ↗ button opens it in a new tab)
- In the Code tab you can pick any project file and edit it; Run restarts the server

Limits of the Node.js runtime:
- Works in **Chrome, Edge and Firefox** (desktop and Android). Safari and iPhone are not supported yet; there the agent falls back to the single-file sandbox.
- Native npm addons do not work (`better-sqlite3`, `bcrypt`, `sharp`, Prisma). The agent uses pure JS/WASM alternatives.
- Project files survive a page reload; `node_modules` and database data do not (the agent re-runs `npm install`).
- `vercel.json` sends the `Cross-Origin-Opener-Policy` / `Cross-Origin-Embedder-Policy` headers on `/app`, which WebContainers need. Keep that file.
- WebContainers is made by StackBlitz. It is free for personal use, open source and prototypes; a commercial, for-profit product needs a [commercial license](https://webcontainers.io/enterprise).

## Deploy on Vercel (works from a phone)

1. Go to [vercel.com/new](https://vercel.com/new), import `gregthedevv/KazeOS`. Framework preset: **Other**. No build command.
2. Under **Environment Variables** add:
   - `ANTHROPIC_API_KEY` — your key from [console.anthropic.com](https://console.anthropic.com) (required)
   - `REINA_ACCESS_CODE` — any password (strongly recommended: without it, anyone who finds `/app` uses your API credits)
   - `ANTHROPIC_MODEL` — optional, defaults to `claude-sonnet-5-5`
3. Deploy, then open `https://<your-domain>/app/`.

Changing a variable later needs a **Redeploy** to take effect. If long replies get cut off with a timeout, make sure **Fluid Compute** is enabled in the project settings.

## Files

- `index.html` — landing page
- `app/index.html` — agent workspace (UI, agent loop, sandbox runners)
- `api/chat.js` — Vercel function: keeps the API key secret, holds the system prompt and the tools (`run_code`, `node_write_files`, `node_run`, `node_start_server`), streams Claude's reply
- `vercel.json` — cross-origin isolation headers for `/app` (needed by WebContainers)

## Edit before launch

- Landing stats: change `data-to` on each `.num` element.
