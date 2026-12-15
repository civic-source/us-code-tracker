import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';

const site = 'http://127.0.0.1:4173/us-code-tracker/';
const stat = 'statute/title-18/chapter-47/';
const normal = stat + 'section-1002/';
const withdrawn = stat + 'section-1001/';
const retained = 'history/pl-119-142/18/1001/';
const bookmarked = 'statute/title-5/chapter-5/section-552/#subsec-b-3';

let tabs;
for (let i = 0; i < 60; i++) {
  try {
    tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json();
    if (tabs.some(t => t.type === 'page')) break;
  } catch {
    // Browser startup is asynchronous.
  }
  await pause(250);
}
const tab = tabs?.find(t => t.type === 'page');
assert.ok(tab?.webSocketDebuggerUrl, 'Chrome DevTools page did not start');
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true });
  ws.addEventListener('error', reject, { once: true });
});
let seq = 0;
const pending = new Map();
ws.addEventListener('message', ({ data }) => {
  const { id, error, result } = JSON.parse(data);
  const task = pending.get(id);
  if (!task) return;
  pending.delete(id);
  clearTimeout(task.timer);
  if (error) task.reject(new Error(error.message));
  else task.resolve(result);
});
function send(method, params = {}) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Timed out: ${method}`));
    }, 12000);
    pending.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function inspect(expression) {
  const { exceptionDetails, result } = await send('Runtime.evaluate', { expression, returnByValue: true });
  if (exceptionDetails) throw new Error(exceptionDetails.text);
  return result.value;
}
async function waitFor(label, expression) {
  for (let i = 0; i < 75; i++) {
    if (await inspect(expression)) return;
    await pause(100);
  }
  throw new Error(`Not observed: ${label}`);
}
async function open(path, { scripts = true, width = 1280 } = {}) {
  await send('Emulation.setScriptExecutionDisabled', { value: !scripts });
  await send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
  const url = new URL(path, site).href;
  const page = await send('Page.navigate', { url });
  assert.ok(!page.errorText, `Opening ${path}: ${page.errorText}`);
  await waitFor(path, `location.href === ${JSON.stringify(url)} && document.readyState === "complete"`);
  console.log(`Opened ${path} (${width}px, scripts ${scripts ? "on" : "off"})`);
}
const visible = '(id) => {const e=document.getElementById(id);return !!e && getComputedStyle(e).display !== "none"}';
async function key(name, code, number) {
  for (const type of ['keyDown', 'keyUp']) {
    await send('Input.dispatchKeyEvent', { type, key: name, code, windowsVirtualKeyCode: number });
  }
}

try {
  await open(normal);
  assert.equal(await inspect('!!document.querySelector("#statute-inspector-panel")'), false, 'Inspector must not eagerly inflate the page');
  assert.equal(await inspect(`(${visible})("current-statute-body")`), true);
  await open(normal + '#statute-inspector');
  await waitFor('lazy Inspector from the existing bookmark', 'document.querySelector("#statute-inspector")?.open && !!document.querySelector("#statute-inspector-panel")');
  assert.equal(await inspect('document.querySelectorAll("#statute-inspector").length'), 1);
  await open(normal + '?release=pl-119-142');
  await waitFor('verified accepted edition rendered', `(${visible})("current-statute-body")`);
  await open(normal + '?release=pl-119-73');
  await waitFor('historical request handled explicitly', '!!document.querySelector("[data-historical-release-viewer]")');
  assert.equal(await inspect(`(${visible})("current-statute-body")`), false);
  await open(normal + '?release=pl-119-9999');
  await waitFor('unknown edition error', 'document.querySelector("[data-historical-release-viewer] [role=alert]")?.textContent.includes("Snapshot Unavailable")');
  assert.equal(await inspect(`(${visible})("current-statute-body")`), false);
  const repealed = stat + 'section-1009/';
  const repealVisible = '[...document.querySelectorAll("[data-current-edition] [role=status]")].some(e => e.innerText.includes("This section has been repealed.") && e.getClientRects().length > 0)';
  await open(repealed);
  assert.equal(await inspect(repealVisible), true, 'Current edition keeps its repeal notice');
  await open(repealed + '?release=pl-119-9999');
  await waitFor('unknown edition error for a repealed section', '!!document.querySelector("[data-historical-release-viewer] [role=alert]")');
  assert.equal(await inspect(repealVisible), false, 'Historical requests must not display the current repeal status');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Network.setBlockedURLs', { urls: ['*/_astro/*.js'] });
  await open(normal + '?release=pl-119-73');
  assert.equal(await inspect(`(${visible})("current-statute-body")`), false);
  assert.equal(await inspect('!!document.querySelector("[data-historical-slot] a[href*=\'uscode.house.gov\']")'), true);
  await open(repealed + '?release=pl-119-73');
  assert.equal(await inspect(repealVisible), false, 'Historical module failure must not show current repeal status');
  assert.equal(await inspect('document.title.includes("1009") && !/repeal/i.test(document.title)'), true);
  await send('Network.setBlockedURLs', { urls: [] });

  for (const width of [1280, 360]) {
    await open(bookmarked, { scripts: false, width });
    assert.equal(await inspect('document.querySelector(":target")?.id'), 'subsec-b-3');
    assert.equal(await inspect('document.documentElement.scrollWidth <= innerWidth'), true);
    await open(normal, { scripts: false, width });
    await key('Tab', 'Tab', 9);
    assert.equal(await inspect('document.activeElement.hash'), '#main-content');
    await key('Enter', 'Enter', 13);
    await waitFor('keyboard skip link', 'location.hash === "#main-content" && document.activeElement.id === "main-content"');
    await open(normal + '#diff-viewer', { scripts: false, width });
    assert.equal(await inspect('document.querySelector(":target a")?.href'), 'https://civic-source.github.io/us-code-compare/');
    await open(withdrawn + '?release=pl-119-73#subsec-a', { scripts: false, width });
    assert.equal(await inspect('document.querySelectorAll("h1").length'), 1);
    assert.equal(await inspect('!!document.querySelector("[data-current-source-fallback] a[href*=\'uscode.house.gov\']")'), true);
    assert.equal(await inspect('document.body.innerText.includes("Without JavaScript")'), true);
    await open(retained + '#subsec-a', { scripts: false, width });
    assert.equal(await inspect('document.querySelector(":target")?.id'), 'subsec-a');
  }
  await open(normal, { scripts: false });
  await send('Emulation.setEmulatedMedia', { media: 'print' });
  assert.equal(await inspect('matchMedia("print").matches'), true);
  assert.equal(await inspect(`(${visible})("current-statute-body")`), true);
  assert.equal(await inspect('!!document.querySelector("#statute-inspector summary") && !!document.querySelector("#statute-inspector a[href*=\'uscode.house.gov\']")'), true);
  const pdf = await send('Page.printToPDF', { printBackground: false });
  assert.equal(Buffer.from(pdf.data, 'base64').subarray(0, 5).toString('ascii'), '%PDF-');
  console.log('Chrome: accepted, historical, unknown, JS module blocked, no-JS keyboard/bookmark, Compare handoff, retained anchor, mobile overflow and print checks passed.');
} finally {
  ws.close();
}
