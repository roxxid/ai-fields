import { FieldAgent } from './field-agent.js';
import { getAiClient } from './ai-client.js';

// Scans a container for [data-ai-spec] elements and wires up a FieldAgent
// for each one. Also exposes `.autofill(rawText)`, the "form agent" that
// reads a single blob of pasted text (an address, a signature block, a
// résumé header, anything) and distributes values across every field in
// one shared AI call, letting each field's own contract do the final
// transform + validation on whatever value it's handed.
export class FormAgent {
  constructor(root, { ai = true, aiClientOptions } = {}) {
    this.root = root;
    this.ai = ai;
    this.aiClientOptions = aiClientOptions;
    this.fields = new Map(); // name -> FieldAgent

    const els = root.querySelectorAll('[data-ai-spec]');
    for (const el of els) {
      const name = el.name || el.id || `field-${this.fields.size}`;
      const agent = new FieldAgent(el, { ai, aiClientOptions });
      this.fields.set(name, agent);
    }
  }

  async autofill(rawText) {
    if (!rawText || !rawText.trim()) return {};

    const fieldList = [...this.fields.entries()].map(([name, agent]) => ({ name, spec: agent.spec }));

    if (this.ai) {
      try {
        const client = getAiClient(this.aiClientOptions);
        const values = await client.extractForm(fieldList, rawText);
        this._applyValues(values);
        return values;
      } catch {
        // Fall through to the heuristic splitter below.
      }
    }

    const values = heuristicSplit(fieldList, rawText);
    this._applyValues(values);
    return values;
  }

  _applyValues(values) {
    for (const [name, agent] of this.fields) {
      const raw = values[name];
      if (raw == null) continue;
      agent.el.value = agent.contract ? agent.contract.transform(raw) : raw;
      agent._runLive();
    }
  }

  destroy() {
    for (const agent of this.fields.values()) agent.destroy();
    this.fields.clear();
  }
}

// A dumb but dependency-free fallback for autofill when AI isn't available:
// splits pasted text into lines/commas/tokens and assigns them to fields in
// declaration order. Good enough for simple "one value per line" pastes.
function heuristicSplit(fieldList, rawText) {
  const tokens = rawText
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const values = {};
  fieldList.forEach((f, i) => {
    if (tokens[i]) values[f.name] = tokens[i];
  });
  return values;
}
