// Same checks as scripts/e2e-smoke.mjs, but against the React port, proving
// the fallback compiler + contract logic behaves identically no matter
// which UI layer is driving it.
//
// Usage:
//   npm run demo:react   (in another terminal, or backgrounded)
//   node scripts/e2e-smoke-react.mjs [baseUrl]

import puppeteer from 'puppeteer-core';

const baseUrl = process.argv[2] || 'http://localhost:5173';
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

  await page.goto(baseUrl, { waitUntil: 'networkidle0', timeout: 15000 });

  await page.type('input[name="country"]', 'United States');
  await page.$eval('input[name="country"]', (el) => el.blur());
  await new Promise((r) => setTimeout(r, 150));
  assertEqual(await page.$eval('input[name="country"]', (el) => el.value), 'US', 'country -> ISO code');

  await page.type('input[name="initials"]', 'John Ronald Reuel Tolkien');
  await page.$eval('input[name="initials"]', (el) => el.blur());
  await new Promise((r) => setTimeout(r, 150));
  assertEqual(await page.$eval('input[name="initials"]', (el) => el.value), 'JR', 'initials capped at 2 letters');

  await page.type('input[name="email"]', 'Jamie.Rivera@ACME.com');
  await page.$eval('input[name="email"]', (el) => el.blur());
  await new Promise((r) => setTimeout(r, 150));
  assertEqual(await page.$eval('input[name="email"]', (el) => el.value), 'jamie.rivera@acme.com', 'email lowercased');

  assertEqual(
    await page.$eval('select[name="newsletter"], input[name="newsletter"]', (el) => el.tagName),
    'SELECT',
    'yes/no field became a <select>'
  );

  await page.$eval('textarea', (el) => {
    el.value = 'US\nJohn Ronald Reuel Tolkien\njamie@acme.com';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.click('button.autofill-btn');
  await new Promise((r) => setTimeout(r, 200));

  const relevantErrors = errors.filter((e) => !e.includes('favicon'));
  if (relevantErrors.length) {
    throw new Error(`Unexpected console/page errors:\n${relevantErrors.join('\n')}`);
  }
  console.log('ok - no console errors');
  console.log('\nAll React smoke checks passed.');
} finally {
  await browser.close();
}
