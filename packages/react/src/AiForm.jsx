import { forwardRef, useCallback, useImperativeHandle, useRef } from 'react';
import { getAiClient } from '@ai-fields/core';
import { AiFormContext } from './AiFormContext.js';

// The React port of FormAgent: a form-level "AI agent" that can take one
// blob of pasted text and distribute values across every registered
// <AiField>, using the same shared on-device model (or a simple heuristic
// splitter when AI is unavailable/disabled).
export const AiForm = forwardRef(function AiForm({ ai = true, aiClientOptions, children, ...rest }, ref) {
  const fieldsRef = useRef(new Map()); // name -> { spec, value, setValue }

  const registerField = useCallback((name, spec, api) => {
    if (!name) return;
    fieldsRef.current.set(name, { spec, ...api });
  }, []);

  const unregisterField = useCallback((name) => {
    fieldsRef.current.delete(name);
  }, []);

  const autofill = useCallback(async (rawText) => {
    if (!rawText || !rawText.trim()) return {};
    const entries = [...fieldsRef.current.entries()];
    const fieldList = entries.map(([name, f]) => ({ name, spec: f.spec }));

    let values = {};
    if (ai) {
      try {
        const client = getAiClient(aiClientOptions);
        values = await client.extractForm(fieldList, rawText);
      } catch {
        values = heuristicSplit(fieldList, rawText);
      }
    } else {
      values = heuristicSplit(fieldList, rawText);
    }

    for (const [name, raw] of Object.entries(values)) {
      fieldsRef.current.get(name)?.setValue(raw);
    }
    return values;
  }, [ai, aiClientOptions]);

  useImperativeHandle(ref, () => ({ autofill }), [autofill]);

  return (
    <AiFormContext.Provider value={{ registerField, unregisterField }}>
      <form {...rest}>{children}</form>
    </AiFormContext.Provider>
  );
});

function heuristicSplit(fieldList, rawText) {
  const tokens = rawText.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean);
  const values = {};
  fieldList.forEach((f, i) => {
    if (tokens[i]) values[f.name] = tokens[i];
  });
  return values;
}
