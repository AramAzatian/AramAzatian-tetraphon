// Tetraphon — front panel and screen.
'use strict';
const $ = s => document.querySelector(s);
const IC = {
  preset: '<svg viewBox="0 0 24 24"><path d="M6 4v16M12 4v16M18 4v16"/><path d="M4 9h4M10 15h4M16 7h4"/></svg>',
  settings: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/></svg>',
  voice: '<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/><circle cx="8" cy="7" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="10" cy="17" r="1.6"/></svg>',
  tempo: '<svg viewBox="0 0 24 24"><path d="M8 21h8L13 4h-2z"/><path d="M12 15l5-6"/></svg>',
  rec: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6.5"/></svg>', play: '<svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z"/></svg>', stop: '<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg>', dn: '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>', lf: '<svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>', rt: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
  kb: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="1.5"/><path d="M8 6v7M12 6v7M16 6v7M6 13h4M10 13h4M14 13h4"/></svg>',
  note: '<svg viewBox="0 0 24 24"><path d="M9 18V6l10-2v12"/><circle cx="7" cy="18" r="2.4"/><circle cx="17" cy="16" r="2.4"/></svg>',
  arp: '<svg viewBox="0 0 24 24"><path d="M4 18h4v-4h4v-4h4V6h4"/></svg>'
};
const DW = 1070, DH = 670;
let H = '';
const addK = (id, x, y, w, h, inner, cls = '') => { H += `<div class="k ${cls}" data-k="${id}" style="left:${x - w / 2}px;top:${y - h / 2}px;width:${w}px;height:${h}px">${inner}</div>`; };
const addL = (x, y, t, c = '') => { H += `<div class="lab ${c}" style="left:${x}px;top:${y}px">${t}</div>`; };
const addKnob = (id, x, y, r, attr) => { H += `<div class="knob${r > 26 ? ' big' : ''}" ${attr}="${id}" style="left:${x - r}px;top:${y - r}px;width:${2 * r}px;height:${2 * r}px"></div>`; };
const TX = i => 75 + i * 60.4;

