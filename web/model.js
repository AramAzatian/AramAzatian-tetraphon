// Tetraphon — project data model (UI side). The engine receives patterns and globals as JSON (see core/Model.cpp).
'use strict';
let PJ = null;                 // params.json
const PD = {};                 // key -> parameter definition (track parameters)
const KD = {};                 // key -> kit parameter definition
const MACHS = ['fmtone', 'fmdrum', 'wavetone', 'swarmer', 'midi'];
const FILTS = ['multi', 'lp4', 'legacy', 'combm', 'combp', 'eq'];
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const deep = o => JSON.parse(JSON.stringify(o));
const NOTE_N = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = n => NOTE_N[((n % 12) + 12) % 12] + Math.floor(n / 12);   // manual convention: MIDI 60 = C5
const BANKS = 'ABCDEFGH';
const patName = i => BANKS[i >> 4] + String((i & 15) + 1).padStart(2, '0');

function initParams(j) {
  PJ = j;
  const put = (d, p) => { if (p && p.k) d[p.k] = p; };
  j.trig.flat().forEach(p => put(PD, p));
  j.fenv.forEach(p => put(PD, p)); put(PD, j.fenvDepth);
  j.fltr2.forEach(p => put(PD, p));
  j.amp.forEach(p => put(PD, p)); j.fx.forEach(p => put(PD, p));
  j.lfo.flat().forEach(p => put(PD, p));
  ['fltr', 'amp'].forEach(g => j.machines.midi[g].flat().forEach(p => put(PD, p)));
  // filter E/F/G use per-filter definitions; the generic entry is the multi-mode one
  ['E', 'F', 'G'].forEach(x => put(PD, j.filters.multi[x]));
  j.sendfx.forEach(f => f.knobs.forEach(p => put(KD, p)));
  j.mixer.forEach(f => f.knobs.forEach(p => put(KD, p)));
  j.kitx.forEach(p => put(KD, p));
  // LFO destinations: number of entries per track type
  for (let l = 1; l <= 3; l++) PD['l' + l + 'dest'] = Object.assign({}, PD['l' + l + 'dest'], { max: j.dest.audio.length - 1 });
}
// definition of a SYN slot / filter parameter for the given sound
function machParam(m, k) { for (const pg of PJ.machines[m].pages) for (const p of pg) if (p && p.k === k) return p; return null; }
function defOf(snd, k) {
  if (/^s\d+$/.test(k)) return machParam(snd.m, k);
  if (k === 'ffrq' || k === 'fF' || k === 'fG') return PJ.filters[snd.f][{ ffrq: 'E', fF: 'F', fG: 'G' }[k]];
  if (/^l\ddest$/.test(k)) return Object.assign({}, PD[k], { max: (snd.m === 'midi' ? PJ.dest.midi : PJ.dest.audio).length - 1 });
  return PD[k] || null;
}

function newSound(m = 'fmtone', f = 'multi') {
  const s = { name: 'INIT', tags: [], m, f, p: {}, su: newSetup(), arp: newArp() };
  for (const k in PD) if (!/^s\d+$/.test(k)) s.p[k] = PD[k].def;
  setMachine(s, m); setFilter(s, f);
  return s;
}
function newSetup() { return { play: 0, prio: 0, vc: 2, oct: 0, pbd: 2, pt: 0, ps: 0, pa: 100, pst: 0, pg: 0, kt: [], vm: [], at: [], pb: [], mw: [], bc: [] }; }
function newArp() { return { m: 0, spd: 8, rng: 1, nl: 15, len: 16, ofs: Array(16).fill(0), mu: Array(16).fill(0) }; }
function setMachine(s, m) {
  s.m = m;
  for (let i = 0; i < 32; i++) delete s.p['s' + i];
  for (const pg of PJ.machines[m].pages) for (const p of pg) if (p) s.p[p.k] = p.def;
  if (m === 'midi') ['fltr', 'amp'].forEach(g => PJ.machines.midi[g].flat().forEach(p => { if (p) s.p[p.k] = p.def; }));
}
function setFilter(s, f) { s.f = f; ['E', 'F', 'G'].forEach(x => { const p = PJ.filters[f][x]; if (p) s.p[p.k] = p.def; }); }

