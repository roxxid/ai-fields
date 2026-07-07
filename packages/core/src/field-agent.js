import { compileFallback } from './fallback-compiler.js';
import { hydrateContract, hashSpec } from './contract.js';
import { getAiClient } from './ai-client.js';
import { DATASETS } from './datasets.js';

function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

const CACHE_PREFIX = 'ai-fields:contract:';

function readCache(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeCache(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Cache is best-effort (private browsing, quota, etc). Not fatal.
  }
}

// One FieldAgent per input. It owns:
//  1. Compiling the plain-English spec into a Contract (instantly via the
//     fallback compiler, then upgraded in the background by the AI worker
//     if available), caching the AI result so repeat visits are instant.
//  2. Applying that contract's transform/validate to the live DOM element,
//     including "metamorphosing" a plain <input> into a <select> or a
//     suggest-as-you-type combobox when the field maps to a known dataset.
export class FieldAgent {
  constructor(el, { spec, ai = true, aiClientOptions, onStatus } = {}) {
    this.el = el;
    this.spec = spec ?? el.dataset.aiSpec ?? '';
    this.ai = ai;
    this.aiClientOptions = aiClientOptions;
    this.onStatus = onStatus;
    this.contract = null;
    this._statusEl = null;
    this._destroyed = false;

    this._onInput = debounce(() => this._runLive(), 300);
    this._onBlur = () => this._commit();
    this.el.addEventListener('input', this._onInput);
    this.el.addEventListener('blur', this._onBlur);

    this._ensureStatusEl();
    this._init();
  }

  destroy() {
    this._destroyed = true;
    this.el.removeEventListener('input', this._onInput);
    this.el.removeEventListener('blur', this._onBlur);
    this._statusEl?.remove();
  }

  async _init() {
    this.applyContract(compileFallback(this.spec));
    if (this.ai) this._upgradeWithAI();
  }

  async _upgradeWithAI() {
    try {
      const cacheKey = CACHE_PREFIX + (await hashSpec(this.spec));
      const cached = readCache(cacheKey);
      if (cached) {
        this.applyContract(hydrateContract(cached));
        return;
      }

      const client = getAiClient(this.aiClientOptions);
      const unsubscribe = client.onStatus((snap) => {
        if (snap.status === 'unsupported' || snap.status === 'error') {
          this._setStatus('fallback', 'Running on built-in rules (no on-device AI available).');
          unsubscribe();
        } else if (snap.status === 'loading') {
          this._setStatus('compiling', `Loading on-device AI... ${snap.progress || 0}%`);
        }
      });

      const json = await client.compileField(this.spec, { datasetNames: Object.keys(DATASETS) });
      unsubscribe();
      if (this._destroyed) return;
      writeCache(cacheKey, json);
      this.applyContract(hydrateContract(json));
    } catch {
      if (this._destroyed) return;
      this._setStatus('fallback', 'Running on built-in rules (AI unavailable for this field).');
    }
  }

  applyContract(contract) {
    this.contract = contract;
    this._renderShape();
    if (this._statusEl) this.el.after(this._statusEl); // keep status pinned right after the field
    if (this.el.value) this._runLive();
    this._setStatus(contract.source === 'ai' ? 'ai' : 'fallback',
      contract.source === 'ai' ? 'AI-tailored field ready.' : 'Ready.');
  }

  // Swaps the element's presentation to match the contract when it's worth
  // it: a fixed dataset becomes a <select>, everything else stays a plain
  // <input> with a datalist of examples/dataset entries for hinting.
  _renderShape() {
    const c = this.contract;
    if (c.placeholder && !this.el.placeholder) this.el.placeholder = c.placeholder;
    // Deliberately do NOT set the native `maxlength` attribute from
    // c.maxLength: that caps what the *transform* is allowed to produce
    // (e.g. "initials" -> 2 letters), not how much raw text a user can type
    // on the way there (e.g. typing a full name to derive those initials).
    // Native maxlength would truncate keystrokes before transform ever runs.
    if (c.pattern && this.el.tagName === 'INPUT') this.el.pattern = c.pattern;

    const dataset = c.dataset && DATASETS[c.dataset] ? DATASETS[c.dataset] : null;
    const pairs = c.options || dataset?.pairs || null;
    if (!pairs) return;

    if (c.kind === 'select') {
      this._ensureSelectElement(pairs);
    } else if (c.kind === 'combobox') {
      this._ensureDatalist(pairs);
    }
  }

  _ensureSelectElement(pairs) {
    if (this.el.tagName === 'SELECT') {
      this._fillOptions(this.el, pairs);
      return;
    }
    const select = document.createElement('select');
    select.name = this.el.name;
    select.id = this.el.id;
    select.className = this.el.className;
    this._fillOptions(select, pairs, true);
    this.el.replaceWith(select);
    select.addEventListener('blur', this._onBlur);
    select.addEventListener('change', () => this._runLive());
    this.el = select;
  }

  _fillOptions(select, pairs, withPlaceholder = false) {
    select.innerHTML = '';
    if (withPlaceholder) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'Select...';
      select.appendChild(opt);
    }
    for (const [value, label] of pairs) {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = label;
      select.appendChild(opt);
    }
  }

  _ensureDatalist(pairs) {
    if (this.el.tagName !== 'INPUT') return;
    let listId = this.el.getAttribute('list');
    let list = listId ? document.getElementById(listId) : null;
    if (!list) {
      listId = `${this.el.id || 'ai-field'}-list`;
      list = document.createElement('datalist');
      list.id = listId;
      this.el.after(list);
      this.el.setAttribute('list', listId);
    }
    list.innerHTML = '';
    for (const [value, label] of pairs) {
      const opt = document.createElement('option');
      opt.value = value;
      opt.label = label;
      list.appendChild(opt);
    }
  }

  _runLive() {
    if (!this.contract) return;
    const { valid, message } = this.contract.validate(this.el.value);
    this.el.setCustomValidity(valid ? '' : (message || 'Invalid value'));
    this.el.classList.toggle('ai-field-invalid', !valid && this.el.value !== '');
    this._setStatus(valid ? (this.contract.source === 'ai' ? 'ai' : 'fallback') : 'invalid', message || '');
  }

  _commit() {
    if (!this.contract) return;
    const transformed = this.contract.transform(this.el.value);
    if (transformed !== this.el.value) this.el.value = transformed;
    this._runLive();
  }

  _ensureStatusEl() {
    this._statusEl = document.createElement('small');
    this._statusEl.className = 'ai-field-status';
    this.el.after(this._statusEl);
  }

  _setStatus(state, message) {
    if (this._statusEl) {
      this._statusEl.dataset.state = state;
      this._statusEl.textContent = message || '';
    }
    this.onStatus?.({ state, message, contract: this.contract });
  }
}