function buildPanel() {
  const dev = $('#dev'); H = '';
  [[18, 18], [1052, 18], [18, 652], [1052, 652], [530, 18], [530, 652]].forEach(([x, y]) => H += `<div class="screw" style="left:${x - 6}px;top:${y - 6}px"></div>`);
  [['Phones', 70], ['Out L — R', 160], ['In L — R', 270], ['MIDI In', 400], ['MIDI Out', 480], ['MIDI Thru', 560], ['USB', 860], ['Power', 985]].forEach(([t, x]) => H += `<div class="jk" style="left:${x}px;top:15px">${t}</div>`);
  // 1 MAIN VOLUME, 25 LEVEL/DATA
  addKnob('vol', 62, 96, 24, 'data-n'); addL(62, 126, 'MAIN VOLUME');
  addKnob('data', 62, 214, 30, 'data-n'); addL(62, 252, 'LEVEL / DATA'); addL(62, 264, 'Preset Manager', 'g');
  // 2-5
  [['preset', 150, 'PRESET/KIT', 'Perform Kit'], ['settings', 210, 'SETTINGS', 'Save Proj'], ['voice', 270, 'VOICE SETUP', 'Unison'], ['tempo', 330, 'TEMPO', 'Tap']].forEach(([k, x, a, b]) => { addL(x, 64, a, 's'); addK(k, x, 92, 40, 36, IC[k]); addL(x, 116, b, 'g'); });
  // 26 screen
  H += `<div class="scrb" style="left:364px;top:62px;width:300px;height:180px"></div><canvas id="screen" style="left:375px;top:74px;width:278px;height:156px"></canvas>`;
  H += `<div class="logo" style="left:378px;top:254px">TETRAPHON</div>`;
  H += `<svg class="mark" id="manBtn" role="button" aria-label="Manual" viewBox="0 0 40 32" style="left:610px;top:250px;width:34px;height:26px"><path d="M2 6h36M2 13h28M2 20h36M2 27h20"/></svg>`;
  H += `<svg class="mark" id="gridBtn" role="button" aria-label="Overview" viewBox="0 0 40 32" style="left:560px;top:250px;width:34px;height:26px"><rect x="3" y="4" width="34" height="24" rx="2"/><path d="M3 12h34M3 20h34M12 4v24M21 4v24M30 4v24"/></svg>`;
  // 6/7 YES NO
  addK('yes', 704, 120, 44, 34, 'YES'); addL(704, 142, 'Temp Save', 'g');
  addK('no', 704, 196, 44, 34, 'NO'); addL(704, 218, 'Reload', 'g');
  // 8 DATA ENTRY knobs A-H
  'ABCDEFGH'.split('').forEach((c, i) => { const x = [784, 866, 948, 1030][i % 4], y = i < 4 ? 106 : 196; addKnob(i, x, y, 24, 'data-e'); addL(x, y + 31, c); });
  // 24 FUNC, 23 KEYBOARD, 22-20 transport
  addK('func', 73, 323, 62, 38, 'FUNC', 'func');
  addK('kb', 150, 323, 62, 38, IC.kb); addL(150, 300, 'KEYBOARD', 's'); addL(150, 349, 'Kb Setup', 'g');
  addK('rec', 250, 323, 54, 40, IC.rec, 'rnd recb'); addL(250, 350, 'Copy', 'g');
  addK('play', 316, 323, 54, 40, IC.play, 'rnd playb'); addL(316, 350, 'Clear', 'g');
  addK('stop', 382, 323, 54, 40, IC.stop, 'rnd'); addL(382, 350, 'Paste', 'g');
  // 9 PARAMETER keys
  [['trig', 'TRIG', 'Quantize'], ['syn', 'SYN', 'Machine'], ['fltr', 'FLTR', 'Setup'], ['amp', 'AMP', 'Seq'], ['fx', 'FX', 'Send FX'], ['mod', 'MOD', 'Mixer']].forEach(([k, t, g], i) => { const x = 704 + i * 65; addK('pg_' + k, x, 323, 52, 38, t, 'pk'); addL(x, 349, g, 'g'); });
  // 19-17 TRK PTN SONG
  addK('trk', 73, 440, 62, 38, 'TRK'); addL(73, 466, 'Mute', 'g');
  addK('ptn', 150, 440, 62, 38, 'PTN'); addL(150, 466, 'Bank', 'g');
  addK('song', 227, 440, 62, 38, 'SONG'); addL(227, 466, 'Song Edit', 'g');
  // 14 +/-, 15 NOTE EDIT, 13 ARP
  addK('plus', 360, 420, 42, 34, '+'); addK('minus', 360, 478, 42, 34, '−'); addL(360, 500, 'Trk Transpose', 'g');
  addK('note', 446, 420, 52, 34, IC.note); addL(446, 398, 'NOTE EDIT', 's');
  addK('arp', 446, 478, 52, 34, IC.arp); addL(446, 456, 'ARP', 's'); addL(446, 500, 'On / Off', 'g');
  // 10 pattern page LEDs
  for (let i = 0; i < 8; i++) H += `<div class="led pl" id="pl${i}" style="left:${760 + i * 16}px;top:392px"></div>`;
  addL(816, 404, 'PATTERN PAGE', 's');
  // 11 arrows
  addK('up', 850, 438, 44, 36, IC.up); addK('left', 790, 490, 44, 36, IC.lf); addK('down', 850, 490, 44, 36, IC.dn); addK('right', 910, 490, 44, 36, IC.rt);
  // 12 PAGE
  addK('page', 996, 464, 56, 36, 'PAGE'); addL(996, 488, 'Scale · Fill', 'g');
  // 16 TRIG keys
  for (let i = 0; i < 16; i++) addK('t' + i, TX(i), 592, 44, 56, `<b>${i + 1}</b><i class="kl"></i>`, 'tr');
  addL(TX(7.5), 628, 'Quick Mute', 'g');
  dev.innerHTML = H;
}

// ---------------------------------------------------------------- scaling
function fit() {
  const stage = $('#stage'), dev = $('#dev');
  const w = stage.clientWidth, s = Math.min(1.6, w / DW, Math.max(.45, (window.innerHeight - 16) / DH));
  dev.style.transform = `scale(${s})`; dev.style.left = Math.max(0, (w - DW * s) / 2) + 'px'; stage.style.height = DH * s + 'px';
  const r = Math.min(4, Math.max(2, Math.ceil((window.devicePixelRatio || 1) * s * .99)));
  const scr = $('#screen'); if (scr.width !== 278 * r) { scr.width = 278 * r; scr.height = 156 * r; SCR_R = r; }
  dirty = true;
}

// ---------------------------------------------------------------- screen
const W = 256, HH = 144;
let SCR_R = 2, sc = null, dirty = true;
function txt(s, x, y, sz = 8, al = 'left', col = '#fff', wt = 500) {
  sc.font = `${wt} ${(sz * 1.12).toFixed(2)}px "IBM Plex Sans Condensed","Helvetica Neue",system-ui,sans-serif`; sc.textAlign = al; sc.fillStyle = col; sc.fillText(s, x, y);
}
function mono(s, x, y, sz = 8, al = 'left', col = '#fff') { sc.font = `500 ${sz}px "IBM Plex Mono",monospace`; sc.textAlign = al; sc.fillStyle = col; sc.fillText(s, x, y); }
function inv(x, y, w, h) { sc.fillStyle = '#fff'; sc.fillRect(x, y, w, h); }
function frame(x, y, w, h) { sc.strokeStyle = '#fff'; sc.lineWidth = 1; sc.strokeRect(x + .5, y + .5, w - 1, h - 1); }

