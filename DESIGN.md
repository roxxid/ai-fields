# Design notes: is "ai-fields" possible?

Short answer: yes, and the version in this repo works today. This doc is the deep-research
writeup requested alongside the code — what the idea actually requires, the two hard problems
that make naive versions of it bad, how this implementation solves them, what's been verified in
this sandbox (no GPU available), and what still needs a real browser with WebGPU to confirm.

## The idea, restated precisely

You write a field spec in plain English:

> "I need a country field but I only need the country initials, not the full name."

And you get a working form field that:
1. Renders as something sensible (a searchable country combobox, not a raw text box).
2. Normalizes whatever a human types ("United States", "usa", "america") into the value you
   actually want stored (`US`).
3. Validates it, with a useful message when it's wrong.
4. Does all of the above fast enough to feel like a normal HTML input, not like waiting on a
   chatbot.

That last constraint is the whole design problem. Everything else follows from it.

## Why naive versions of this idea are bad

**Naive version 1: call the LLM on every keystroke.** A 0.6B model on WebGPU generates maybe
20-60 tokens/second on decent consumer hardware (see the token counters in
[sdan/qwen-web](https://github.com/sdan/qwen-web), which this project's model-loading code is
adapted from). Waiting even 300ms-1s per keystroke for a "is this a valid country" answer feels
broken compared to a native input. It also burns battery and GPU for something a regex or a
lookup table does in microseconds.

**Naive version 2: ask the LLM to also produce the reference data.** If you ask a small model
"what's the ISO code for every country" or even "what's the code for Ivory Coast," you will get
wrong answers some percentage of the time (Ivory Coast vs. Côte d'Ivoire, Czechia vs. Czech
Republic, North Macedonia vs. Macedonia are exactly the kind of renamed/aliased entries small
models get wrong). Forms are the one place in software where a silently wrong "the model felt
confident" value is unacceptable — it's someone's mailing address or billing currency.

## The two decisions that make this work

### 1. Compile once, run forever (per field)

The AI is only ever consulted **once per distinct field spec**, not once per keystroke. When a
field is created, its plain-English spec is compiled into a small **contract**:

```js
{
  label: "Country",
  kind: "combobox",            // text | select | combobox
  dataset: "country",          // which shipped reference dataset (if any) this maps to
  placeholder: "US",
  pattern: "^[A-Z]{2}$",
  transform: (raw) => /* JS function, not a string, after hydration */,
  validate: (value) => ({ valid, message }),
}
```

That contract is what actually runs on every keystroke — plain JavaScript, no network, no
model. The AI's job is a one-time "compile" step: read the spec, decide the shape, and (for
free-text fields with no fixed dataset) write a couple of lines of glue code. The result is
cached in `localStorage` keyed by a hash of the spec string, so the AI is never asked about the
same field spec twice, even across page loads.

This is also why the library still works instantly, before the ~500MB model has even started
downloading: a **zero-dependency rule-based compiler** ([`fallback-compiler.js`](./packages/core/src/fallback-compiler.js))
produces the exact same contract shape using keyword matching (`"country"`, `"initials"`,
`"email"`, `"currency"`, `"zip"`, `"yes/no"`, …). Every field gets this instantly on creation,
then silently upgrades in place if the AI compile finishes later and produces something better.
If AI is unavailable — no WebGPU, no adapter, offline, whatever — the field just keeps using the
rule-based contract forever. There's no error state a user can see; there's a small "Running on
built-in rules" hint if you look.

### 2. Never let the model recite facts; let it pick a dataset instead

