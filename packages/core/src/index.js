export { FieldAgent } from './field-agent.js';
export { FormAgent } from './form-agent.js';
export { getAiClient, AiClient } from './ai-client.js';
export { compileFallback } from './fallback-compiler.js';
export { makeContract, hydrateContract, hashSpec } from './contract.js';
export * as Datasets from './datasets.js';

import { FieldAgent } from './field-agent.js';
import { FormAgent } from './form-agent.js';

// Convenience helpers for the "no build step" script-tag usage: scans the
// whole document (or a given root) and wires everything up.
export function field(el, opts) {
  return new FieldAgent(el, opts);
}

export function form(el, opts) {
  return new FormAgent(el, opts);
}

export function init(root = document, opts = {}) {
  const forms = new Set();
  root.querySelectorAll('[data-ai-form]').forEach((formEl) => forms.add(new FormAgent(formEl, opts)));

  // Any [data-ai-spec] not already covered by a data-ai-form gets its own
  // standalone FieldAgent.
  const claimed = new Set();
  forms.forEach((f) => f.fields.forEach((agent) => claimed.add(agent.el)));
  const loose = [];
  root.querySelectorAll('[data-ai-spec]').forEach((el) => {
    if (!claimed.has(el)) loose.push(new FieldAgent(el, opts));
  });

  return { forms: [...forms], fields: loose };
}
