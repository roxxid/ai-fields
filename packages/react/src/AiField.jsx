import { useEffect, useId } from 'react';
import { useAiField } from './useAiField.js';
import { useAiFormContext } from './AiFormContext.js';

// The React port of a single AI field. Renders as a plain <input>, a
// <select> (for a fixed dataset like country/currency), or a suggest-as-you
// type combobox (<input list="...">), depending on what the field's
// contract decides — the same "metamorphosis" idea as the vanilla library,
// just expressed as ordinary React render output instead of DOM surgery.
export function AiField({
  spec,
  name,
  label,
  ai = true,
  aiClientOptions,
  className = '',
  onValueChange,
  ...rest
}) {
  const reactId = useId();
  const inputId = rest.id || `ai-field-${reactId}`;
  const form = useAiFormContext();

  const field = useAiField(spec, { ai, aiClientOptions });
  const { value, setValue, commit, contract, status, validation, datasetPairs } = field;

  useEffect(() => {
    onValueChange?.(value);
  }, [value, onValueChange]);

  useEffect(() => {
    form?.registerField(name, spec, { value, setValue: (v) => setValue(commit(v)) });
    return () => form?.unregisterField(name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, name, spec]);

  const invalid = !validation.valid && value !== '';
  const listId = `${inputId}-list`;

  const commonProps = {
    id: inputId,
    name,
    'aria-invalid': invalid || undefined,
    className: [className, invalid ? 'ai-field-invalid' : ''].filter(Boolean).join(' '),
    ...rest,
  };

  let control;
  if (contract.kind === 'select' && datasetPairs) {
    control = (
      <select
        {...commonProps}
        value={value}
        onChange={(e) => setValue(commit(e.target.value))}
      >
        <option value="">Select...</option>
        {datasetPairs.map(([v, l]) => (
          <option key={v} value={v}>{l}</option>
        ))}
      </select>
    );
  } else {
    control = (
      <>
        <input
          {...commonProps}
          list={datasetPairs ? listId : undefined}
          placeholder={contract.placeholder}
          value={value}
          onChange={field.onChange}
          onBlur={field.onBlur}
        />
        {datasetPairs && (
          <datalist id={listId}>
            {datasetPairs.map(([v, l]) => (
              <option key={v} value={v} label={l} />
            ))}
          </datalist>
        )}
      </>
    );
  }

  return (
    <label className="ai-field">
      {label && <span className="ai-field-label">{label}</span>}
      {control}
      <small className="ai-field-status" data-state={invalid ? 'invalid' : status.state}>
        {invalid ? validation.message : status.message}
      </small>
    </label>
  );
}