The library ships real, hand-verified reference data for the dataset-shaped fields people
actually ask for: `country` (ISO 3166-1 alpha-2 + common aliases like "USA"/"UK"/"Ivory Coast"),
`us-state`, `currency` (ISO 4217), `month`, `day-of-week` — see
[`datasets.js`](./packages/core/src/datasets.js). Both compilers (fallback and AI) only ever
choose *which* dataset a field maps to; they never generate the dataset's contents. The
transform/validate glue code the AI *does* write is intentionally tiny (one JS expression each),
which is both fast to generate (fewer output tokens = faster) and easy to sandbox: generated
source is passed through `new Function(...)` and wrapped so a bad generation degrades to a
harmless passthrough instead of ever throwing (see [`contract.js`](./packages/core/src/contract.js)
`hydrateContract`).

## Architecture

```
                 ┌────────────────────────────────────────────┐
                 │              FieldAgent (one per field)     │
                 │  1. compileFallback(spec)  → instant contract│
                 │  2. AiClient.compileField(spec) in background│
                 │  3. cache in localStorage by hash(spec)      │
                 │  4. bind contract.transform/validate to the  │
                 │     DOM node; swap <input> → <select> or add │
                 │     a <datalist> when the contract calls for │
                 │     it ("field metamorphosis")               │
                 └───────────────┬──────────────────────────────┘
                                 │ shares one instance across the page
                                 ▼
                 ┌────────────────────────────────────────────┐
                 │  AiClient (singleton per page)               │
                 │  owns one Web Worker + one loaded model      │
                 │  ensureReady() is idempotent / lazy          │
                 └───────────────┬──────────────────────────────┘
                                 │ postMessage
                                 ▼
                 ┌────────────────────────────────────────────┐
                 │  qwen-worker.js (Web Worker)                 │
                 │  transformers.js + onnxruntime-web, WebGPU   │
                 │  model: onnx-community/Qwen3-0.6B-ONNX       │
                 │  (load/generate loop ported from             │
                 │   github.com/sdan/qwen-web)                  │
                 └────────────────────────────────────────────┘

                 ┌────────────────────────────────────────────┐
                 │  FormAgent (one per <form data-ai-form>)     │
                 │  owns a registry of {name → FieldAgent}      │
                 │  .autofill(rawText):                         │
                 │    - one AI call with ALL fields' specs +    │
                 │      the pasted text → {name: rawValue}      │
                 │    - each field's OWN contract.transform runs│
                 │      on whatever value it's handed            │
                 │    - falls back to a naive line/comma         │
                 │      splitter if AI is unavailable            │
                 └────────────────────────────────────────────┘
```

The **form agent** is the second tier the brief asked about: instead of extracting per-field
values with N separate model calls, it makes one shared call — "here are 7 field specs and a
blob of pasted text, map values to names" — and then reuses each field's already-compiled
contract to normalize/validate whatever the extraction produced. This means the extraction model
only needs to be roughly right ("this chunk looks like the currency"); the field's own contract
still does the authoritative normalization and validation, same as if a human had typed it.

## Why the WebGPU part is a near-verbatim port of qwen-web

