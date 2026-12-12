// Captures the messages the web UI sends to a native host (as in the JUCE editor) for the bridge test:
// fakes window.__JUCE__, boots the panel with the demo project, plays with a few knobs and writes one JSON message per line.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW || '/opt/node22/lib/node_modules/playwright');
import http from 'http'; import fs from 'fs'; import path from 'path';
const root = path.resolve(process.argv[2] || 'web'), outFile = process.argv[3] || 'juce/test/demo_msgs.txt';
const types = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.css': 'text/css' };
const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split('?')[0]); const f = path.join(root, u === '/' ? 'index.html' : u); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); }); }).listen(0);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.addInitScript(() => { window.__msgs = []; localStorage.clear(); window.__JUCE__ = { backend: { emitEvent: (n, s) => window.__msgs.push(s), addEventListener: () => {} } }; });
await page.goto(`http://localhost:${srv.address().port}/`);
await page.waitForTimeout(1000);
await page.evaluate(() => { for (let e = 0; e < 8; e++) TP.encoderTurn(e, 2, true); TP.keyDown('pg_fltr'); TP.keyUp('pg_fltr'); TP.encoderTurn(0, -5, false); });
await page.waitForTimeout(300);
const msgs = await page.evaluate(() => window.__msgs.filter(s => !/"t":"(state|lib|hello)"/.test(s)));
fs.writeFileSync(outFile, msgs.join('\n') + '\n');
console.log(`captured ${msgs.length} messages -> ${outFile}`, errors.length ? 'ERRORS ' + errors.join('; ') : 'no errors');
await browser.close(); srv.close();
