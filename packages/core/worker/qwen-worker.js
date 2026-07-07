// On-device field compiler, running Qwen3-0.6B fully inside this worker via
// transformers.js + WebGPU. Model loading logic (progress events, dtype,
// warm-up generate) is a deliberate port of the working, battle-tested
// worker from https://github.com/sdan/qwen-web — same model id, same
// load sequence — because that's the part most likely to break across
// browsers, and it's already proven to work there.
//
// What's new here is *what* we generate: instead of open-ended chat, every
// prompt asks the model to return one strict JSON object describing how to
// turn free text into the value a form field should store.

import {
  AutoTokenizer,
  AutoModelForCausalLM,
  InterruptableStoppingCriteria,
} from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.0/+esm';

const MODEL_ID = 'onnx-community/Qwen3-0.6B-ONNX';

class Pipeline {
  static tokenizer = null;
  static model = null;

  static async getInstance(progress_callback = null) {
    this.tokenizer ??= await AutoTokenizer.from_pretrained(MODEL_ID, { progress_callback });
    this.model ??= await AutoModelForCausalLM.from_pretrained(MODEL_ID, {
      dtype: 'q4f16',
      device: 'webgpu',
      progress_callback,
    });
    return [this.tokenizer, this.model];
  }
}

const stoppingCriteria = new InterruptableStoppingCriteria();

function handleProgress(event) {
  if (!event.total) return;
  const file = event.url || MODEL_ID;
  if (event.loaded === 0) {
    self.postMessage({ status: 'initiate', file, progress: 0 });
  } else if (event.loaded < event.total) {
    self.postMessage({ status: 'progress', file, progress: Math.round((event.loaded / event.total) * 100) });
  } else {
    self.postMessage({ status: 'done', file });
  }
}

async function load() {
  self.postMessage({ status: 'loading', data: 'Checking WebGPU support...' });
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error('WebGPU is not supported (no adapter found)');

    self.postMessage({ status: 'loading', data: `Loading ${MODEL_ID}...` });
    const [tokenizer, model] = await Pipeline.getInstance(handleProgress);

    self.postMessage({ status: 'loading', data: 'Compiling shaders and warming up model...' });
    const warmup = tokenizer('a');
    await model.generate({ ...warmup, max_new_tokens: 1 });

    self.postMessage({ status: 'ready' });
  } catch (error) {
    self.postMessage({ status: 'error', data: error?.message || String(error) });
  }
}

// Runs one generation to completion (no streaming needed for structured
// output) and returns the raw decoded text after the prompt.
async function runPrompt(systemPrompt, userPrompt, { maxNewTokens = 400 } = {}) {
  const [tokenizer, model] = await Pipeline.getInstance();
  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
  const inputs = tokenizer.apply_chat_template(messages, {
    add_generation_prompt: true,
    return_dict: true,
  });

  stoppingCriteria.reset();
  const { sequences } = await model.generate({
    ...inputs,
    do_sample: false,
    max_new_tokens: maxNewTokens,
    stopping_criteria: stoppingCriteria,
    return_dict_in_generate: true,
  });

  const decoded = tokenizer.batch_decode(sequences, { skip_special_tokens: true });
  const full = decoded[0] || '';
  // The chat template output includes the prompt; take everything after the
  // last assistant turn marker if present, else the whole decode.
  const marker = full.lastIndexOf('assistant');
  return marker >= 0 ? full.slice(marker) : full;
}

// Strips <think>...</think> reasoning blocks and pulls out the first
// balanced {...} JSON object found anywhere in the text, since small models
// often wrap JSON in prose or code fences despite instructions not to.
function extractJson(text) {
  const withoutThink = text.replace(/<think>[\s\S]*?<\/think>/gi, '');
  const start = withoutThink.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  for (let i = start; i < withoutThink.length; i++) {
    const ch = withoutThink[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        const candidate = withoutThink.slice(start, i + 1);
        try {
          return JSON.parse(candidate);
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

const COMPILE_SYSTEM_PROMPT = `You turn a plain-English description of a form field into a strict JSON "field contract".
Respond with ONLY a single JSON object, no prose, no markdown fences, no <think> tags.

Schema:
{
  "label": string,              // short human label for the field
  "kind": "text" | "select" | "combobox",
  "dataset": "country" | "us-state" | "currency" | "month" | "day-of-week" | null,
  "placeholder": string,
  "pattern": string | null,     // JS regex source the final value must match, or null
  "maxLength": number | null,
  "examples": string[],         // 1-3 example valid values
  "transformSource": string,    // JS expression body using variable "raw" (the user's typed text) that RETURNS the normalized value to store. Must be a single return statement, e.g. "return raw.trim().toUpperCase();"
  "validateSource": string      // JS expression body using variable "value" (the transformed value) that RETURNS {valid: boolean, message?: string}. e.g. "return /^[A-Z]{2}$/.test(value) ? {valid:true} : {valid:false, message:'Use a 2-letter code.'};"
}

Rules:
- If the field is about a well-known finite dataset we ship (country, US state, currency, month, day of week), set "dataset" to that name and let transformSource/validateSource stay simple — do NOT try to enumerate the dataset yourself, the app already has the lookup table and will use it if you leave placeholders/examples reasonable.
- transformSource and validateSource must be plain JS, no imports, no async, no network calls, must not throw.
- Keep it minimal and correct rather than clever.`;

async function compileField({ spec, datasetNames = [] }) {
  const userPrompt = `Field description: "${spec}"\nAvailable dataset names you may reference: ${JSON.stringify(datasetNames)}`;
  const text = await runPrompt(COMPILE_SYSTEM_PROMPT, userPrompt, { maxNewTokens: 350 });
  const json = extractJson(text);
  if (!json) throw new Error('Model did not return valid JSON for this field.');
  json.spec = spec;
  return json;
}

const EXTRACT_SYSTEM_PROMPT = `You fill out a form from a blob of pasted free text.
You will be given a list of fields (name + plain-English description) and a blob of text.
Respond with ONLY a single JSON object mapping each field's "name" to the best raw value found in the text for that field (as a string). If a field has no match, omit its key. No prose, no markdown fences, no <think> tags.`;

async function extractForm({ fields, rawText }) {
  const userPrompt = `Fields:\n${fields.map((f) => `- ${f.name}: ${f.spec}`).join('\n')}\n\nPasted text:\n"""\n${rawText}\n"""`;
  const text = await runPrompt(EXTRACT_SYSTEM_PROMPT, userPrompt, { maxNewTokens: 500 });
  const json = extractJson(text);
  if (!json) throw new Error('Model did not return valid JSON for this form.');
  return json;
}

self.addEventListener('message', async (e) => {
  const { type, id } = e.data;
  try {
    switch (type) {
      case 'load':
        await load();
        break;
      case 'compileField': {
        const data = await compileField(e.data);
        self.postMessage({ status: 'result', id, ok: true, data });
        break;
      }
      case 'extractForm': {
        const data = await extractForm(e.data);
        self.postMessage({ status: 'result', id, ok: true, data });
        break;
      }
      case 'interrupt':
        stoppingCriteria.interrupt();
        break;
      default:
        break;
    }
  } catch (error) {
    self.postMessage({ status: 'result', id, ok: false, error: error?.message || String(error) });
  }
});