function newKit() {
  const k = { name: 'NEW KIT', tr: [], lvl: Array(16).fill(100), k: {}, comp: 0x1fffff, layer: Array(16).fill(0), choke: Array(16).fill(0), ptc: 0xffff, ptr: 0, ctl: 0xffff };
  for (let t = 0; t < 16; t++) k.tr.push(newSound());
  for (const x in KD) k.k[x] = KD[x].def;
  return k;
}
function newTrack() { const tp = {}; PJ.trig.flat().forEach(p => { if (p) tp[p.k] = p.def; }); return { len: 16, spd: 4, tt: 0, tp, euc: [0, 0, 0, 0, 0, 0, 0], s: {} }; }
function newPattern() {
  return { name: '', bpm: 120, sw: 50, mode: 0, len: 16, spd: 4, chg: 0, rst: 0, pm: 0, kit: newKit(), tr: Array.from({ length: 16 }, newTrack),
    vc: { steal: 0, reuse: 1, lock: Array(16).fill(0), uni: Array.from({ length: 16 }, () => [0, 2, 64]) }, chords: Array(16).fill(null), empty: true };
}
function newProject() {
  return { v: 1, name: 'NEW PROJECT', tmode: 0, bpm: 120, mtune: 440, gm: 0, toMain: 0xfffff, toFx: 0x7ffff,
    metro: { on: 0, n: 4, d: 4, vol: 64, pre: 0 },
    midi: { ch: Array.from({ length: 16 }, (_, i) => i + 1), auto: 14, fx: 0, pcin: 0, pcout: 0, crx: 1, ctx: 0, trx: 1, ttx: 0, pcrx: 1, pctx: 0, notes: 1, cc: 1 },
    usb: { out: 0, l: 0, r: 1, post: 1 },
    pers: { fill: 0, noteParam: 0, tmode: 0, trigMode: 0, kbFold: 0, kbRoot: 0, kbScale: 0, kbOct: 4, chordMode: 0, chordShape: 0, chordInv: 0 },
    pats: {}, pool: Array(128).fill(null), songs: Array(16).fill(null), cur: 0, song: 0, kits: {}, quant: 0 };
}
function trigStepJson(s, idx) { return [idx, s.y, s.m || 0, s.l || {}, s.n || [], s.p == null ? -1 : s.p]; }
function soundJson(s) { return { m: s.m, f: s.f, p: s.p, su: s.su, arp: s.arp }; }
function patternJson(P) {
  return { bpm: P.bpm, sw: P.sw, mode: P.mode, len: P.len, spd: P.spd, chg: P.chg, rst: P.rst, pm: P.pm,
    kit: { tr: P.kit.tr.map(soundJson), lvl: P.kit.lvl, k: P.kit.k, comp: P.kit.comp, layer: P.kit.layer, choke: P.kit.choke, ptc: P.kit.ptc, ptr: P.kit.ptr },
    tr: P.tr.map(t => ({ len: t.len, spd: t.spd, tt: t.tt, tp: t.tp, euc: t.euc, st: Object.keys(t.s).map(i => trigStepJson(t.s[i], +i)) })),
    vc: P.vc };
}
function globalsJson(J) {
  return { tmode: J.tmode, bpm: J.bpm, mtune: J.mtune, gm: J.gm, toMain: J.toMain, toFx: J.toFx, metro: J.metro, midi: J.midi, usb: J.usb,
    pool: J.pool.map(s => s ? soundJson(s) : null),
    songs: J.songs.map(s => s ? { loop: s.loop ? 1 : 0, rows: s.rows.map(r => [r.p, r.n, r.len || 0, r.bpm || 0, r.mute == null ? -1 : r.mute]) } : null) };
}
// sanitize an imported/loaded project (forward compatible)
function fixProject(J) {
  const D = newProject();
  for (const k in D) if (J[k] === undefined) J[k] = D[k];
  for (const k in D.midi) if (J.midi[k] === undefined) J.midi[k] = D.midi[k];
  for (const k in D.pers) if (J.pers[k] === undefined) J.pers[k] = D.pers[k];
  if (!Array.isArray(J.pool) || J.pool.length !== 128) J.pool = Array(128).fill(null);
  if (!Array.isArray(J.songs) || J.songs.length !== 16) J.songs = Array(16).fill(null);
  for (const i in J.pats) fixPattern(J.pats[i]);
  return J;
}
function fixSound(s) {
  const d = newSound(MACHS.includes(s.m) ? s.m : 'fmtone', FILTS.includes(s.f) ? s.f : 'multi');
  s.m = d.m; s.f = d.f; s.p = Object.assign(d.p, s.p || {}); s.su = Object.assign(d.su, s.su || {}); s.arp = Object.assign(d.arp, s.arp || {});
  if (!s.name) s.name = 'INIT'; if (!s.tags) s.tags = [];
  return s;
}
function fixPattern(P) {
  const D = newPattern();
  for (const k in D) if (P[k] === undefined) P[k] = D[k];
  for (const k in D.kit) if (P.kit[k] === undefined) P.kit[k] = D.kit[k];
  P.kit.tr.forEach(fixSound);
  for (const k in D.kit.k) if (P.kit.k[k] === undefined) P.kit.k[k] = D.kit.k[k];
  P.tr.forEach(t => { const d = newTrack(); for (const k in d) if (t[k] === undefined) t[k] = d[k]; for (const k in d.tp) if (t.tp[k] === undefined) t.tp[k] = d.tp[k]; });
  return P;
}
// euclidean pulse generator (mirrors core/Model.cpp)
function euclid(n, k, rot) { const o = []; for (let j = 0; j < n; j++) o.push(k > 0 && (j * k) % n < k ? 1 : 0); const r = ((rot % n) + n) % n; return o.slice(n - r).concat(o.slice(0, n - r)); }
function euclidMask(t) {
  const n = t.len, e = t.euc; const a = euclid(n, clamp(e[1], 0, n), e[3]), b = euclid(n, clamp(e[2], 0, n), e[4]);
  const m = a.map((x, i) => [x | b[i], x ^ b[i], x & b[i], x & !b[i]][e[6] || 0] ? 1 : 0);
  const r = ((e[5] % n) + n) % n; return m.slice(n - r).concat(m.slice(0, n - r));
}

