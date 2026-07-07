import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  compileFallback,
  hydrateContract,
  hashSpec,
  getAiClient,
  Datasets,
} from '@ai-fields/core';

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
    // best-effort cache; ignore quota/privacy-mode failures
  }
}

// The React port of FieldAgent. Same compile pipeline as the vanilla
// library (fallback compiler first, AI upgrade in the background, cached by
// spec hash) but driven declaratively instead of mutating the DOM directly
// — this hook returns state + handlers, and the calling component decides
// how to render (see <AiField>), which is the idiomatic way to "port" an
// imperative DOM library into React rather than reimplementing it.
export function useAiField(spec, { ai = true, aiClientOptions, initialValue = '' } = {}) {
  const [contract, setContract] = useState(() => compileFallback(spec));
  const [value, setValue] = useState(initialValue);
  const [status, setStatus] = useState({ state: 'fallback', message: 'Ready.' });
  const specRef = useRef(spec);
  specRef.current = spec;

  useEffect(() => {
    let cancelled = false;
    setContract(compileFallback(spec));

    if (!ai) return () => { cancelled = true; };

    (async () => {
      try {
        const cacheKey = CACHE_PREFIX + (await hashSpec(spec));
        const cached = readCache(cacheKey);
        if (cached) {
          if (!cancelled) {
            setContract(hydrateContract(cached));
            setStatus({ state: 'ai', message: 'AI-tailored field ready.' });
          }
          return;
        }

        const client = getAiClient(aiClientOptions);
        const unsubscribe = client.onStatus((snap) => {
          if (cancelled) return;
          if (snap.status === 'loading') {
            setStatus({ state: 'compiling', message: `Loading on-device AI... ${snap.progress || 0}%` });
          } else if (snap.status === 'unsupported' || snap.status === 'error') {
            setStatus({ state: 'fallback', message: 'Running on built-in rules (no on-device AI available).' });
          }
        });

        const json = await client.compileField(spec, { datasetNames: Object.keys(Datasets.DATASETS) });
        unsubscribe();
        if (cancelled) return;
        writeCache(cacheKey, json);
        setContract(hydrateContract(json));
        setStatus({ state: 'ai', message: 'AI-tailored field ready.' });
      } catch {
        if (!cancelled) setStatus({ state: 'fallback', message: 'Running on built-in rules (AI unavailable for this field).' });
      }
    })();

    return () => { cancelled = true; };
  }, [spec, ai]);

  const validation = useMemo(() => contract.validate(value), [contract, value]);

  const commit = useCallback((raw) => {
    const transformed = contract.transform(raw);
    setValue(transformed);
    return transformed;
  }, [contract]);

  const onChange = useCallback((e) => setValue(e.target.value), []);
  const onBlur = useCallback((e) => commit(e.target.value), [commit]);

  const datasetPairs = contract.options || (contract.dataset && Datasets.DATASETS[contract.dataset]?.pairs) || null;

  return {
    value,
    setValue: (v) => setValue(v),
    commit,
    onChange,
    onBlur,
    contract,
    status,
    validation,
    datasetPairs,
  };
}
