# Reina OS

**Reina OS** is an AI coding agent in the browser. Describe what you want; Reina OS (Claude) writes the code, runs it in a sandbox in your browser, reads the console errors and fixes them on its own.

- `/` — landing page (icy glassmorphism style)
- `/app/` — the agent workspace: chat on the left, **Preview / Code / Console** on the right (on phones, switch with the Chat / Workspace toggle)

## What it can run

All code runs in the visitor's browser inside a sandboxed iframe, so there is no code-execution server to pay for.

| Runtime | What works |
| --- | --- |
| **React** | One TSX/JSX file, React 18, any npm package imported by name (via esm.sh), Tailwind classes |
| **JavaScript / TS** | One ES module, any npm package by name: Three.js, Vue, D3, GSAP, Chart.js… |
| **HTML** | A full HTML page, any library from a CDN |
| **Python** | Pyodide: numpy, pandas, matplotlib (plots shown automatically), scikit-learn, micropip |

Not possible in the browser: servers (Express, Next.js API routes), databases, `npm install` of native packages. The agent tells you this and builds a browser version instead.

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
- `api/chat.js` — Vercel function: keeps the API key secret, holds the system prompt and the `run_code` tool, streams Claude's reply

## Edit before launch

- Landing stats: change `data-to` on each `.num` element.
- Contact: replace `[YOUR EMAIL]`, `[YOUR DOMAIN]`, `[YOUR DOCS LINK]` and `[YOUR QR]`, and set the social links.
