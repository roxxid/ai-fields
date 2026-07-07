// The "always works" compiler. No network call, no model weights, no
// WebGPU required. It reads the plain-English spec with keyword rules and
// produces the exact same Contract shape the AI compiler produces (see
// contract.js). This is what a field runs on the instant it's created, and
// what it falls back to forever if there's no AI available.
//
// It intentionally covers the most common field shapes people ask this
// library for. Anything it doesn't recognize degrades to a trimmed free-text
// field rather than guessing wrong.

import { DATASETS, resolveCountryCode, resolveUsStateCode, resolveCurrencyCode } from './datasets.js';
import { makeContract } from './contract.js';

const has = (spec, ...words) => words.some((w) => spec.includes(w));

export function compileFallback(spec) {
  const s = String(spec || '').toLowerCase();
  const wantsCodeOnly = has(s, 'initial', 'iso', 'abbrev', 'not the full name', 'not full name') || /\bcode\b/.test(s);

  if (has(s, 'country')) {
    return wantsCodeOnly ? countryCodeContract(spec) : countryNameContract(spec);
  }

  if (has(s, 'us state', 'u.s. state', 'state code') || (has(s, 'state') && has(s, 'us', 'united states'))) {
    return usStateContract(spec);
  }

  if (has(s, 'currency')) {
    return currencyContract(spec);
  }

  if (has(s, 'email')) return emailContract(spec);
  if (has(s, 'phone')) return phoneContract(spec);
  if (has(s, 'zip', 'postal')) return zipContract(spec);
  if (has(s, 'url', 'website', 'link')) return urlContract(spec);
  if (has(s, 'yes/no', 'yes or no', 'boolean', 'true/false')) return yesNoContract(spec);

  if (has(s, 'initial')) return initialsContract(spec);
  if (has(s, 'uppercase', 'all caps', 'capital letters')) return caseContract(spec, 'upper');
  if (has(s, 'lowercase')) return caseContract(spec, 'lower');

  if (has(s, 'digits only', 'numbers only', 'numeric only')) return digitsContract(spec);

  const maxLenMatch = s.match(/max(?:imum)?\s*(?:of\s*)?(\d+)\s*char/);
  if (maxLenMatch) return maxLengthContract(spec, parseInt(maxLenMatch[1], 10));

  return genericTextContract(spec);
}

function countryCodeContract(spec) {
  return makeContract({
    spec,
    label: 'Country',
    kind: 'combobox',
    dataset: 'country',
    placeholder: 'US',
    maxLength: 2,
    pattern: '^[A-Z]{2}$',
    examples: ['US', 'GB', 'IN', 'DE'],
    transform: (raw) => {
      const code = resolveCountryCode(raw);
      return code || String(raw || '').trim().toUpperCase().slice(0, 2);
    },
    validate: (value) => {
      const ok = /^[A-Z]{2}$/.test(value) && !!resolveCountryCode(value);
      return ok ? { valid: true } : { valid: false, message: 'Enter a valid 2-letter country code, e.g. US.' };
    },
    source: 'fallback',
  });
}

function countryNameContract(spec) {
  return makeContract({
    spec,
    label: 'Country',
    kind: 'combobox',
    dataset: 'country',
    placeholder: 'United States',
    examples: ['United States', 'Germany', 'India'],
    transform: (raw) => {
      const code = resolveCountryCode(raw);
      const found = DATASETS.country.pairs.find(([c]) => c === code);
      return found ? found[1] : String(raw || '').trim();
    },
    validate: (value) => {
      const ok = !!resolveCountryCode(value);
      return ok ? { valid: true } : { valid: false, message: 'Enter a recognized country name.' };
    },
    source: 'fallback',
  });
}

function usStateContract(spec) {
  const wantsCodeOnly = spec.toLowerCase().includes('code') || spec.toLowerCase().includes('abbrev');
  return makeContract({
    spec,
    label: 'State',
    kind: 'combobox',
    dataset: 'us-state',
    placeholder: wantsCodeOnly ? 'CA' : 'California',
    maxLength: wantsCodeOnly ? 2 : null,
    examples: wantsCodeOnly ? ['CA', 'NY', 'TX'] : ['California', 'New York', 'Texas'],
    transform: (raw) => {
      const code = resolveUsStateCode(raw);
      if (!code) return String(raw || '').trim();
      if (wantsCodeOnly) return code;
      const found = DATASETS['us-state'].pairs.find(([c]) => c === code);
      return found ? found[1] : code;
    },
    validate: (value) => {
      const ok = !!resolveUsStateCode(value);
      return ok ? { valid: true } : { valid: false, message: 'Enter a valid US state.' };
    },
    source: 'fallback',
  });
}

function currencyContract(spec) {
  return makeContract({
    spec,
    label: 'Currency',
    kind: 'combobox',
    dataset: 'currency',
    placeholder: 'USD',
    maxLength: 3,
    pattern: '^[A-Z]{3}$',
    examples: ['USD', 'EUR', 'GBP'],
    transform: (raw) => {
      const code = resolveCurrencyCode(raw);
      return code || String(raw || '').trim().toUpperCase().slice(0, 3);
    },
    validate: (value) => {
      const ok = /^[A-Z]{3}$/.test(value) && !!resolveCurrencyCode(value);
      return ok ? { valid: true } : { valid: false, message: 'Enter a valid 3-letter currency code, e.g. USD.' };
    },
    source: 'fallback',
  });
}

