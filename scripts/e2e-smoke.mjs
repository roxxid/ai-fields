// Fallback-only smoke test for the vanilla demo. Exercises the rule-based
// compiler end-to-end in a real browser (typing, blur, autofill) without
// requiring WebGPU, a model download, or network access — this is exactly
// what "always works" means for this library.
//
// Usage:
//   npm run serve:vanilla   (in another terminal, or backgrounded)
//   node scripts/e2e-smoke.mjs [baseUrl]
//
// Requires `puppeteer-core` (devDependency) and a system Chrome/Chromium.
// Set CHROME_PATH to override the executable location.

import puppeteer from 'puppeteer-core';

const baseUrl = process.argv[2] || 'http://localhost:4173';
const executablePath = process.env.CHROME_PATH || '/usr/local/bin/google-chrome';

function assertEqual(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`FAIL ${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
  console.log(`ok - ${label}`);
}

const browser = await puppeteer.launch({
  executablePath,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
});

try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto(`${baseUrl}/demo/vanilla/`, { waitUntil: 'networkidle0', timeout: 15000 });

  await page.type('input[name="country"]', 'United States');
  await page.$eval('input[name="country"]', (el) => el.blur());
  await new Promise((r) => setTimeout(r, 100));
  assertEqual(await page.$eval('input[name="country"]', (el) => el.value), 'US', 'country -> ISO code');

  await page.type('input[name="initials"]', 'John Ronald Reuel Tolkien');
  await page.$eval('input[name="initials"]', (el) => el.blur());
  await new Promise((r) => setTimeout(r, 100));
  assertEqual(await page.$eval('input[name="initials"]', (el) => el.value), 'JR', 'initials capped at 2 letters');

  await page.type('input[name="email"]', 'Jamie.Rivera@ACME.com');
  await page.$eval('input[name="email"]', (el) => el.blur());
  await new Promise((r) => setTimeout(r, 100));
  assertEqual(await page.$eval('input[name="email"]', (el) => el.value), 'jamie.rivera@acme.com', 'email lowercased');

  assertEqual(
    await page.$eval('select[name="newsletter"], input[name="newsletter"]', (el) => el.tagName),
    'SELECT',
    'yes/no field became a <select>'
  );

  await page.$eval('input[name="email"]', (el) => { el.value = 'not-an-email'; });
  await page.$eval('input[name="email"]', (el) => el.dispatchEvent(new Event('blur')));
  await new Promise((r) => setTimeout(r, 100));
  assertEqual(
    await page.$eval('input[name="email"]', (el) => el.classList.contains('ai-field-invalid')),
    true,
    'invalid email flagged'
  );

  const relevantErrors = errors.filter((e) => !e.includes('favicon'));
  if (relevantErrors.length) {
    throw new Error(`Unexpected console/page errors:\n${relevantErrors.join('\n')}`);
  }
  console.log('ok - no console errors');
  console.log('\nAll smoke checks passed.');
} finally {
  await browser.close();
}