// ---------------------------------------------------------------- formatting
function fmt(def, v, snd) {
  if (!def) return '';
  const o = def.opts;
  switch (def.f) {
    case 'e': return o ? (o[Math.round(v) - def.min] ?? o[Math.round(v)] ?? String(v)) : String(v);
    case 'ratio': return o[Math.round(v)] || String(v);
    case 'ratioB': { const L = PJ.ratioB; return L[Math.round(v)] != null ? String(L[Math.round(v)]) : String(v); }
    case 'note': return noteName(Math.round(v));
    case 'len': { const L = PJ.lenTable[Math.round(v)]; return L < 0 ? 'INF' : L >= 1 ? (L % 1 ? L.toFixed(3).replace(/0+$/, '') : String(L)) : '1/' + Math.round(1 / L); }
    case 'pct': return Math.round(v) + '%';
    case 'b': return (v > 0 ? '+' : '') + (def.step ? (+v).toFixed(2).replace(/\.?0+$/, '') : Math.round(v));
    case 'f3': return (v > 0 ? '+' : '') + (+v).toFixed(3);
    case 'pan': return v === 0 ? 'C' : v < 0 ? 'L' + Math.abs(Math.round(v)) : 'R' + Math.round(v);
    case 'bits': return v <= 0 ? 'OFF' : String(v);
    case 'hold': return v >= 127 ? 'NOTE' : String(v);
    case 'inf127': return v >= 127 ? 'INF' : String(v);
    case 'dtime': return String(Math.round(v));
    case 'chan': return v <= 0 ? 'OFF' : String(v);
    case 'offn': case 'cc': return v < def.min + 1 && def.min < 0 ? 'OFF' : String(Math.round(v));
    case 'offb': return v <= def.min ? 'OFF' : (v > 0 ? '+' : '') + Math.round(v);
    case 'mult': return PJ.multL[Math.round(v)] || String(v);
    case 'dest': { const L = snd && snd.m === 'midi' ? PJ.dest.midi : PJ.dest.audio; const d = L[Math.round(v)]; if (!d || !d[1]) return '---'; if (/^s\d+$/.test(d[1]) && snd) { const p = machParam(snd.m, d[1]); return p ? 'S:' + p.l : '---'; } const pd = PD[d[1]]; return /^l\d/.test(d[1]) ? 'L' + d[1][1] + ':' + (pd ? pd.l : '') : (pd ? (/^f/.test(d[1]) ? 'F:' : /^a/.test(d[1]) ? 'A:' : '') + pd.l : shortDest(d[0])); }
    case 'ftype': return v < 32 ? 'LP' + (v ? '·' : '') : v < 64 ? 'BP' : v < 96 ? 'HP' : 'BR';
    case 'db': return (v / 127 * 24).toFixed(1) + 'dB';
    case 'deg': return Math.round(v * 360 / 128) + '°';
    default: return def.step ? (+v).toFixed(2) : String(Math.round(v));
  }
}
function shortDest(s) { return s.replace(/^LFO(\d) /, 'L$1 ').replace('Speed', 'SPD').replace('Multiplier', 'MULT').replace('Fade In/Out', 'FADE').replace('Waveform', 'WAVE').replace('Start Phase', 'SPH').replace('Depth', 'DEP').replace('Filter ', 'F.').replace('Frequency', 'FRQ').replace('Resonance', 'RES').replace('Envelope', 'ENV').slice(0, 14); }
