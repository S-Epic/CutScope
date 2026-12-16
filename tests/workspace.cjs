// Optional end-to-end test. Run from a checkout with the stock pyjson5 example.
const assert = require('node:assert/strict');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {chromium} = require('playwright');

function serverURL(server) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Server did not start')), 15000);
    server.once('error', reject);
    server.once('exit', code => reject(Error('Server exited with code ' + code)));
    let output = '';
    server.stdout.on('data', data => {
      output += data.toString();
      const url = output.match(/http:\/\/127\.0\.0\.1:\d+/);
      if (url) { clearTimeout(timer); resolve(url[0]); }
    });
    server.once('close', () => clearTimeout(timer));
  });
}

async function check(page, url) {
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  const find = selector => page.locator(selector);
  const click = selector => find(selector).first().click();
  const keys = shortcut => page.keyboard.press(shortcut);
  const stats = () => find('.stat strong').allTextContents();
  const ready = () => find('#reader .cm-editor').waitFor();
  const close = () => click('#reader [data-dismiss]');
  const atLine = n => page.waitForFunction(line =>
    document.querySelector('#codePosition').textContent.startsWith('L' + line + ' /'), n);

  await page.goto(url);
  await find('#report:not([hidden])').waitFor();
  const initial = ['8', '8', '2', '16', '0.1250'];
  assert.deepEqual(await stats(), initial);

  // Verify both directions of a jump and the remembered position in the caller.
  await click('#edgeRows .source-open');
  await ready();
  await atLine(32);
  assert.match(await find('.cm-line.ref-import').first().textContent(), /from \. import lib/);
  assert.equal(await find('#landmarks .call').count(), 2);
  await click('#landmarks .call');
  await click('.ref-token[data-def="74"]');
  await atLine(74);
  assert.equal(await find('#codePath').textContent(), 'json5/lib.py');
  await click('#codeFiles .code-tab');
  await atLine(137);
  await ready();
  await keys('Control+Alt+g');
  await find('.cm-goto-line input').fill('67');
  await keys('Enter');
  await atLine(67);
  await close();

  await click('#externalFilter');
  await find('#edgeFilter').fill('sys.exit');
  await click('#edgeRows .ref-link');
  await ready();
  assert.equal(await find('#relationTag').textContent(), '外部导入');
  assert.equal(await find('#codeFiles button').count(), 1);
  await close();

  await click('[data-tab="matrix"]');
  assert.equal(await find('.matrix-hit').count(), 8);
  assert.equal(await find('.matrix-hit.bridge').count(), 2);
  await click('.matrix-hit.bridge');
  await ready();
  await close();

  // The file outline must use the edited partition, even after opening it from another view.
  const move = find('.move[aria-label^="json5/tool.py "]');
  await move.hover();
  await find('#movePreview').waitFor();
  await move.click();
  const changed = await stats();
  assert.notDeepEqual(changed, initial);
  await click('[aria-label="查看 tool.py 源码"]');
  await ready();
  await click('#landmarks .import:has-text("lib")');
  await ready();
  assert.equal(await find('#relationTag').textContent(), '组内依赖');
  await close();
  await keys('Control+z');
  assert.deepEqual(await stats(), initial);
  await click('#nextStep');
  assert.deepEqual(await stats(), changed);
  await click('#undo');
  assert.deepEqual(await stats(), initial);

  await keys('Control+k');
  await find('#findInput').fill('dumps');
  await keys('Enter');
  await ready();
  await atLine(261);
  await close();
  await click('#theme');
  await page.reload();
  await find('#report:not([hidden])').waitFor();
  assert.equal(await find('html').getAttribute('data-theme'), 'dark');

  for (const width of [1280, 820, 390, 320]) {
    await page.setViewportSize({width, height: 800});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await click('#edgeRows .source-open');
    await ready();
    assert.ok(await find('#reader').evaluate(el => el.scrollWidth <= el.clientWidth + 2));
    await click('#landmarks .definition');
    await atLine(74);
    await close();
  }
  assert.deepEqual(errors, []);
}

async function main() {
  const server = spawn(process.env.PYTHON || 'python',
    ['-B', '-X', 'utf8', 'app/app.py', '--port', '0'],
    {cwd: path.resolve(__dirname, '..'), windowsHide: true, stdio: ['ignore', 'pipe', 'inherit']});
  let browser;
  try {
    const url = await serverURL(server);
    browser = await chromium.launch({channel: 'chrome', headless: true});
    const page = await browser.newPage({viewport: {width: 1430, height: 960}, reducedMotion: 'reduce'});
    page.setDefaultTimeout(8000);
    await check(page, url);
    console.log('CutScope workspace passed');
  } finally {
    server.kill();
    await browser?.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
