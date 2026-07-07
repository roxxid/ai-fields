// A Contract is the compiled output for a field spec: everything a
// FieldAgent needs to render, transform, and validate a value. Both the
// fallback compiler and the AI compiler produce the same shape, so a field
// can be silently upgraded from one to the other without the caller
// noticing anything except better behavior.

export function makeContract({
  spec,
  label = 'Field',
  kind = 'text',
  dataset = null,
  options = null,
  placeholder = '',
  pattern = null,
  maxLength = null,
  examples = [],
  transform,
  validate,
  source = 'fallback',
}) {
  return {
    spec,
    label,
    kind, // 'text' | 'select' | 'combobox'
    dataset,
    options,
    placeholder,
    pattern,
    maxLength,
    examples,
    transform: transform || ((raw) => raw),
    validate: validate || (() => ({ valid: true })),
    source, // 'fallback' | 'ai'
  };
}

// AI compiles come back as JSON with `transform`/`validate` as *strings* of
// JS source (a single expression body), e.g. "raw.trim().toUpperCase()".
// We turn those into real functions with `new Function`, inside a try/catch
// so a bad generation can never crash the page, only fail closed to a
// passthrough / always-valid behavior.
export function hydrateContract(json) {
  const safeFn = (source, argName, fallbackFn) => {
    if (!source || typeof source !== 'string') return fallbackFn;
    try {
      // eslint-disable-next-line no-new-func
      const fn = new Function(argName, `"use strict"; ${source}`);
      return (arg) => {
        try {
          return fn(arg);
        } catch {
          return fallbackFn(arg);
        }
      };
    } catch {
      return fallbackFn;
    }
  };

  const transform = safeFn(
    json.transformSource,
    'raw',
    (raw) => String(raw ?? '').trim()
  );

  const validateFn = safeFn(
    json.validateSource,
    'value',
    () => ({ valid: true })
  );

  return makeContract({
    spec: json.spec,
    label: json.label,
    kind: json.kind,
    dataset: json.dataset,
    options: json.options,
    placeholder: json.placeholder,
    pattern: json.pattern,
    maxLength: json.maxLength,
    examples: json.examples,
    transform,
    validate: (value) => {
      const result = validateFn(value);
      if (result && typeof result === 'object' && 'valid' in result) return result;
      return { valid: !!result };
    },
    source: 'ai',
  });
}

// A short, stable identifier for a spec string, used as the cache key so we
// never recompile (or re-prompt the model for) the same field twice.
export async function hashSpec(spec) {
  const text = String(spec || '');
  if (globalThis.crypto?.subtle) {
    const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 24);
  }
  // Fallback for non-secure contexts (e.g. plain http://localhost dev server without subtle crypto).
  let h = 0;
  for (let i = 0; i < text.length; i++) {
    h = (Math.imul(31, h) + text.charCodeAt(i)) | 0;
  }
  return `fnv${(h >>> 0).toString(16)}`;
}