function drawScreen() {
  const scr = $('#screen'); if (!sc) sc = scr.getContext('2d');
  const k = scr.width / W;
  sc.setTransform(k, 0, 0, k, 0, 0); sc.fillStyle = '#000'; sc.fillRect(0, 0, W, HH); sc.lineJoin = sc.lineCap = 'round';
  if (S.saver === 'off') return;
  const scrn = S.menu ? S.menu : null;
  if (scrn && scrn.draw) { scrn.draw(); drawPopup(); if (S.saver) { sc.fillStyle = 'rgba(0,0,0,.72)'; sc.fillRect(0, 0, W, HH); } return; }
  drawTop();
  if (scrn) drawMenu(scrn); else drawPage();
  drawPopup();
  if (S.saver) { sc.fillStyle = 'rgba(0,0,0,.72)'; sc.fillRect(0, 0, W, HH); }
}
// FM TONE algorithm diagram (appendix B.3): operators C, A, B1, B2; X / Y carrier outputs, dotted = not shaped by an operator envelope
const ALGS = [   // mods[op] = modulators of op (C=0 A=1 B1=2 B2=3), x / y output ops, yEnv, feedback op
  { m: [[1], [], [3], []], x: 0, y: 2, ye: 0, fb: 3 }, { m: [[1, 2], [], [3], []], x: 0, y: 1, ye: 1, fb: 1 },
  { m: [[1], [2], [3], []], x: 0, y: 1, ye: 1, fb: 3 }, { m: [[1, 2, 3], [], [], []], x: 0, y: 2, ye: 1, fb: 3 },
  { m: [[3], [3], [3], []], x: 0, y: 1, ye: 0, fb: 3 }, { m: [[1], [], [1, 3], []], x: 0, y: 2, ye: 0, fb: 1 },
  { m: [[1, 2], [], [3], []], x: 0, y: 3, ye: 1, fb: 3 }, { m: [[1], [], [3], []], x: 0, y: 1, ye: 0, fb: 1 }];
function drawAlgo(ai, X, Y, Wd, Hd) {
  const A = ALGS[ai] || ALGS[0], names = ['C', 'A', 'B1', 'B2'], tg = [[], [], [], []];
  A.m.forEach((ms, op) => ms.forEach(md => tg[md].push(op)));
  const lv = op => tg[op].length ? 1 + Math.max(...tg[op].map(lv)) : 0, L = [0, 1, 2, 3].map(lv), maxL = Math.max(...L);
  const pos = [];
  for (let l = 0; l <= maxL; l++) { const row = [0, 1, 2, 3].filter(o => L[o] === l); row.forEach((o, j) => { pos[o] = [X + Wd * (j + 1) / (row.length + 1), Y + Hd - 22 - l * ((Hd - 30) / Math.max(1, maxL))]; }); }
  sc.fillStyle = '#000'; sc.fillRect(X, Y, Wd, Hd); frame(X, Y, Wd, Hd); txt('ALGO ' + (ai + 1), X + 4, Y + 9, 7, 'left', '#9fe', 700);
  sc.strokeStyle = '#fff'; sc.lineWidth = 1;
  A.m.forEach((ms, op) => ms.forEach(md => { sc.beginPath(); sc.moveTo(pos[md][0], pos[md][1] + 6); sc.lineTo(pos[op][0], pos[op][1] - 6); sc.stroke(); }));
  const out = (op, lab, env) => { const [x, y] = pos[op]; sc.setLineDash(env ? [] : [2, 2]); sc.beginPath(); sc.moveTo(x, y + 6); sc.lineTo(x, Y + Hd - 8); sc.stroke(); sc.setLineDash([]); txt(lab, x + 5, Y + Hd - 4, 7, 'left', '#fff', 700); };
  out(A.x, 'X', false); out(A.y, 'Y', !!A.ye);
  [0, 1, 2, 3].forEach(o => { const [x, y] = pos[o]; sc.fillStyle = '#000'; sc.fillRect(x - 9, y - 6, 18, 12); frame(x - 9, y - 6, 18, 12); txt(names[o], x, y + 3, 7, 'center', '#fff', 700); });
  const [fx, fy] = pos[A.fb]; sc.beginPath(); sc.moveTo(fx - 9, fy - 2); sc.lineTo(fx - 14, fy - 2); sc.lineTo(fx - 14, fy - 10); sc.lineTo(fx - 4, fy - 10); sc.lineTo(fx - 4, fy - 6); sc.stroke();   // feedback loop, upper left corner
}
// FM DRUM algorithms (A.2.2): operators C, A, B; algorithms 5-7 send B to the noise/transient filter
const DALGS = [{ m: [[1], [2], []], out: [0] }, { m: [[1, 2], [], []], out: [0] }, { m: [[1], [], []], out: [0, 2] }, { m: [[1], [2], []], out: [0, 1] },
  { m: [[1], [], []], out: [0], nz: 2 }, { m: [[1], [2], []], out: [0], nz: 2 }, { m: [[], [], [1]], out: [0], nz: 2 }];
