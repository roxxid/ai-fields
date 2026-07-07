# ai-fields

Describe a form field in plain English. A tiny on-device AI agent compiles it into a live,
validating HTML field — and a rule-based fallback keeps every field working even with no GPU,
no network, and no model loaded.

```html
<input data-ai-spec="I need a country field but I only need the country initials, not the full name" />
```

Typing "United States" and tabbing away turns that into `US`. Typing "brazil" turns into `BR`.
No backend, no build step required for the vanilla version.

See [`DESIGN.md`](./DESIGN.md) for the full research writeup: why this is possible, the
architecture, what's proven versus what still needs a real WebGPU browser to verify, and where
this goes next (the "form agent" that talks to many "field agents" at once).

## What's in here

```
packages/core     framework-agnostic engine: spec compiler, AI worker client, field/form agents
packages/react    minimal React port: useAiField() hook + <AiField>/<AiForm> components
demo/vanilla      plain HTML/JS demo, no build step, no bundler
demo/react        Vite + React demo using the same engine
scripts/          headless-browser smoke tests (no GPU required)
```

## Quick start

```bash
npm install
npm test          # unit tests for the compiler + field/form agents (jsdom, no GPU needed)
```

### Vanilla demo (no build step)

```bash
npm run serve                     # serves the repo root at http://localhost:4173
open http://localhost:4173/demo/vanilla/
```

Every field works immediately using the built-in rule-based compiler. Click **"Enable on-device
AI"** to boot [Qwen3-0.6B](https://huggingface.co/onnx-community/Qwen3-0.6B-ONNX) via WebGPU in a
worker (needs Chrome/Edge 113+ on a machine with a real GPU, plus a one-time ~500MB model
download). Fields upgrade to AI-tailored contracts in the background without losing state.

### React demo

```bash
npm run demo:react                # starts Vite at http://localhost:5173
```

### Smoke tests (headless Chrome, fallback path only — no GPU required)

```bash
npm run serve &        # in one terminal
npm run smoke           # vanilla demo
npm run demo:react &    # in another terminal
npm run smoke:react     # React demo
```

## The idea in one paragraph

Small on-device LLMs are too slow to run on every keystroke, and they hallucinate factual lookup
tables (country codes, currency codes) if you ask them to recall one from memory. So this library
never does either: the model is asked *once per field* to compile a plain-English spec into a
small JSON "contract" (a label, an input shape, and two short JS functions: `transform` and
`validate`), which then runs at native speed on every keystroke with zero further AI calls. Known
finite datasets (countries, US states, currencies...) are shipped as real data in the library —
the model's job is to *pick* the right dataset and write the glue code around it, not to recite
the dataset from memory. The exact same contract shape is produced by a zero-dependency
rule-based compiler that runs with no AI at all, so every field is instantly usable and silently
upgrades if/when the on-device model finishes loading.
