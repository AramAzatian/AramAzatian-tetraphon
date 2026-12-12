// UI smoke / crash test: serves web/, drives the panel in headless Chrome, checks for errors and engine activity.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW || '/opt/node22/lib/node_modules/playwright');
import http from 'http'; import fs from 'fs'; import path from 'path';
const root = path.resolve(process.argv[2] || 'web'), out = process.argv[3] || 'build';
const types = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json' };
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]) === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0])); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); }); }).listen(0);
const port = srv.address().port;
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
await page.goto(`http://localhost:${port}/`);
await page.waitForTimeout(800);
const key = async (k, ms = 60) => { await page.evaluate(k => TP.keyDown(k), k); await page.waitForTimeout(ms); await page.evaluate(k => TP.keyUp(k), k); await page.waitForTimeout(30); };
const hold = async (a, b) => { await page.evaluate(([a, b]) => { TP.keyDown(a); TP.keyDown(b); TP.keyUp(b); TP.keyUp(a); }, [a, b]); await page.waitForTimeout(40); };
await page.click('#audioHint'); await page.waitForTimeout(1200);
const res = {};
res.audio = await page.evaluate(() => typeof audioOn !== 'undefined' && audioOn);
await key('play'); await page.waitForTimeout(2500);
res.playing = await page.evaluate(() => TP.S.playing);
res.tpos = await page.evaluate(() => TP.S.tpos.slice());
res.voices = await page.evaluate(() => window.TP_VOICES);
await page.screenshot({ path: out + '/ui_main.png' });
// walk every parameter page and turn every knob on all 16 tracks
for (let t = 0; t < 16; t++) {
  await hold('trk', 't' + t);
  for (const g of ['trig', 'syn', 'fltr', 'amp', 'fx', 'mod']) for (let p = 0; p < 4; p++) { await key('pg_' + g, 10); for (let e = 0; e < 8; e++) await page.evaluate(([e]) => { TP.encoderTurn(e, 1, true); TP.encoderTurn(e, -1, false); }, [e]); }
}
// menus
for (const m of ['preset', 'settings', 'voice', 'tempo', 'note', 'arp']) { await key(m); await page.screenshot({ path: `${out}/ui_${m}.png` }); for (const k of ['down', 'down', 'right', 'yes', 'no', 'no', 'no']) await key(k, 15); }
for (const m of ['pg_trig', 'pg_syn', 'pg_fltr', 'pg_amp', 'pg_fx', 'pg_mod', 'page', 'kb', 'song']) { await page.evaluate(m => { TP.keyDown('func'); TP.keyDown(m); TP.keyUp(m); TP.keyUp('func'); }, m); await page.waitForTimeout(60); await page.screenshot({ path: `${out}/ui_func_${m}.png` }); for (const k of ['down', 'right', 'no', 'no', 'no']) await key(k, 15); }
// grid recording: add trigs, p-lock, micro timing
await hold('trk', 't4'); await key('rec');
for (const i of [1, 5, 9, 13]) await key('t' + i);
await page.evaluate(() => { TP.keyDown('t1'); TP.keyDown('pg_fltr'); TP.keyUp('pg_fltr'); TP.encoderTurn(4, -1, true); TP.keyDown('right'); TP.keyUp('right'); TP.keyUp('t1'); });
await page.screenshot({ path: out + '/ui_grid.png' });
res.trigs = await page.evaluate(() => Object.keys(TP.pat().tr[4].s).length);
res.lock = await page.evaluate(() => JSON.stringify(TP.pat().tr[4].s[1]));
await key('rec');
// keyboard mode, trig modes, mutes, pattern switch, song mode
await key('kb'); for (let i = 0; i < 16; i++) await key('t' + i, 20); await key('kb');
await hold('trk', 't0');   // TRK SELECT NORMAL: the trig presses above selected tracks
for (let m = 0; m < 4; m++) { await page.evaluate(() => { TP.keyDown('func'); TP.keyDown('down'); TP.keyUp('down'); TP.keyUp('func'); }); for (let i = 0; i < m; i++) await key('down', 10); await key('yes'); for (let i = 0; i < 16; i++) await key('t' + i, 10); }
await page.evaluate(() => { TP.keyDown('func'); TP.keyDown('trk'); TP.keyUp('trk'); TP.keyUp('func'); }); for (const i of [0, 2]) await key('t' + i); await page.evaluate(() => { TP.keyDown('func'); TP.keyDown('trk'); TP.keyUp('trk'); TP.keyUp('func'); });
for (let i = 0; i < 3; i++) await key('no', 10);
await hold('ptn', 't1'); await page.waitForTimeout(2600); res.patAfterCue = await page.evaluate(() => TP.J.cur);
await hold('song', 't0'); await key('stop'); await key('play'); await page.waitForTimeout(1500);
// manual re-audit features: MIDI CC / NRPN in and out, PORT CONFIG destinations, PERSONALIZE options
res.audit = await page.evaluate(() => {
  const r = {}, J = TP.J, S = TP.S, k = () => TP.kit();
  S.menu = null; S.menuStack = []; S.mute = null; S.trigMode = 0; S.kb = false; S.rec = null;
  TP.keyDown('stop'); TP.keyUp('stop'); TP.keyDown('stop'); TP.keyUp('stop');
  J.midi.ch[0] = 1; S.trk = 0; J.midi.cc = 1;
  onMidiIn([0xB0, 16, 10]); r.ccFreq = k().tr[0].p.ffrq === 10;
  onMidiIn([0xB0, 99, 1]); onMidiIn([0xB0, 98, 20]); onMidiIn([0xB0, 6, 64]); onMidiIn([0xB0, 38, 0]); r.nrpnFreq = k().tr[0].p.ffrq === 64;
  J.midi.fx = 16; onMidiIn([0xBF, 28, 50]); r.fxCC = k().k.dmix === 50;
  onMidiIn([0xB0, 94, 127]); r.muteCC = (J.gm & 1) === 1; onMidiIn([0xB0, 94, 0]); r.unmuteCC = (J.gm & 1) === 0;
  onMidiIn([0xB0, 95, 77]); r.levelCC = k().lvl[0] === 77;
  const sent = []; const orig = window.engineSend; window.engineSend = o => { sent.push(typeof o === 'string' ? JSON.parse(o) : o); return orig(o); };
  J.midi.enc = 1; TP.keyDown('pg_fltr'); TP.keyUp('pg_fltr'); S.sub.fltr = 0; TP.encoderTurn(4, -1, false);
  r.encOut = sent.some(o => o.t === 'mout' && (o.b[0] & 0xF0) === 0xB0);
  J.midi.pout = 1; sent.length = 0; TP.encoderTurn(4, -1, false); r.nrpnOut = sent.filter(o => o.t === 'mout').length === 4;
  J.midi.enc = 0; J.midi.pout = 0; J.midi.trig = 2; sent.length = 0; TP.keyDown('t3'); TP.keyUp('t3');
  r.trigExt = sent.some(o => o.t === 'mout' && (o.b[0] & 0xF0) === 0x90) && midiHook({ t: 'note', tr: 3, n: 60, v: 100, on: 1 }) === false;   // EXT: not passed on to the engine
  J.midi.trig = 0; J.pers.trkSel = 1; sent.length = 0; TP.keyDown('t5'); TP.keyUp('t5');
  r.trkSilent = S.trk === 5 && !sent.some(o => o.t === 'note' && o.on);
  J.pers.trkSel = 2; sent.length = 0; TP.keyDown('t7'); TP.keyUp('t7'); r.trkManual = S.trk === 5 && sent.some(o => o.t === 'note' && o.tr === 7);
  J.pers.trkSel = 0; TP.keyDown('t2'); TP.keyUp('t2'); r.trkNormal = S.trk === 2;
  window.engineSend = orig;
  TP.keyDown('pg_trig'); TP.keyUp('pg_trig'); const n0 = TP.pat().tr[2].tp.note = 60; J.pers.kbScale = 1; J.pers.noteParam = 1; TP.encoderTurn(0, 1, false); r.noteScale = TP.pat().tr[2].tp.note === 62;
  J.pers.noteParam = 0; TP.encoderTurn(0, 1, false); r.noteChro = TP.pat().tr[2].tp.note === 63; TP.encoderTurn(0, 1, true, true); r.noteJump = TP.pat().tr[2].tp.note === 75;
  J.pers.kbScale = 0;
  r.allPass = Object.values(r).every(x => x === true);
  return r;
});
// every SETTINGS sub-menu opens and every item can be changed without errors
for (let i = 0; i < 9; i++) {
  await key('settings'); for (let d = 0; d < i; d++) await key('down', 10); await key('yes');
  for (let j = 0; j < 14; j++) { await key('right', 8); await key('left', 8); await key('down', 8); }
  await page.screenshot({ path: `${out}/ui_settings_${i}.png` });
  for (let n = 0; n < 4; n++) await key('no', 10);
}
await page.evaluate(() => { const J = TP.J; Object.assign(J.midi, { in: 3, out: 3, och: 0, pout: 0, enc: 0, trig: 0, mute: 0 }); Object.assign(J.pers, { overdub: 0, plrec: 0, trkSel: 0, nprev: 0, nedit: 0, udNav: 0, led: 2, backlight: 1 }); });
// random monkey test
for (let n = 0; n < 1500; n++) {
  const keys = ['t0', 't3', 't7', 't12', 'pg_trig', 'pg_syn', 'pg_fltr', 'pg_amp', 'pg_fx', 'pg_mod', 'up', 'down', 'left', 'right', 'yes', 'no', 'rec', 'page', 'plus', 'minus', 'kb', 'arp', 'note', 'voice', 'tempo', 'preset', 'trk', 'ptn', 'func', 'play'];
  const a = keys[Math.random() * keys.length | 0], b = Math.random() < .3 ? keys[Math.random() * keys.length | 0] : null;
  await page.evaluate(([a, b]) => { TP.keyDown(a); if (b) { TP.keyDown(b); TP.keyUp(b); } TP.encoderTurn(Math.random() * 8 | 0, Math.random() < .5 ? 1 : -1, Math.random() < .3); TP.keyUp(a); if (Math.random() < .02) TP.dataTurn(1, false); }, [a, b]);
  if (n % 100 === 0) await page.waitForTimeout(20);
}
await page.evaluate(() => { for (let i = 0; i < 6; i++) { TP.keyDown('no'); TP.keyUp('no'); } });
await page.waitForTimeout(1500);
res.voicesEnd = await page.evaluate(() => window.TP_VOICES);
res.alive = await page.evaluate(() => TP.S.playing !== undefined);
await page.screenshot({ path: out + '/ui_end.png' });
await page.evaluate(() => TP.openGrid()); await page.waitForTimeout(200); await page.screenshot({ path: out + '/ui_grid_overview.png' });
console.log(JSON.stringify(res, null, 1));
console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].slice(0, 30).join('\n') : 'no errors');
await browser.close(); srv.close();
process.exit(errors.length || !res.audit.allPass ? 1 : 0);