function drawDrumAlgo(ai, X, Y, Wd, Hd) {
  const A = DALGS[ai] || DALGS[0], names = ['C', 'A', 'B'], tg = [[], [], []];
  A.m.forEach((ms, op) => ms.forEach(md => tg[md].push(op)));
  const lv = op => tg[op].length ? 1 + Math.max(...tg[op].map(lv)) : 0, L = [0, 1, 2].map(lv), maxL = Math.max(...L), pos = [];
  for (let l = 0; l <= maxL; l++) { const row = [0, 1, 2].filter(o => L[o] === l); row.forEach((o, j) => { pos[o] = [X + Wd * (j + 1) / (row.length + 1), Y + Hd - 22 - l * ((Hd - 30) / Math.max(1, maxL))]; }); }
  sc.fillStyle = '#000'; sc.fillRect(X, Y, Wd, Hd); frame(X, Y, Wd, Hd); txt('ALGO ' + (ai + 1), X + 4, Y + 9, 7, 'left', '#9fe', 700);
  sc.strokeStyle = '#fff'; sc.lineWidth = 1;
  A.m.forEach((ms, op) => ms.forEach(md => { sc.beginPath(); sc.moveTo(pos[md][0], pos[md][1] + 6); sc.lineTo(pos[op][0], pos[op][1] - 6); sc.stroke(); }));
  A.out.forEach(op => { const [x, y] = pos[op]; sc.beginPath(); sc.moveTo(x, y + 6); sc.lineTo(x, Y + Hd - 8); sc.stroke(); });
  txt('OUT', X + Wd / 2, Y + Hd - 2, 6.5, 'center', '#fff', 700);
  if (A.nz != null) { const [x, y] = pos[A.nz]; sc.setLineDash([2, 2]); sc.beginPath(); sc.moveTo(x + 9, y); sc.lineTo(X + Wd - 22, y); sc.stroke(); sc.setLineDash([]); txt('NOISE', X + Wd - 4, y + 3, 6.5, 'right', '#9fe', 700); }
  [0, 1, 2].forEach(o => { const [x, y] = pos[o]; sc.fillStyle = '#000'; sc.fillRect(x - 9, y - 6, 18, 12); frame(x - 9, y - 6, 18, 12); txt(names[o], x, y + 3, 7, 'center', '#fff', 700); });
}
function drawTop() {
  const P = pat();
  // bank/pattern (blinks yellow-ish when a pattern is cued)
  const cue = S.queued >= 0 && S.playing && (performance.now() / 300 | 0) % 2;
  frame(0, 0, 26, 12); txt(S.songMode ? 'S' + String(J.song + 1).padStart(2, '0') : patName(cue ? S.queued : J.cur), 13, 9.5, 8, 'center', '#fff', 600);
  const song = S.songMode && S.playing && J.songs[J.song], row = song && song.rows[S.songRow];
  if (row) {   // 10.13.3: song number, row / rows, label, pattern; the strip doubles as the row progress bar
    const len = row.len || pat(row.p).len || 16, prog = clamp((((S.songRep || 0) * len) + (S.rowSteps || 0)) / Math.max(1, len * (row.n || 1)), 0, 1);
    sc.fillStyle = '#2c2c2c'; sc.fillRect(28, 1, 166, 11); sc.fillStyle = '#5a5a5a'; sc.fillRect(28, 1, 166 * prog, 11);
    txt(String(S.songRow + 1).padStart(2, '0') + '/' + String(song.rows.length).padStart(2, '0') + ' ' + (LABELS[row.lab] && row.lab ? LABELS[row.lab] : '') + ' ' + patName(row.p), 31, 9.5, 7, 'left', '#fff', 600);
  } else
  txt((S.perf && (performance.now() / 400 | 0) % 2 ? 'P ' : '') + (P.name || '').slice(0, 10), 30, 9.5, 7.5, 'left', S.perf ? '#fff' : '#bbb');
  const modes = [];
  if (S.rec === 'grid') modes.push('GRID'); else if (S.rec === 'live') modes.push(S.recQ ? 'LIVE·Q' : 'LIVE'); else if (S.rec === 'step') modes.push('STEP');
  if (S.kb) modes.push('KB'); if (S.mute) modes.push(S.mute === 'g' ? 'G.MUTE' : 'P.MUTE');
  if (S.fill) modes.push('FILL'); if (S.perf) modes.push('PERF'); if (S.chain && S.chain.length > 1) modes.push('CHAIN');
  const tm = ['TRK', 'VEL', 'RTG', 'POOL'][S.trigMode];
  if (!row) txt(modes.join(' ').slice(0, 22), 86, 9.5, 7, 'left', '#fff', 600);
  txt(tm, 196, 9.5, 7, 'right', '#9fe');
  txt((S.tempoShown || curBpm()).toFixed(1), 255, 9.5, 8, 'right', '#fff', 600);
  sc.fillStyle = '#333'; sc.fillRect(0, 14, W, 1);
}
function curBpm() { return J.tmode === 1 ? pat().bpm : J.bpm; }
function trackKind(t) { return kit().tr[t].m === 'midi' ? 'MID' : 'SYN'; }

