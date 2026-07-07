import { describe, it, expect } from 'vitest';
import { compileFallback } from '../src/fallback-compiler.js';

describe('compileFallback: country', () => {
  it('produces a 2-letter code contract when spec asks for initials only', () => {
    const c = compileFallback('I need a country field but I only need the country initials and not the full name');
    expect(c.kind).toBe('combobox');
    expect(c.dataset).toBe('country');
    expect(c.transform('United States')).toBe('US');
    expect(c.transform('usa')).toBe('US');
    expect(c.transform('Germany')).toBe('DE');
    expect(c.validate('US').valid).toBe(true);
    expect(c.validate('United States').valid).toBe(false);
  });

  it('produces a full-name contract when spec just says country', () => {
    const c = compileFallback('country');
    expect(c.transform('US')).toBe('United States');
    expect(c.transform('united states')).toBe('United States');
  });
});

describe('compileFallback: email', () => {
  it('lowercases and trims, validates shape', () => {
    const c = compileFallback('email address');
    expect(c.transform('  Name@Example.COM ')).toBe('name@example.com');
    expect(c.validate('name@example.com').valid).toBe(true);
    expect(c.validate('not-an-email').valid).toBe(false);
  });
});

describe('compileFallback: currency code', () => {
  it('resolves currency names to ISO codes', () => {
    const c = compileFallback('currency code, 3 letters like USD');
    expect(c.transform('US Dollar')).toBe('USD');
    expect(c.transform('euro')).toBe('EUR');
    expect(c.validate('USD').valid).toBe(true);
    expect(c.validate('dollars').valid).toBe(false);
  });
});

describe('compileFallback: initials', () => {
  it('derives initials from a full name, capped at requested length', () => {
    const c = compileFallback('name initials, max 2 letters');
    expect(c.transform('John Ronald Reuel Tolkien')).toBe('JR');
  });
});

describe('compileFallback: zip code', () => {
  it('validates 5 or 9 digit postal codes', () => {
    const c = compileFallback('US zip code');
    expect(c.validate('94103').valid).toBe(true);
    expect(c.validate('94103-1234').valid).toBe(true);
    expect(c.validate('abc').valid).toBe(false);
  });
});

describe('compileFallback: generic fallback', () => {
  it('never throws and degrades to trimmed free text', () => {
    const c = compileFallback('the color of the sky in a haiku');
    expect(() => c.transform('  blue  ')).not.toThrow();
    expect(c.transform('  blue  ')).toBe('blue');
    expect(c.validate('anything').valid).toBe(true);
  });
});
