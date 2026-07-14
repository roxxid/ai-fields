# AGENTS.md

## Cursor Cloud specific instructions

`ai-fields` is a browser-only JavaScript library (npm workspaces monorepo, ESM, no TypeScript, no build step for the library itself). There is **no backend, database, or daemon**. See `README.md` for the standard commands and `DESIGN.md` for architecture.

### Services and how to run them
All commands run from the repo root. The dev servers are the only long-running processes; start them in the background (e.g. a tmux session) since they don't exit.

| Task | Command | Notes |
|------|---------|-------|
| Unit tests | `npm test` | Runs `vitest` in `@ai-fields/core` under jsdom. No server, browser, or GPU needed. |
| Vanilla demo | `npm run serve` | Serves repo root on port 4173 via `npx serve`; open `http://localhost:4173/demo/vanilla/`. No build step. |
| React demo | `npm run demo:react` | Vite dev server on port 5173. |
| Vanilla e2e smoke | `npm run smoke` | Needs `npm run serve` already running. Uses `puppeteer-core` + system Chrome. |
| React e2e smoke | `npm run smoke:react` | Needs `npm run demo:react` already running. |

There is **no lint step** (no ESLint/Prettier config or `lint` script in the repo).

### Non-obvious gotchas
- The smoke tests default to Chrome at `/usr/local/bin/google-chrome` (already present on the VM). Override with the `CHROME_PATH` env var if Chrome lives elsewhere.
- **WebGPU is unavailable on this VM**, so the optional on-device AI (Qwen3-0.6B via `transformers.js`) never loads. Clicking "Enable on-device AI" shows "unsupported — WebGPU is not available". This is expected: every field silently uses the zero-dependency rule-based fallback compiler. All unit tests and smoke tests exercise this fallback path and pass without a GPU. Don't treat the AI-unsupported banner as a setup failure.
- The demo inputs display grey **placeholder** text (e.g. `US`, `United States`, `USD`) even when empty; a transformed real value renders in bright/white text. Don't confuse placeholders with entered values when testing in the browser.
- Fields with a finite dataset (country, currency, newsletter) compile into a combobox/`<select>`; validation errors like "Enter a recognized country name" or "Max two letters" appear live while typing and clear once the value transforms on blur.