function drawPage() {
  const g = S.grp, items = pageItems(), np = pageCount();
  // left column: track, type, level
  txt('T' + (S.trk + 1), 1, 26, 9, 'left', '#fff', 700); txt(trackKind(S.trk), 1, 35, 6.5, 'left', '#9fe');
  if (g === 'mix' && S.sub.mix === 0) {   // 12.5: gain reduction bar on the COMPRESSOR page (grows down from the top, 0..20 dB)
    const gr = clamp((S.gr || 0) / 20, 0, 1); frame(4, 42, 9, 98); sc.fillStyle = '#fff'; sc.fillRect(6, 44, 5, 94 * gr); txt('GR', 8.5, 148, 6, 'center', '#9fe');
  } else { const lv = kit().lvl[S.trk] / 127; frame(4, 42, 9, 98); sc.fillStyle = '#fff'; sc.fillRect(6, 44 + 94 * (1 - lv), 5, 94 * lv); }
  // voices / meter
  
  // page title
  txt(pageTitle(), 22, 26, 8, 'left', '#fff', 600);
  if (np > 1) for (let i = 0; i < np; i++) { const x = 250 - (np - 1 - i) * 7; if (i === S.sub[g]) inv(x - 2, 20, 5, 5); else frame(x - 2.5, 19.5, 6, 6); }
  const locks = lockSet();
  const algoHot = items.findIndex((it, i) => it && it.def && it.def.l === 'ALGO' && (curSound().m === 'fmtone' || curSound().m === 'fmdrum') && S.touch && S.touch.i === i && performance.now() < S.touch.t);
  items.forEach((it, i) => {
    const cx = 22 + (i % 4) * 58 + 29, y = i < 4 ? 36 : 88;
    if (!it) { sc.fillStyle = '#222'; sc.fillRect(cx - 20, y + 20, 40, 1); return; }
    const v = it.get(), d = it.def, t = (v - d.min) / Math.max(1e-6, d.max - d.min);
    const hot = S.touch && S.touch.i === i && performance.now() < S.touch.t;
    const lk = locks && locks.has(it.k);
    if (paramNA(it.k)) { txt(it.label || d.l, cx, y + 8, 7.5, 'center', '#555', 600); txt('-', cx, y + 28, 9, 'center', '#555'); return; }   // 11.7: HOLD only in AHD, SUS/REL only in ADSR
    txt(it.label || d.l, cx, y + 8, 7.5, 'center', lk ? '#ffd75a' : '#9a9a9a', 600);
    // ring
    sc.strokeStyle = '#444'; sc.lineWidth = 2.2; sc.beginPath(); sc.arc(cx, y + 24, 11, Math.PI * .75, Math.PI * 2.25); sc.stroke();
    sc.strokeStyle = lk ? '#ffd75a' : '#fff'; sc.beginPath();
    if (d.min < 0 && d.f !== 'offb') { const mid = Math.PI * 1.5, a = Math.PI * .75 + Math.PI * 1.5 * t; sc.arc(cx, y + 24, 11, Math.min(mid, a), Math.max(mid, a)); }
    else sc.arc(cx, y + 24, 11, Math.PI * .75, Math.PI * .75 + Math.PI * 1.5 * clamp(t, 0, 1));
    sc.stroke(); sc.lineWidth = 1;
    const s = it.fmt ? it.fmt(v) : fmt(d, v, curSound());
    const pend = S.selPend && S.selPend.k === it.k;
    if (pend) { if ((performance.now() / 250 | 0) % 2) { inv(cx - 27, y + 31, 54, 11); txt(s, cx, y + 40, 7.5, 'center', '#000', 700); } else txt(s, cx, y + 40, 7, 'center', '#ddd'); }
    else if (hot || S.showAll) { inv(cx - 27, y + 31, 54, 11); txt(s, cx, y + 40, 7.5, 'center', '#000', 700); }
    else txt(s, cx, y + 40, 7, 'center', '#ddd');
  });
  if (algoHot >= 0) { const ai = Math.round(items[algoHot].get()); if (curSound().m === 'fmtone') drawAlgo(ai, 60, 34, 136, 98); else drawDrumAlgo(ai, 60, 34, 136, 98); }
  if (S.heldTrigs.length) {
    inv(22, 134, 110, 9); txt('LOCK STEP ' + S.heldTrigs.map(x => x + 1).join(',').slice(0, 18), 24, 141.5, 6.5, 'left', '#000', 700);
    const st = curTrack().s[S.heldTrigs[0]];   // assigned preset lock (10.12.2)
    if (st && st.p != null && st.p >= 0 || S.plock) { const pi = S.plock ? S.plock.i : st.p; inv(136, 134, 118, 9); txt(pi >= 0 && J.pool[pi] ? 'PRESET ' + (pi + 1) + ' ' + J.pool[pi].name.slice(0, 12) : 'PRESET: TRACK', 138, 141.5, 6.5, 'left', '#000', 700); }
  }
  if (S.plock && S.heldTrigs.length) {   // 10.12.2: the pool list opened by LEVEL/DATA while a note trig is held
    const opts = [-1, ...J.pool.map((p, i) => p ? i : -1).filter(i => i >= 0)], j = Math.max(0, opts.indexOf(S.plock.i)), top = clamp(j - 2, 0, Math.max(0, opts.length - 5));
    sc.fillStyle = '#000'; sc.fillRect(56, 30, 150, 74); frame(56, 30, 150, 74); inv(56, 30, 150, 11); txt('PRESET POOL', 60, 38.5, 7, 'left', '#000', 700);
    for (let r = 0; r < 5 && top + r < opts.length; r++) { const pi = opts[top + r], y = 43 + r * 12; if (top + r === j) inv(57, y, 148, 11); txt(pi < 0 ? '--- TRACK PRESET' : String(pi + 1).padStart(3, '0') + ' ' + J.pool[pi].name.slice(0, 16), 60, y + 8.5, 7, 'left', top + r === j ? '#000' : '#fff', 600); }
  }
  if (S.learn) { inv(40, 50, 176, 30); txt('MIDI LEARN', 128, 63, 9, 'center', '#000', 700); txt('SEND A CC · NO TWICE CANCELS', 128, 75, 7, 'center', '#000'); }
}
function drawMenu(m) {
  inv(0, 15, W, 12); txt(m.title, 4, 24, 8, 'left', '#000', 700); if (m.hint) txt(m.hint, 252, 24, 7, 'right', '#000');
  const items = m.items(), rows = 9, top = clamp(m.i - 3, 0, Math.max(0, items.length - rows));
  m.i = clamp(m.i, 0, Math.max(0, items.length - 1));
  for (let r = 0; r < rows && top + r < items.length; r++) {
    const it = items[top + r], y = 29 + r * 12.3, sel = top + r === m.i;
    if (sel) inv(0, y, W - 6, 12);
    const col = sel ? '#000' : it.dim ? '#777' : '#fff';
    txt(it.l, 4, y + 9, 7.8, 'left', col, sel ? 700 : 500);
    const v = it.v ? it.v() : (it.sub || it.items ? '▸' : '');
    if (v !== '') txt(String(v), W - 10, y + 9, 7.8, 'right', col, 600);
  }
  if (items.length > rows) { const h = 111 * rows / items.length; sc.fillStyle = '#666'; sc.fillRect(W - 3, 29 + 111 * top / items.length, 2, h); }
}
function drawPopup() {
  if (!S.pop || performance.now() > S.popT) return;
  sc.fillStyle = '#000'; sc.fillRect(24, 54, 208, 34); frame(24, 54, 208, 34); frame(26, 56, 204, 30);
  txt(S.pop, 128, 75, 9, 'center', '#fff', 600);
}
function pop(m, ms = 1300) { S.pop = m; S.popT = performance.now() + ms; dirty = true; }

