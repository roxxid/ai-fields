import { init, field, getAiClient } from '../../packages/core/src/index.js';

const modelStatus = document.getElementById('model-status');
const modelStatusText = document.getElementById('model-status-text');
const enableAiBtn = document.getElementById('enable-ai');

// Wire up every [data-ai-form] / [data-ai-spec] found on the page. AI is
// opt-in via the "Enable on-device AI" button below, so the demo works
// instantly on load using only the fallback compiler, and never blocks on a
// multi-hundred-MB model download unless you ask for it.
const { forms } = init(document, { ai: false });
const demoForm = forms[0];

enableAiBtn.addEventListener('click', async () => {
  enableAiBtn.disabled = true;
  enableAiBtn.textContent = 'Starting...';
  const client = getAiClient();
  client.onStatus((snap) => {
    modelStatus.dataset.state = snap.status;
    modelStatusText.textContent = `On-device AI: ${snap.status}${snap.detail ? ' — ' + snap.detail : ''}`;
  });

  // Re-run every field's AI upgrade now that a click has proven this is a
  // real user gesture (WebGPU init inside an autoplay-style guard varies by
  // browser, so we gate the heavy load behind an explicit click).
  for (const agent of demoForm.fields.values()) {
    agent.ai = true;
    agent._upgradeWithAI();
  }
  const customAgent = window.__customFieldAgent;
  if (customAgent) {
    customAgent.ai = true;
    customAgent._upgradeWithAI();
  }

  try {
    await client.ensureReady();
    enableAiBtn.textContent = 'AI ready';
  } catch {
    enableAiBtn.textContent = 'AI unavailable — using fallback rules';
  }
});

// Standalone field outside the <form data-ai-form>, wired manually to show
// the low-level `field()` API.
const customInput = document.getElementById('custom-input');
window.__customFieldAgent = field(customInput, { ai: false });

// The form agent: paste text once, fill every field.
document.getElementById('autofill-btn').addEventListener('click', async () => {
  const rawText = document.getElementById('paste-source').value;
  const resultBox = document.getElementById('autofill-result');
  const values = await demoForm.autofill(rawText);
  resultBox.hidden = false;
  resultBox.textContent = JSON.stringify(values, null, 2);
});

// Add-a-field-on-the-fly demo.
const newSpecInput = document.getElementById('new-spec-input');
const dynamicFields = document.getElementById('dynamic-fields');
let dynamicCount = 0;

newSpecInput.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !newSpecInput.value.trim()) return;
  const spec = newSpecInput.value.trim();
  newSpecInput.value = '';
  dynamicCount += 1;

  const label = document.createElement('label');
  const span = document.createElement('span');
  span.textContent = spec;
  const input = document.createElement('input');
  input.id = `dynamic-${dynamicCount}`;
  label.appendChild(span);
  label.appendChild(input);
  dynamicFields.appendChild(label);

  field(input, { ai: false, spec });
});
