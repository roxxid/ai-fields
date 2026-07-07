import { describe, it, expect, beforeEach } from 'vitest';
import { FieldAgent } from '../src/field-agent.js';

// These tests exercise FieldAgent with `ai: false` so behavior is fully
// deterministic (the fallback compiler only) and runs without a worker,
// WebGPU, or network access — exactly the constraints of this sandbox, and
// a fair simulation of "AI unavailable" users in the real world too.

beforeEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('FieldAgent (fallback only)', () => {
  it('renders a country combobox and normalizes on blur', () => {
    document.body.innerHTML = '<input id="country" data-ai-spec="country, just the 2-letter code" />';
    const el = document.getElementById('country');
    const agent = new FieldAgent(el, { ai: false });

    el.value = 'United States';
    el.dispatchEvent(new Event('blur'));

    expect(el.value).toBe('US');
    expect(el.getAttribute('list')).toBeTruthy();
    const status = el.nextElementSibling;
    expect(status.className).toContain('ai-field-status');

    agent.destroy();
  });

  it('swaps a plain input into a <select> for select-kind contracts', () => {
    document.body.innerHTML = '<input id="answer" name="answer" data-ai-spec="yes or no" />';
    const el = document.getElementById('answer');
    new FieldAgent(el, { ai: false });

    const select = document.getElementById('answer');
    expect(select.tagName).toBe('SELECT');
    expect(select.querySelectorAll('option').length).toBeGreaterThan(1);
  });

  it('marks invalid values without silently overwriting user input while typing', () => {
    document.body.innerHTML = '<input id="email" data-ai-spec="email address" />';
    const el = document.getElementById('email');
    new FieldAgent(el, { ai: false });

    el.value = 'not-an-email';
    el.dispatchEvent(new Event('input'));
    // input handler is debounced; run validate synchronously via blur instead
    el.dispatchEvent(new Event('blur'));

    expect(el.classList.contains('ai-field-invalid')).toBe(true);
    expect(el.validationMessage || el.checkValidity() === false).toBeTruthy();
  });
});