// ---------------------------------------------------------------- LEDs / key lights
function updateLights() {
  const P = pat(), tr = P.tr[S.trk], now = performance.now(), blink = (now / 250 | 0) % 2;
  const lg = new Set(); if (S.heldTrigs.length && S.rec) { const st = tr.s[S.heldTrigs[0]]; if (st && st.l) Object.keys(st.l).forEach(k => lg.add(lockGroup(k))); }
  document.querySelectorAll('.k.pk').forEach(e => { e.classList.toggle('on', e.dataset.k === 'pg_' + S.grp); e.classList.toggle('lk', lg.has(e.dataset.k.slice(3))); });
  setOn('func', S.func); setOn('kb', S.kb); setOn('rec', !!S.rec && (S.rec !== 'step' || blink)); setOn('play', S.playing && !S.paused); setOn('arp', curSound().arp.m > 0);
  setOn('trk', !!S.mute); setOn('song', S.songMode); setOn('page', S.fill); setOn('preset', S.perf);
  const tl = P.mode === 1 ? tr.len : P.len, np = Math.ceil(tl / 16), playPage = S.tpos[S.trk] >= 0 ? (S.tpos[S.trk] / 16 | 0) : -1;
  for (let i = 0; i < 8; i++) { const e = $('#pl' + i); e.className = 'led pl' + (i < np ? ' has' : '') + (i === S.stepPage ? ' on' : '') + (i === playPage && blink && i !== S.stepPage ? ' on' : ''); }
  const euc = tr.euc[0] ? euclidMask(tr) : null;
  for (let i = 0; i < 16; i++) {
    const e = $(`[data-k=t${i}]`); let c = '';
    if (S.testLed >= 0) c = i <= S.testLed ? 't-sel' : 't-dark';
    else if (S.menu && S.menu.trigLights) c = S.menu.trigLights(i, blink);
    else if (S.mute) { const mm = S.mute === 'g' ? J.gm : P.pm, muted = (mm >> i) & 1, has = Object.keys(P.tr[i].s).length > 0, prep = S.mutePrep && (S.mutePrep >> i) & 1; c = (muted ? 't-off' : (S.mute === 'g' ? 't-gm' : 't-pm')) + (prep ? ' t-prep' : '') + (has && S.playing && muted && blink ? ' t-blink' : ''); }
    else if (S.held.has('trk')) c = i === S.trk ? 't-sel' : (S.hit[i] > now ? 't-hit' : '');
    else if (S.ptnMode || S.lchain) { const p = S.bank * 16 + i; c = p === J.cur ? 't-sel' : J.pats[p] && !J.pats[p].empty ? 't-has' : ''; if (S.queued === p && blink) c = 't-sel'; }
    else if (S.held.has('ptn')) { const p = S.bank * 16 + i; c = p === J.cur ? 't-sel' : J.pats[p] ? 't-has' : ''; if (S.queued === p && blink) c = 't-sel'; }
    else if (S.held.has('song')) c = i === J.song && S.songMode ? 't-sel' : J.songs[i] ? 't-has' : '';
    else if (S.held.has('page') && S.rec) { const mp = S.mpos >= 0 ? (S.mpos >> 4) : -1; c = i < 8 ? (i < np ? (i === S.stepPage ? 't-sel' : 't-has') + (S.playing && mp === i && blink ? ' t-ph' : '') : '') : (i - 8 < np ? ((S.pageLoop >> (i - 8) & 1) ? 't-gm' : 't-has') + (playPage === i - 8 && blink ? ' t-ph' : '') : ''); }
    else if (S.held.has('page')) c = i < np ? (i === S.stepPage ? 't-sel' : 't-has') : '';
    else if (S.kb && S.trigMode === 0) {
      const K = kbs(), kn = kbNoteFor(i);
      if (K.fold >= 2) c = S.kbDown && S.kbDown.has(i) ? 't-note' : '';                         // chord modes: keys are not lit (8.5.2)
      else if (kn == null) c = 't-dark';
      else { const dup = K.fold === 1 && [...Array(16).keys()].some(j => j !== i && kbNoteFor(j) % 12 === kn % 12);   // FOLDED: blue = octave duplicates
        c = S.kbDown && S.kbDown.has(i) ? 't-note' : 't-key' + (dup ? ' t-blue' : kn % 12 === K.root ? ' t-root' : ''); }
    }
    else if (S.rec) {
      const si = S.stepPage * 16 + i, st = tr.s[si];
      if (si >= tl) c = 't-dark';
      else if (euc) c = euc[si] ? 't-note' : '';
      else if (st) c = st.y === 2 ? 't-lock' : (Object.keys(st.l || {}).length && blink ? 't-faint' : 't-note');
      if (S.rec === 'step' && si === S.stepPos) c += ' t-cur';
      if (S.playing && S.tpos[S.trk] === si) c += ' t-ph';
    } else if (S.trigMode === 1 || S.trigMode === 2) c = 't-key';
    else if (S.trigMode === 3) c = J.pool[S.poolPage * 16 + i] ? 't-key' : 't-dark';
    else { c = (i === S.trk ? 't-cur ' : '') + (S.hit[i] > now ? 't-hit' : ''); if (S.playing && !S.rec && S.mpos >= 0 && (S.mpos % 16) === i) c += ' t-ph'; }
    if (S.erase && S.erase.has(i)) c = 't-sel';
    if (e.__c !== c) { e.__c = c; e.className = 'k tr ' + c; }
  }
  // +/- show keyboard octave
  ['plus', 'minus'].forEach(k => { const e = $(`[data-k=${k}]`), o = S.kbOct; e.dataset.oct = S.kb && ((k === 'plus' && o > 0) || (k === 'minus' && o < 0)) ? Math.min(5, Math.abs(o)) : ''; });
}
function lockGroup(k) {
  if (PJ.trig.flat().some(p => p && p.k === k) || PJ.midiTrig.flat().some(p => p && p.k === k)) return 'trig';
  if (/^s\d+$/.test(k)) return 'syn'; if (/^l\d/.test(k)) return 'mod';
  if (/^(mv|mc)\d+$/.test(k)) return +k.slice(2) <= 8 ? 'fltr' : 'amp';
  if (PJ.fx.some(p => p && p.k === k)) return 'fx'; if (PJ.amp.some(p => p && p.k === k)) return 'amp'; return 'fltr';
}
function setOn(k, on) { const e = $(`[data-k=${k}]`); if (e) e.classList.toggle('on', !!on); }

