// A single shared Web Worker + on-device model for the whole page. Every
// AiField and the AiForm agent talk to this one instance so we only ever
// pay the WebGPU model load cost once, no matter how many fields exist.
//
// The worker itself (worker/qwen-worker.js) is a near-verbatim port of the
// load/generate loop from https://github.com/sdan/qwen-web, which the
// project brief called out as "always works" — same model
// (onnx-community/Qwen3-0.6B-ONNX), same transformers.js + WebGPU pipeline,
// same progressive status events. We only changed *what* we ask the model
// to do: instead of chatting, it compiles a field spec into a small JSON
// contract, or extracts values for many fields at once from pasted text.

const DEFAULT_WORKER_URL = new URL('../worker/qwen-worker.js', import.meta.url);

let singleton = null;

export function getAiClient(options = {}) {
  if (!singleton) singleton = new AiClient(options);
  return singleton;
}

export class AiClient {
  constructor({ workerUrl = DEFAULT_WORKER_URL } = {}) {
    this.workerUrl = workerUrl;
    this.worker = null;
    this.status = 'idle'; // idle | checking | unsupported | loading | ready | error
    this.statusDetail = '';
    this.progress = 0;
    this.listeners = new Set();
    this.pending = new Map();
    this.nextId = 1;
    this._readyPromise = null;
  }

  onStatus(fn) {
    this.listeners.add(fn);
    fn(this.snapshot());
    return () => this.listeners.delete(fn);
  }

  snapshot() {
    return { status: this.status, detail: this.statusDetail, progress: this.progress };
  }

  _emit() {
    const snap = this.snapshot();
    for (const fn of this.listeners) fn(snap);
  }

  _setStatus(status, detail = '', progress = this.progress) {
    this.status = status;
    this.statusDetail = detail;
    this.progress = progress;
    this._emit();
  }

  async isSupported() {
    if (typeof navigator === 'undefined' || !navigator.gpu) return false;
    try {
      const adapter = await navigator.gpu.requestAdapter();
      return !!adapter;
    } catch {
      return false;
    }
  }

  // Lazily boots the worker + model. Safe to call many times; only the
  // first caller actually triggers the load.
  ensureReady() {
    if (this._readyPromise) return this._readyPromise;

    this._readyPromise = (async () => {
      this._setStatus('checking', 'Checking for WebGPU...');
      const supported = await this.isSupported();
      if (!supported) {
        this._setStatus('unsupported', 'WebGPU is not available in this browser.');
        throw new Error('webgpu-unsupported');
      }

      this.worker = new Worker(this.workerUrl, { type: 'module' });
      this.worker.addEventListener('message', (e) => this._onMessage(e.data));
      this.worker.addEventListener('error', (e) => {
        this._setStatus('error', e.message || 'Worker error');
      });

      this._setStatus('loading', 'Loading Qwen3-0.6B-ONNX...', 0);
      this.worker.postMessage({ type: 'load' });

      await new Promise((resolve, reject) => {
        this._resolveReady = resolve;
        this._rejectReady = reject;
      });
    })();

    return this._readyPromise;
  }

  _onMessage(data) {
    switch (data.status) {
      case 'loading':
        this._setStatus('loading', data.data || 'Loading...', this.progress);
        break;
      case 'initiate':
      case 'progress':
        this._setStatus('loading', data.file || 'Loading model...', data.progress || 0);
        break;
      case 'ready':
        this._setStatus('ready', 'Model ready.', 100);
        this._resolveReady?.();
        break;
      case 'error':
        this._setStatus('error', data.data || 'Model failed to load.');
        this._rejectReady?.(new Error(data.data || 'model-error'));
        for (const [, p] of this.pending) p.reject(new Error(data.data || 'model-error'));
        this.pending.clear();
        break;
      case 'result': {
        const p = this.pending.get(data.id);
        if (!p) return;
        this.pending.delete(data.id);
        if (data.ok) p.resolve(data.data);
        else p.reject(new Error(data.error || 'ai-task-failed'));
        break;
      }
      default:
        break;
    }
  }

  async _call(type, payload, { timeoutMs = 30000 } = {}) {
    await this.ensureReady();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('ai-task-timeout'));
      }, timeoutMs);

      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });

      this.worker.postMessage({ type, id, ...payload });
    });
  }

  // Returns the raw JSON contract object (see contract.js#hydrateContract).
  compileField(spec, { datasetNames } = {}) {
    return this._call('compileField', { spec, datasetNames });
  }

  // fields: [{ name, spec }]. Returns { [name]: string } best-effort.
  extractForm(fields, rawText) {
    return this._call('extractForm', { fields, rawText }, { timeoutMs: 45000 });
  }
}
