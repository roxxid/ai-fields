import { describe, it, expect } from 'vitest';
import { hydrateContract, hashSpec } from '../src/contract.js';

describe('hydrateContract', () => {
  it('turns transformSource/validateSource strings into working functions', () => {
    const contract = hydrateContract({
      spec: 'uppercase initials',
      label: 'Initials',
      kind: 'text',
      transformSource: 'return raw.trim().toUpperCase();',
      validateSource: "return /^[A-Z]{1,4}$/.test(value) ? {valid:true} : {valid:false, message:'letters only'};",
    });
    expect(contract.transform(' js ')).toBe('JS');
    expect(contract.validate('JS')).toEqual({ valid: true });
    expect(contract.validate('123').valid).toBe(false);
  });

  it('fails closed (never throws) when generated source is broken', () => {
    const contract = hydrateContract({
      spec: 'broken',
      transformSource: 'this is not valid javascript {{{',
      validateSource: 'throw new Error("boom")',
    });
    expect(() => contract.transform('hello')).not.toThrow();
    expect(() => contract.validate('hello')).not.toThrow();
  });
});

describe('hashSpec', () => {
  it('is deterministic for the same spec', async () => {
    const a = await hashSpec('country initials only');
    const b = await hashSpec('country initials only');
    expect(a).toBe(b);
  });

  it('differs for different specs', async () => {
    const a = await hashSpec('country initials only');
    const b = await hashSpec('country full name');
    expect(a).not.toBe(b);
  });
});