// ---------------------------------------------------------------- knobs
const knobDrag = {};
function knobAngle(el, t) { el.style.setProperty('--a', (-135 + 270 * clamp(t, 0, 1)) + 'deg'); }
function updateKnobs() {
  const items = S.menu && S.menu.knobs ? S.menu.knobs() : pageItems();
  for (let i = 0; i < 8; i++) {
    const el = $(`[data-e="${i}"]`), it = items[i]; if (!el) continue;
    if (!it) { knobAngle(el, 0); el.classList.remove('lk'); continue; }
    knobAngle(el, (it.get() - it.def.min) / Math.max(1e-6, it.def.max - it.def.min));
    el.classList.toggle('lk', !!(lockSet() && lockSet().has(it.k)));
  }
  knobAngle($('[data-n=vol]'), S.vol); knobAngle($('[data-n=data]'), kit().lvl[S.trk] / 127);
}
function bindKnobs() {
  document.querySelectorAll('.knob').forEach(el => {
    let last = 0, acc = 0;
    let moved = 0, t0 = 0, holdT = 0;
    el.addEventListener('pointerdown', e => { e.preventDefault(); el.setPointerCapture(e.pointerId); last = e.clientY; acc = 0; moved = 0; t0 = performance.now(); S.knobDown = el; wake();
      clearTimeout(holdT); if (el.dataset.e != null) holdT = setTimeout(() => { if (moved < 4) { moved = 99; knobHold(+el.dataset.e); } }, 700); });
    el.addEventListener('pointermove', e => {
      if (!el.hasPointerCapture(e.pointerId)) return;
      const d = (last - e.clientY); last = e.clientY; acc += d; moved += Math.abs(d);
      const step = e.shiftKey || S.knobPress ? 2 : 5;
      while (Math.abs(acc) >= step) { const s = Math.sign(acc); acc -= s * step; knobTurn(el, s, e.altKey || e.shiftKey); }
    });
    el.addEventListener('pointerup', e => { el.releasePointerCapture(e.pointerId); S.knobDown = null; clearTimeout(holdT); if (el.dataset.e != null && moved < 4 && performance.now() - t0 < 600) knobPress(+el.dataset.e); });
    el.addEventListener('wheel', e => { e.preventDefault(); wake(); knobTurn(el, e.deltaY < 0 ? 1 : -1, e.shiftKey); }, { passive: false });
    el.addEventListener('dblclick', e => { if (el.dataset.e != null) knobReset(+el.dataset.e); });
  });
}
function knobTurn(el, s, fast) {
  if (el.dataset.n === 'vol') { S.vol = clamp(S.vol + s * .02, 0, 1); setMasterVolume(S.vol * S.vol * 1.4); pop('MAIN VOLUME ' + Math.round(S.vol * 100)); return; }
  if (el.dataset.n === 'data') return dataTurn(s, fast);
  encoderTurn(+el.dataset.e, s, fast || S.func, S.func);   // FUNC = value jump (6.2.1), shift / alt = pressed encoder
}
