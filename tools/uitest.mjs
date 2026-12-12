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
await page.waitForTimeout(350); await page.screenshot({ path: out + '/ui_splash.png' });
await page.waitForTimeout(1700);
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
  TP.keyDown('pg_trig'); TP.keyUp('pg_trig'); const n0 = TP.pat().tr[2].tp.note = 60; kbSet("scale", 1); J.pers.noteParam = 1; TP.encoderTurn(0, 1, false); r.noteScale = TP.pat().tr[2].tp.note === 62;
  J.pers.noteParam = 0; TP.encoderTurn(0, 1, false); r.noteChro = TP.pat().tr[2].tp.note === 63; TP.encoderTurn(0, 1, true, true); r.noteJump = TP.pat().tr[2].tp.note === 75;
  kbSet("scale", 0);
  // KEYBOARD SETUP chord modes: CENTER voices around the center position, SPREAD lifts every second note, MEMORY plays learned chords
  kbSet("fold", 3); kbSet("center", 66); kbSet("shape", 0); S.kbOct = 0;
  const cc = chordFor(72); r.chordCenter = cc.length === 3 && cc.every(x => x >= 60 && x < 72) && cc.map(x => x % 12).sort().join() === '0,4,7';
  kbSet("fold", 4); const cs = chordFor(72); r.chordSpread = cs[1] - cs[0] > 12;
  kbSet("fold", 5); TP.pat().chords = Array(16).fill(null); TP.pat().chords[2] = [60, 63, 67]; r.chordMemory = JSON.stringify(kbNotes(2)) === '[60,63,67]' && kbNotes(3) === null;
  kbSet("fold", 0); kbSet("center", null);
  r.allPass = Object.values(r).every(x => x === true);
  return r;
});
// fourth manual pass: FILL one cycle, PTN tap mode, page loop, keyboard setup per pattern, library browser, song, OFF toggle, MIDI learn, screen saver
res.audit4 = await page.evaluate(() => {
  const r = {}, J = TP.J, S = TP.S, sent = [], orig = window.engineSend, T = (f) => { try { return f(); } catch (e) { return 'ERR ' + e.message; } };
  const press = (...ks) => { ks.forEach(k => TP.keyDown(k)); ks.slice().reverse().forEach(k => TP.keyUp(k)); };
  S.menu = null; S.menuStack = []; S.mute = null; S.trigMode = 0; S.kb = false; S.rec = null; S.held.clear();
  window.engineSend = o => { sent.push(o); return orig(o); };
  r.fillArm = T(() => { sent.length = 0; TP.keyDown('yes'); TP.keyDown('page'); TP.keyUp('page'); TP.keyUp('yes'); return sent.some(o => o.t === 'fill' && o.on === 2); });
  r.fillEvent = T(() => { onEvents && onEvents([[12, 1, 0, 0, 0, 0]]); const a = S.fill === true; onEvents([[12, 0, 0, 0, 0, 0]]); return a && S.fill === false; });
  r.ptnTap = T(() => { press('ptn'); const m = S.ptnMode === true; TP.keyDown('t3'); TP.keyUp('t3'); return m && !S.ptnMode && J.cur % 16 === 3; });
  r.pageLoop = T(() => { S.rec = 'grid'; const L0 = TP.pat().len, M0 = TP.pat().mode; TP.pat().mode = 0; TP.pat().len = 64; sent.length = 0; TP.keyDown('page'); TP.keyDown('t9'); TP.keyUp('t9'); TP.keyUp('page'); const ok = (S.pageLoop & 2) && sent.some(o => o.t === 'pageLoop' && o.m === S.pageLoop); TP.keyDown('page'); TP.keyDown('no'); TP.keyUp('no'); TP.keyUp('page'); S.rec = null; TP.pat().len = L0; TP.pat().mode = M0; return !!ok && S.pageLoop === 0; });
  r.kbPerPattern = T(() => { kbSet('scale', 3); const a = TP.pat().kb.scale === 3; const b = kbData({}).scale === 0; kbSet('scale', 0); return a && b; });
  r.kbFoldedBlue = T(() => { kbSet('fold', 1); S.kb = true; S.trigMode = 0; updateLights(); const any = !!document.querySelector('.k.tr.t-blue'); kbSet('fold', 0); S.kb = false; return any; });
  r.libBrowser = T(() => { openPresetLoad(); const ok = !!S.menu && /PRESET/.test(S.menu.title || ''); S.menu = null; S.menuStack = []; return ok; });
  r.songEmpty = T(() => { const i = J.songs.length + 3; return ensureSong(i).rows.length === 0 && (J.songs.splice(i, 1), true); });
  r.chainCreator = T(() => { openChainCreator(() => {}); const ok = !!S.menu; S.menu = null; S.menuStack = []; return ok; });
  r.offToggle = T(() => { S.grp = 'fltr'; S.page = 0; const items = pageItems(); const i = items.findIndex(it => it && it.def && it.def.f === 'offn'); if (i < 0) return true; const v0 = items[i].get(); S.func = true; knobPress(i); const off = items[i].get() < 0; knobPress(i); S.func = false; return off && items[i].get() === (v0 < 0 ? items[i].get() : v0); });
  r.midiLearn = T(() => { S.learn = { k: 'mc1', t: S.trk, no: 0 }; J.midi.ch[S.trk] = 1; onMidiIn([0xB0, 77, 1]); return S.learn === null; });
  S.lastInput = performance.now() - 6 * 60000; S.saver = false;
  window.engineSend = orig; S.held.clear(); S.func = false;
  r.allPass = Object.values(r).every(x => x === true);
  return r;
});
await page.waitForTimeout(200); res.audit4.saverDim = await page.evaluate(() => { const d = TP.S.saver === 'dim'; TP.keyDown('stop'); TP.keyUp('stop'); return d && !TP.S.saver; }); res.audit4.allPass = res.audit4.allPass && res.audit4.saverDim;
// fifth manual pass: naming keys, metronome combo, KEYBOARD combo, 80-lock limit, AMP mode params, SLEW label, project slots, mod slot confirm, FM algorithm, song header
res.audit5 = await page.evaluate(() => {
  const r = {}, J = TP.J, S = TP.S, T = f => { try { return f(); } catch (e) { return 'ERR ' + e.message; } }, K = k => { TP.keyDown(k); TP.keyUp(k); };
  const reset = () => { S.menu = null; S.menuStack = []; S.held.clear(); S.func = false; S.mute = null; S.rec = null; S.kb = false; S.heldTrigs = []; };
  reset();
  r.naming = T(() => { let got = null; nameInput('T', 'AB', v => got = v); const inp = document.querySelector('#nameInp'); inp.setSelectionRange(2, 2); K('right'); K('up'); TP.keyDown('func'); K('yes'); TP.keyUp('func'); K('yes'); return got === 'ABA' || got === 'AB A' ? true : got; });
  reset();
  r.metroCombo = T(() => { const m0 = J.metro.on; TP.keyDown('tempo'); K('yes'); TP.keyUp('tempo'); const ok = J.metro.on !== m0; reset(); TP.keyDown('tempo'); K('yes'); TP.keyUp('tempo'); reset(); return ok; });
  r.kbCombo = T(() => { S.rec = 'step'; S.stepPos = 0; S.kb = false; TP.keyDown('kb'); K('t9'); TP.keyUp('kb'); const ok = S.kb === false && !!TP.pat().tr[S.trk].s[0]; delete TP.pat().tr[S.trk].s[0]; reset(); return ok; });
  r.lockLimit = T(() => { const P = TP.pat(), keep = P.tr.map(t => t.s); const keys = Array.from({ length: 90 }, (_, i) => 'zz' + i); P.tr[0].s = { 0: { y: 1, l: {} } }; keys.slice(0, 80).forEach(k => P.tr[0].s[0].l[k] = 1); const full = lockedParams().size >= 80 && !lockRoom(0, keys[85]) && lockRoom(0, keys[3]); P.tr.forEach((t, i) => t.s = keep[i]); return full; });
  r.ampMode = T(() => { const p = TP.curSound().p, m0 = p.amode; p.amode = 0; const a = paramNA('asus') && !paramNA('ahold'); p.amode = 1; const b = paramNA('ahold') && !paramNA('arel'); p.amode = m0; return a && b; });
  r.slewLabel = T(() => { const p = TP.curSound().p, w0 = p.l1wave; p.l1wave = 6; const a = sItem('l1sph').label === 'SLEW'; p.l1wave = w0; return a; });
  r.projSlots = T(() => projSlots().length === 128 && projSlots().includes(null));
  r.modConfirm = T(() => { modSlots('kt', 'KEY TRACKING'); const m = S.menu, a = TP.curSound().su.kt; const before = JSON.stringify(a[0]); m.knobs()[0].set(3); const pendOk = JSON.stringify(a[0]) === before; K('yes'); const set = JSON.stringify(a[0]) !== before; a[0] = ['', 0]; reset(); return pendOk && set; });
  r.algoDraw = T(() => { for (let i = 0; i < 8; i++) drawAlgo(i, 60, 34, 136, 98); return true; });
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
// logo gestures: double tap opens the manual, long press opens the skin chooser
const logo = await page.locator('.logo').boundingBox();
await page.mouse.click(logo.x + logo.width / 2, logo.y + logo.height / 2, { clickCount: 1 }); await page.waitForTimeout(120);
await page.mouse.click(logo.x + logo.width / 2, logo.y + logo.height / 2); await page.waitForTimeout(200);
res.manualOnDoubleTap = await page.evaluate(() => document.querySelector('#mpop').classList.contains('on'));
await page.screenshot({ path: out + '/ui_manual.png' });
await page.evaluate(() => document.querySelector('#mpop').classList.remove('on'));
await page.mouse.move(logo.x + logo.width / 2, logo.y + logo.height / 2); await page.mouse.down(); await page.waitForTimeout(800); await page.mouse.up();
res.skinsOnLongPress = await page.evaluate(() => document.querySelector('#skinPop').classList.contains('on'));
await page.locator('#skins button[data-i="3"]').click(); res.skinWhite = await page.evaluate(() => TP.J.pers.skin === 3 && document.querySelector('#dev').classList.contains('sk-white'));
await page.screenshot({ path: out + '/ui_skins.png' });
await page.locator('#skins button[data-i="0"]').click(); await page.evaluate(() => document.querySelector('#skinPop').classList.remove('on'));
// random monkey test
for (let n = 0; n < 1500; n++) {
  const keys = ['t0', 't3', 't7', 't12', 'pg_trig', 'pg_syn', 'pg_fltr', 'pg_amp', 'pg_fx', 'pg_mod', 'up', 'down', 'left', 'right', 'yes', 'no', 'rec', 'page', 'plus', 'minus', 'kb', 'arp', 'note', 'voice', 'tempo', 'preset', 'trk', 'ptn', 'func', 'play'];
  const a = keys[Math.random() * keys.length | 0], b = Math.random() < .3 ? keys[Math.random() * keys.length | 0] : null;
  await page.evaluate(([a, b]) => { TP.keyDown(a); if (b) { TP.keyDown(b); TP.keyUp(b); } TP.encoderTurn(Math.random() * 8 | 0, Math.random() < .5 ? 1 : -1, Math.random() < .3); TP.keyUp(a); if (Math.random() < .02) TP.dataTurn(1, false); }, [a, b]);
  if (n % 100 === 0) await page.waitForTimeout(20);
}
// fast chaotic presses: 20000 events with no pauses, unbalanced down/up, held combos, knob storms, transport spam
const KALL = ['t0','t1','t2','t3','t4','t5','t6','t7','t8','t9','t10','t11','t12','t13','t14','t15','pg_trig','pg_syn','pg_fltr','pg_amp','pg_fx','pg_mod','up','down','left','right','yes','no','rec','play','stop','page','plus','minus','kb','arp','note','func','trk','ptn','song','preset','settings','voice','tempo'];
const t0 = Date.now();
for (let round = 0; round < 20; round++) {
  await page.evaluate(K => {
    for (let n = 0; n < 1000; n++) {
      const k = K[Math.random() * K.length | 0], r = Math.random();
      if (r < .45) TP.keyDown(k); else if (r < .9) TP.keyUp(k); else TP.encoderTurn(Math.random() * 8 | 0, Math.random() < .5 ? 3 : -3, Math.random() < .5);
      if (Math.random() < .05) TP.dataTurn(Math.random() < .5 ? 1 : -1, false);
    }
  }, KALL);
  await page.waitForTimeout(30);
}
res.chaosMs = Date.now() - t0;
await page.evaluate(K => { K.forEach(k => TP.keyUp(k)); }, KALL);
await page.evaluate(() => { for (let i = 0; i < 8; i++) { TP.keyDown('no'); TP.keyUp('no'); } });
await page.evaluate(() => { const S = TP.S, J = TP.J; S.mute = null; S.rec = null; S.kb = false; S.perf = false; TP.keyDown('stop'); TP.keyUp('stop');
  J.cur = 0; J.gm = 0; TP.pat().pm = 0; if (S.songMode) { S.songMode = false; TP.engineSend({ t: 'song', i: 0, on: 0 }); } TP.engineSend({ t: 'perf', on: 0 }); TP.engineSend({ t: 'chain', l: [] });
  syncAll(); TP.keyDown('play'); TP.keyUp('play'); });
await page.waitForTimeout(1500);
res.afterChaos = await page.evaluate(() => ({ playing: TP.S.playing, voices: window.TP_VOICES, cur: TP.J.cur, json: JSON.stringify(TP.J).length }));
await page.waitForTimeout(1500);
res.voicesEnd = await page.evaluate(() => window.TP_VOICES);
res.alive = await page.evaluate(() => TP.S.playing !== undefined);
await page.screenshot({ path: out + '/ui_end.png' });
await page.evaluate(() => TP.openGrid()); await page.waitForTimeout(200); await page.screenshot({ path: out + '/ui_grid_overview.png' });
console.log(JSON.stringify(res, null, 1));
console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].slice(0, 30).join('\n') : 'no errors');
await browser.close(); srv.close();
process.exit(errors.length || !res.audit.allPass || !res.audit4.allPass || !res.audit5.allPass || !res.manualOnDoubleTap || !res.skinsOnLongPress || !res.skinWhite || !res.afterChaos.playing ? 1 : 0);