function emailContract(spec) {
  const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return makeContract({
    spec, label: 'Email', kind: 'text', placeholder: 'name@example.com',
    pattern: re.source, examples: ['name@example.com'],
    transform: (raw) => String(raw || '').trim().toLowerCase(),
    validate: (value) => (re.test(value) ? { valid: true } : { valid: false, message: 'Enter a valid email address.' }),
    source: 'fallback',
  });
}

function phoneContract(spec) {
  return makeContract({
    spec, label: 'Phone', kind: 'text', placeholder: '(555) 123-4567',
    examples: ['(555) 123-4567'],
    transform: (raw) => String(raw || '').replace(/[^\d+]/g, ''),
    validate: (value) => (value.replace(/\D/g, '').length >= 7 ? { valid: true } : { valid: false, message: 'Enter a valid phone number.' }),
    source: 'fallback',
  });
}

function zipContract(spec) {
  const re = /^\d{5}(-\d{4})?$/;
  return makeContract({
    spec, label: 'ZIP code', kind: 'text', placeholder: '94103', maxLength: 10,
    pattern: re.source, examples: ['94103', '94103-1234'],
    transform: (raw) => String(raw || '').trim(),
    validate: (value) => (re.test(value) ? { valid: true } : { valid: false, message: 'Enter a valid ZIP code.' }),
    source: 'fallback',
  });
}

function urlContract(spec) {
  return makeContract({
    spec, label: 'Website', kind: 'text', placeholder: 'https://example.com',
    examples: ['https://example.com'],
    transform: (raw) => {
      const v = String(raw || '').trim();
      if (!v) return v;
      return /^https?:\/\//i.test(v) ? v : `https://${v}`;
    },
    validate: (value) => {
      try { new URL(value); return { valid: true }; } catch { return { valid: false, message: 'Enter a valid URL.' }; }
    },
    source: 'fallback',
  });
}

function yesNoContract(spec) {
  return makeContract({
    spec, label: 'Yes / No', kind: 'select', dataset: null,
    options: [['yes', 'Yes'], ['no', 'No']],
    transform: (raw) => {
      const v = String(raw || '').trim().toLowerCase();
      if (['y', 'yes', 'true', '1'].includes(v)) return 'yes';
      if (['n', 'no', 'false', '0'].includes(v)) return 'no';
      return v;
    },
    validate: (value) => (['yes', 'no'].includes(value) ? { valid: true } : { valid: false, message: 'Choose yes or no.' }),
    source: 'fallback',
  });
}

function initialsContract(spec) {
  const maxLenMatch = String(spec).match(/(\d+)\s*(letter|char)/i);
  const maxLength = maxLenMatch ? parseInt(maxLenMatch[1], 10) : null;
  return makeContract({
    spec, label: 'Initials', kind: 'text', placeholder: 'JS', maxLength,
    examples: ['JS', 'AB'],
    transform: (raw) => {
      const words = String(raw || '').trim().split(/\s+/).filter(Boolean);
      let initials = words.map((w) => w[0]).join('').toUpperCase();
      if (maxLength) initials = initials.slice(0, maxLength);
      return initials;
    },
    validate: (value) => (/^[A-Z]+$/.test(value) && value.length > 0 ? { valid: true } : { valid: false, message: 'Enter letters only.' }),
    source: 'fallback',
  });
}

function caseContract(spec, mode) {
  return makeContract({
    spec, label: 'Text', kind: 'text', placeholder: mode === 'upper' ? 'TEXT' : 'text',
    transform: (raw) => (mode === 'upper' ? String(raw || '').toUpperCase() : String(raw || '').toLowerCase()),
    validate: () => ({ valid: true }),
    source: 'fallback',
  });
}

function digitsContract(spec) {
  return makeContract({
    spec, label: 'Number', kind: 'text', placeholder: '12345',
    pattern: '^\\d+$',
    transform: (raw) => String(raw || '').replace(/\D/g, ''),
    validate: (value) => (/^\d+$/.test(value) ? { valid: true } : { valid: false, message: 'Digits only.' }),
    source: 'fallback',
  });
}

function maxLengthContract(spec, maxLength) {
  return makeContract({
    spec, label: 'Text', kind: 'text', maxLength,
    transform: (raw) => String(raw || '').trim().slice(0, maxLength),
    validate: (value) => (value.length <= maxLength ? { valid: true } : { valid: false, message: `Max ${maxLength} characters.` }),
    source: 'fallback',
  });
}

function genericTextContract(spec) {
  return makeContract({
    spec, label: 'Text', kind: 'text', placeholder: '',
    transform: (raw) => String(raw || '').trim(),
    validate: () => ({ valid: true }),
    source: 'fallback',
  });
}