[`packages/core/worker/qwen-worker.js`](./packages/core/worker/qwen-worker.js) reuses the exact
model id (`onnx-community/Qwen3-0.6B-ONNX`), dtype (`q4f16`), device (`webgpu`), and load sequence
(check adapter → load tokenizer/model with progress callbacks → warm-up generate → ready) from
[sdan/qwen-web](https://github.com/sdan/qwen-web)'s `public/worker.js`. That project was called
out specifically because getting a small LLM to load reliably across the browser/GPU/driver
matrix is the fiddliest, highest-risk part of this whole idea, and that implementation is already
proven to work there. What changed is *only* the prompts and the post-processing: instead of an
open-ended chat loop with streaming tokens, the worker now exposes two request/response tasks —
`compileField` (spec → JSON contract) and `extractForm` (fields + pasted text → value map) — that
run one generation to completion and parse strict JSON out of the result (stripping `<think>`
blocks, extracting the first balanced `{...}`, with the same "fail closed to the fallback" safety
net if parsing fails).

## What's been verified in this sandbox, and what hasn't

This environment has no GPU device (`/dev/dri` doesn't exist) and no display, so real WebGPU
inference could not be exercised here. What *was* verified, in headless Chrome 148 and Node:

- The rule-based compiler and contract hydration/caching logic: 14 unit tests
  (`packages/core/test/*.test.js`, run with `npm test`, jsdom-based, no browser needed).
- End-to-end in a real (headless) browser, via `npm run smoke` / `npm run smoke:react`: typing
  into fields, blur-triggered transforms, the `<select>` metamorphosis for enumerable fields,
  invalid-state styling, and that the console is clean.
- The full "no GPU available" degrade path, for real: headless Chrome does expose the
  `navigator.gpu` API surface, so `requestAdapter()` is actually called; it correctly resolves to
  `null` (no adapter) since there's no `/dev/dri`, and `AiClient` correctly reports status
  `unsupported` and every field falls back to "Running on built-in rules" — without hanging,
  throwing, or leaving any field in a broken state. This is the single most important reliability
  property of the design (works with zero AI infrastructure), and it's now covered by an actual
  test, not just an assumption.

What still needs a real WebGPU-capable browser (Chrome/Edge, real GPU, internet access for the
~500MB model download) to confirm:
- That `compileField`/`extractForm` prompts reliably produce valid JSON from Qwen3-0.6B in
  practice (the JSON extraction in the worker is defensive — strips think-tags, balances braces —
  but prompt reliability against a live model can only really be judged by running it).
- Real load time and tokens/second on target hardware, and whether 350-500 max_new_tokens per
  compile is the right budget.
- Cross-browser WebGPU quirks (Safari 18+, Firefox Nightly) beyond what qwen-web already
  documrents.

If you have a machine with a real GPU and want to sanity-check the AI path: `npm run serve`,
open `demo/vanilla`, click "Enable on-device AI," and watch the per-field status line switch from
"Running on built-in rules" to "AI-tailored field ready" as each compile finishes.

## The vanilla → React "port"

The core engine (`packages/core`) is intentionally DOM-agnostic where it matters:
`compileFallback`, `hydrateContract`, `hashSpec`, `AiClient`, and `datasets.js` never touch the
DOM at all. Only `FieldAgent`/`FormAgent` (vanilla-specific) bind that logic to real elements,
including literally swapping an `<input>` for a `<select>` — which is exactly the kind of direct
DOM surgery you should *not* do underneath React, since React owns the DOM tree and will fight
you over it.

So the React port (`packages/react`) doesn't reuse `FieldAgent` at all. It reuses everything
below it — the compiler, the client, the contract hydration/caching — through a hook,
`useAiField(spec)`, that returns `{ value, onChange, onBlur, contract, status, validation,
datasetPairs }`, and `<AiField>` decides declaratively whether to render an `<input>`, a
`<select>`, or an `<input list="...">` combobox based on `contract.kind`. `<AiForm>` mirrors
`FormAgent`'s `.autofill()` the same way, via a small context that lets fields register
themselves by name. Net result: the compile/transform/validate/caching logic has exactly one
implementation, shared by both UI layers; only the "how do I put this on screen" layer differs,
which is the right amount of porting for a UI library moving between a DOM-first world and React.

## Honest limitations / where this goes next

- **Constrained generation.** Right now JSON reliability comes from prompting + defensive
  parsing, not real grammar-constrained decoding. transformers.js doesn't make that trivial yet;
  worth revisiting if compile failures show up in practice.
- **More datasets.** Language codes, timezones, phone country codes, common unit conversions are
  natural next additions, following the same "ship the data, let AI pick it" rule.
- **Cross-field reasoning.** The form agent currently does one independent extraction pass; it
  doesn't yet reason about relationships ("this state must belong to that country"). That's a
  reasonable v2 for the "form agent talking to field agents" framing in the brief.
- **A real npm package.** `@ai-fields/react` currently depends on `@ai-fields/core` via npm
  workspaces for the demo; publishing both as real packages is straightforward but intentionally
  out of scope until the field/contract API has had more real-world use.
