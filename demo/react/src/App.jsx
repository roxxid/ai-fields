import { useRef, useState } from 'react';
import { AiField, AiForm } from '@ai-fields/react';
import { getAiClient } from '@ai-fields/core';

const FIELDS = [
  { name: 'country', label: 'Country (initials only)', spec: 'I need a country field but I only need the country initials, not the full name' },
  { name: 'countryFull', label: 'Country (full name)', spec: 'country' },
  { name: 'currency', label: 'Currency code', spec: 'currency code, 3 letters like USD' },
  { name: 'email', label: 'Email', spec: 'work email address, always store it lowercase' },
  { name: 'initials', label: 'Name initials (max 2 letters)', spec: "the person's initials, max 2 letters, uppercase" },
  { name: 'zip', label: 'ZIP code', spec: 'US zip code, 5 or 9 digits' },
  { name: 'newsletter', label: 'Newsletter?', spec: 'yes or no, do they want the newsletter' },
];

export function App() {
  const formRef = useRef(null);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [modelStatus, setModelStatus] = useState({ status: 'idle', detail: '' });
  const [pasteText, setPasteText] = useState('');
  const [autofillResult, setAutofillResult] = useState(null);
  const [customSpec, setCustomSpec] = useState('a US phone number');
  const [extraFields, setExtraFields] = useState([]);
  const [newSpecDraft, setNewSpecDraft] = useState('');

  const enableAi = () => {
    setAiEnabled(true);
    const client = getAiClient();
    client.onStatus(setModelStatus);
  };

  const handleAutofill = async () => {
    const values = await formRef.current?.autofill(pasteText);
    setAutofillResult(values);
  };

  const addField = () => {
    if (!newSpecDraft.trim()) return;
    setExtraFields((prev) => [...prev, { name: `dynamic-${prev.length}`, spec: newSpecDraft.trim() }]);
    setNewSpecDraft('');
  };

  return (
    <>
      <header className="page-header">
        <h1>ai-fields (React)</h1>
        <p>
          Same engine as the vanilla version — <code>@ai-fields/core</code> — wrapped in a
          couple of thin React components: <code>&lt;AiField spec="..."/&gt;</code> and{' '}
          <code>&lt;AiForm&gt;</code>.
        </p>
        <div className="model-status" data-state={aiEnabled ? modelStatus.status : 'idle'}>
          <span className="dot" />
          <span>On-device AI: {aiEnabled ? `${modelStatus.status}${modelStatus.detail ? ' — ' + modelStatus.detail : ''}` : 'idle'}</span>
          <button type="button" onClick={enableAi} disabled={aiEnabled}>
            {aiEnabled ? 'AI enabled' : 'Enable on-device AI'}
          </button>
        </div>
      </header>

      <main>
        <section className="card">
          <h2>1. Fields defined in plain English</h2>
          <p className="hint">Each field below is just a spec string passed as a prop.</p>
          <AiForm ref={formRef} ai={aiEnabled} className="field-grid">
            {FIELDS.map((f) => (
              <AiField key={f.name} name={f.name} label={f.label} spec={f.spec} ai={aiEnabled} />
            ))}
          </AiForm>

          <div className="custom-spec-row" style={{ marginTop: '1rem' }}>
            <label>
              Try your own spec
              <AiField name="custom" spec={customSpec} ai={aiEnabled} />
            </label>
            <input
              style={{ marginTop: '0.5rem' }}
              value={customSpec}
              onChange={(e) => setCustomSpec(e.target.value)}
              placeholder="Describe a field in plain English"
            />
          </div>
        </section>

        <section className="card">
          <h2>2. The form agent: paste once, fill everything</h2>
          <textarea
            rows={4}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder="e.g. Jamie Rivera, jamie.rivera@acme.com, USD, San Francisco CA 94103, USA. Subscribe me to updates."
          />
          <button type="button" className="autofill-btn" onClick={handleAutofill}>Autofill fields from this text</button>
          {autofillResult && <pre className="result-box">{JSON.stringify(autofillResult, null, 2)}</pre>}
        </section>

        <section className="card">
          <h2>3. Add a field on the fly</h2>
          <input
            value={newSpecDraft}
            onChange={(e) => setNewSpecDraft(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addField()}
            placeholder="e.g. a 4-digit PIN code"
          />
          <div className="dynamic-fields">
            {extraFields.map((f) => (
              <AiField key={f.name} name={f.name} label={f.spec} spec={f.spec} ai={aiEnabled} />
            ))}
          </div>
        </section>
      </main>
    </>
  );
}
