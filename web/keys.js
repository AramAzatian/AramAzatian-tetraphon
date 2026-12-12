// Tetraphon — controls, sequencer editing and engine synchronisation.
'use strict';
let J = null;
const S = {
  trk: 0, grp: 'trig', sub: { trig: 0, syn: 0, fltr: 0, amp: 0, fx: 0, mod: 0, sfx: 0, mix: 0 },
  rec: null, recQ: false, kb: false, kbOct: 0, kbDown: new Set(), mute: null, lastMute: 'g', mutePrep: 0,
  func: false, held: new Set(), heldTrigs: [], trigPress: {}, playing: false, paused: false,
  tpos: Array(16).fill(-1), mpos: -1, stepPage: 0, stepPos: 0, menu: null, menuStack: [], trigMode: 0, poolPage: 0,
  bank: 0, ptnBuf: [], chain: null, queued: -1, fill: false, fillLatch: false, perf: false, perfKit: null, temp: {},
  clip: {}, hit: new Float64Array(16), meter: new Float32Array(16), vol: .8, songMode: false, songRow: 0, songRep: 0,
  touch: null, pop: '', popT: 0, showAll: false, saver: false, lastInput: performance.now(), tapT: [], trkSnap: null, edited: false
};
const pat = (i = J.cur) => { if (!J.pats[i]) J.pats[i] = newPattern(); return J.pats[i]; };
const kit = () => S.perf ? S.perfKit : pat().kit;
const curSound = () => kit().tr[S.trk];
const curTrack = () => pat().tr[S.trk];
const isMidi = (t = S.trk) => kit().tr[t].m === 'midi';
const trackLen = (t = S.trk) => { const P = pat(); return P.mode === 1 ? P.tr[t].len : P.len; };

// ---------------------------------------------------------------- engine sync
let patT = 0, globT = 0, saveT = 0;
function syncPattern(now) { clearTimeout(patT); const go = () => { engineSend({ t: 'pat', i: J.cur, d: patternJson(pat()) }); }; if (now) go(); else patT = setTimeout(go, 25); save(); }
function syncPatternIdx(i) { if (J.pats[i]) engineSend({ t: 'pat', i, d: patternJson(J.pats[i]) }); }
function syncGlobals() { clearTimeout(globT); globT = setTimeout(() => engineSend({ t: 'glob', d: globalsJson(J) }), 25); save(); }
function syncMutes() { engineSend({ t: 'mutes', g: J.gm, p: pat().pm }); }
function syncAll() {
  engineSend({ t: 'glob', d: globalsJson(J) });
  for (const i in J.pats) engineSend({ t: 'pat', i: +i, d: patternJson(J.pats[i]) });
  engineSend({ t: 'sel', i: J.cur, cue: 0 }); engineSend({ t: 'bpm', v: curBpm() }); syncMutes(); engineSend({ t: 'trk', i: S.trk });
}
function save() { clearTimeout(saveT); saveT = setTimeout(saveNow, 700); }
function saveNow() {
  const s = JSON.stringify(J);
  try { localStorage.setItem('tp.project', s); } catch (e) { }
  if (HOST) engineSend({ t: 'state', d: s });
}

// ---------------------------------------------------------------- parameter items
function sItem(k, label) {
  if (!k) return null; const snd = curSound(), d = defOf(snd, k); if (!d) return null;
  if (snd.ccn && snd.ccn[k]) label = snd.ccn[k];
  { const m = /^l(\d)sph$/.exec(k); if (m && snd.p && Math.round(snd.p['l' + m[1] + 'wave']) === 6) label = 'SLEW'; }   // 11.9: SPH becomes SLEW with the RND waveform
  return { k, def: d, label, get: () => { if (S.selPend && S.selPend.k === k) return S.selPend.v; const L = lockStep(); return L && L.l && L.l[k] != null ? L.l[k] : snd.p[k]; }, set: v => setSoundVal(k, v) };
}
function tItem(k) {
  if (!k) return null; const d = PD[k]; if (!d) return null;
  return { k, def: d, get: () => { const L = lockStep(); return L && L.l && L.l[k] != null ? L.l[k] : curTrack().tp[k]; }, set: v => setTrigVal(k, v) };
}
function kItem(k) {
  if (!k) return null;
  if (/^tl\d+$/.test(k)) { const t = +k.slice(2); return { k, def: { l: 'T' + (t + 1), min: 0, max: 127, def: 100, f: 'n' }, get: () => kit().lvl[t], set: v => setLevel(t, v) }; }
  const d = KD[k]; if (!d) return null;
  return { k, def: d, get: () => kit().k[k], set: v => {
    if (k === 'cscs') { const dual = (kit().k.dual ?? 0) > 0.5, old = kit().k[k] ?? 0; if (dual && v === 18) v = old < 18 ? 19 : 17; if (!dual && v > 18) v = 18; }
    kit().k[k] = v; engineSend({ t: 'kp', k, v }); if (!S.perf) save(); } };
}
function pageList() {
  const snd = curSound(), m = snd.m === 'midi';
  switch (S.grp) {
    case 'trig': return m ? [PJ.midiTrig[0].map(p => tItem(p && p.k))] : PJ.trig.map(pg => pg.map(p => tItem(p && p.k)));
    case 'syn': return PJ.machines[snd.m].pages.map(pg => pg.map(p => sItem(p && p.k)));
    case 'fltr': return m ? PJ.machines.midi.fltr.map(pg => pg.map(p => sItem(p && p.k)))
      : [[...PJ.fenv.map(p => sItem(p.k)), sItem('ffrq'), sItem('fF'), sItem('fG'), sItem('fenv')], PJ.fltr2.map(p => sItem(p && p.k))];
    case 'amp': return m ? PJ.machines.midi.amp.map(pg => pg.map(p => sItem(p && p.k))) : [PJ.amp.slice(0, 8).map(p => sItem(p.k)), [sItem('avol'), null, null, null, null, null, null, null]];
    case 'fx': return m ? [[null, null, null, null, null, null, null, null]] : [PJ.fx.map(p => sItem(p && p.k))];
    case 'mod': return PJ.lfo.slice(0, m ? 2 : 3).map(pg => pg.map(p => sItem(p && p.k)));
    case 'sfx': return PJ.sendfx.map(f => f.knobs.map(p => kItem(p && p.k)));
    case 'mix': return mixerPages().map(f => f.knobs.map(p => kItem(p && p.k)));
  }
  return [[]];
}
// EXTERNAL MIXER (12.9): with DUAL on, page 5 controls INPUT L and an extra page 6 INPUT R (BAL becomes PAN)
function mixerPages() {
  if (!((kit().k.dual ?? 0) > 0.5)) return PJ.mixer;
  const K = k => KD[k] ? Object.assign({ k }, KD[k]) : null, ext = PJ.mixer[PJ.mixer.length - 1], dual = ext.knobs[1];
  const side = c => ({ name: 'EXTERNAL MIXER ' + c, lvl: ext.lvl, knobs: [K('inl' + c), dual, K('inpan' + c), null, K('indel' + c), K('inrev' + c), K('incho' + c), null] });
  return [...PJ.mixer.slice(0, -1), side('L'), side('R')];
}
function pageCount() { return pageList().length; }
function pageItems() { const L = pageList(); S.sub[S.grp] = clamp(S.sub[S.grp], 0, L.length - 1); const a = L[S.sub[S.grp]] || []; return Array.from({ length: 8 }, (_, i) => a[i] || null); }
function pageTitle() {
  const snd = curSound(), i = S.sub[S.grp], n = pageCount(), pg = n > 1 ? ` ${i + 1}/${n}` : '';
  switch (S.grp) {
    case 'trig': return (i === 1 ? 'TRIG · RETRIG/PORTA' : 'TRIG') + pg;
    case 'syn': return PJ.machines[snd.m].name + pg;
    case 'fltr': return snd.m === 'midi' ? (i ? 'CC SELECT 1-8' : 'CC VALUE 1-8') : (i ? 'FILTER · BASE-WIDTH' : 'FLTR · ' + PJ.filters[snd.f].name);
    case 'amp': return snd.m === 'midi' ? (i ? 'CC SELECT 9-16' : 'CC VALUE 9-16') : 'AMP' + pg;
    case 'fx': return snd.m === 'midi' ? 'FX · (N/A ON MIDI)' : 'FX';
    case 'mod': return 'LFO ' + (i + 1);
    case 'sfx': return PJ.sendfx[i].name;
    case 'mix': return (mixerPages()[i] || PJ.mixer[0]).name;
  }
  return '';
}
function levelItem() {
  if (S.grp === 'sfx') return kItem(PJ.sendfx[S.sub.sfx].lvl);
  if (S.grp === 'mix') return kItem((mixerPages()[S.sub.mix] || PJ.mixer[0]).lvl);
  return null;
}

// ---------------------------------------------------------------- locks
function lockSteps() {
  const tr = curTrack();
  if ((S.rec === 'grid' || S.rec === 'step') && S.heldTrigs.length) {
    if (S.held.has('page') || S.held.has('trk')) {   // [TRIG] + [PAGE] / [TRK] + knob: every existing trig of the page / track
      const a = S.held.has('page') ? S.stepPage * 16 : 0, b = S.held.has('page') ? a + 16 : trackLen();
      if (S.held.has('page')) S.pageUsed = true; else S.trkUsed = true;
      const L = Object.keys(tr.s).map(Number).filter(i => i >= a && i < b); return L.length ? L : null;
    }
    return S.heldTrigs.map(i => { if (!tr.s[i]) tr.s[i] = { y: 2, l: {} }; return i; });
  }
  if (S.rec === 'live' && S.playing && S.knobDown) {
    const i = S.tpos[S.trk];   // PARAM LIVE REC (13.7.8): ALL STEPS adds lock trigs, TRIG STEPS only locks existing trigs
    if (i >= 0) { if (!tr.s[i]) { if (J.pers.plrec) return null; tr.s[i] = { y: 2, l: {} }; } return [i]; }
  }
  return null;
}
// 10.12.1: up to 80 different parameters can be locked in a pattern (a parameter counts once however many trigs lock it)
const TRIG_KEYS = new Set();   // filled lazily: trig page values are per-trig data, not counted
function lockedParams(P = pat()) { if (!TRIG_KEYS.size) [PJ.trig, PJ.midiTrig].forEach(g => g.flat().forEach(p => p && TRIG_KEYS.add(p.k))); const u = new Set(); P.tr.forEach((t, ti) => Object.values(t.s).forEach(st => st && st.l && Object.keys(st.l).forEach(k => { if (!TRIG_KEYS.has(k)) u.add(ti + ':' + k); }))); return u; }
function lockRoom(t, k) { const u = lockedParams(); return u.has(t + ':' + k) || u.size < 80; }
function paramNA(k) { { const m = /^tl(\d+)$/.exec(k); if (m) return kit().tr[+m[1]].m === 'midi'; }   // 12.6: track levels only for audio tracks
  const s = curSound(); if (!s || s.m === 'midi' || !s.p) return false; const m = s.p.amode; return (k === 'ahold' && m === 1) || ((k === 'asus' || k === 'arel') && m === 0); }
function lockStep() { const tr = curTrack(); if ((S.rec === 'grid' || S.rec === 'step') && S.heldTrigs.length) return tr.s[S.heldTrigs[0]] || null; return null; }
function lockSet() { const L = lockStep(); return L && L.l ? new Set(Object.keys(L.l)) : null; }
function setSoundVal(k, v) {
  const L = lockSteps(), tr = curTrack();
  if (L) { if (!lockRoom(S.trk, k)) return pop('MAX 80 LOCKED PARAMETERS'); L.forEach(i => { const s = tr.s[i]; s.l = s.l || {}; s.l[k] = v; }); S.edited = true; syncPattern(); return; }
  if (S.held.has('trk') && !isMidi()) {
    // CONTROL ALL (6.2.2): all audio tracks in the CONTROL ALL CONFIG
    if (!S.trkSnap) S.trkSnap = deep(kit().tr.map(s => s.p));
    const K = kit(), d = v - K.tr[S.trk].p[k];
    for (let t = 0; t < 16; t++) if ((t === S.trk || ((K.ctl ?? 0xffff) >> t & 1)) && K.tr[t].m !== 'midi' && K.tr[t].p[k] != null) {
      const dd = defOf(K.tr[t], k); if (!dd) continue; const nv = clamp(K.tr[t].p[k] + d, dd.min, dd.max); K.tr[t].p[k] = nv; engineSend({ t: 'p', tr: t, k, v: nv });
    }
    S.ctlAllUsed = true; if (!S.perf) syncPattern(); return;
  }
  curSound().p[k] = v; engineSend({ t: 'p', tr: S.trk, k, v });
  if (!S.perf) { pat().empty = false; save(); clearTimeout(S.kitT); S.kitT = setTimeout(() => syncPattern(true), 400); }
}
function setTrigVal(k, v) {
  const L = lockSteps(), tr = curTrack();
  if (L) L.forEach(i => { const s = tr.s[i]; s.l = s.l || {}; s.l[k] = v; }); else tr.tp[k] = v;
  S.edited = true; syncPattern();
}
function setLevel(t, v) { kit().lvl[t] = clamp(Math.round(v), 0, 127); engineSend({ t: 'lvl', tr: t, v: kit().lvl[t] }); if (!S.perf) save(); }

function stepOf(d, fast) {
  if (d.step) return d.step * (fast ? 8 : 1);
  const range = d.max - d.min; return fast ? Math.max(1, Math.round(range / 16)) : 1;
}
function encoderTurn(i, s, fast, func) {
  wake();
  if (S.menu && S.menu.knob) { S.menu.knob(i, s, fast); dirty = true; return; }
  let it = (S.menu && S.menu.knobs ? S.menu.knobs() : pageItems())[i];
  if (!S.menu && func && i === 0 && S.grp === 'fltr' && S.sub.fltr === 0 && !isMidi()) { it = sItem('fdel'); func = false; fast = false; }   // 11.6: FUNC + knob A on FLTR page 1
  if (!it) return;
  if (!S.menu && paramNA(it.k)) return pop(it.def.l + ': ' + (/^tl/.test(it.k) ? 'MIDI TRACK' : it.k === 'ahold' ? 'AHD MODE ONLY' : 'ADSR MODE ONLY'));
  const d = it.def; let v = it.get();
  if (!S.menu && d.f === 'dest' && !lockSteps()) {   // 11.9 DEST: preview while turning, [YES] confirms, [NO] reverts, FUNC snaps to sections
    if (!S.destPend || S.destPend.k !== it.k) S.destPend = { k: it.k, orig: v, it };
    const L = destList(), sec = j => (L[j] && L[j][0] || '').split(' ')[0];
    let j = clamp(v + s, d.min, d.max);
    if (func) { const s0 = sec(v); while (j > d.min && j < d.max && sec(j) === s0) j += s; }
    it.set(j); S.touch = { i, t: performance.now() + 1400 }; dirty = true; pop((L[j] ? L[j][0] : '---') + ' · YES/NO', 900); return;
  }
  if (!S.menu && /^mc\d+$/.test(it.k) && !lockSteps()) {   // A.2.5 SEL: the CC change is applied with the knob press or [YES]
    const cur = S.selPend && S.selPend.k === it.k ? S.selPend.v : v;
    S.selPend = { k: it.k, v: clamp(cur + s * (fast ? 8 : 1), d.min, d.max), it }; S.touch = { i, t: performance.now() + 1400 }; dirty = true; return;
  }
  if (d.f === 'note' && it.k === 'note' && !S.menu && !func) {
    // NOTE PARAM (13.7.6): CHRO = turn chromatic, press+turn in KB SCALE steps; SCALE = the other way round
    if (!!(J.pers.noteParam || 0) !== !!fast) { const sc = scaleNotes(), root = kbs().root; let n = v; do { n += s; } while (n >= 0 && n <= 127 && !sc.includes(((n - root) % 12 + 12) % 12)); v = n; }
    else v += s;
  }
  else if (fast && d.f === 'note') v += s * 12; else if (fast && d.f === 'dtime') { const L = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128]; v = s > 0 ? (L.find(x => x > v) ?? 128) : ([...L].reverse().find(x => x < v) ?? 1); }
  else v += s * stepOf(d, fast);
  v = clamp(d.step ? Math.round(v / d.step) * d.step : Math.round(v), d.min, d.max);
  it.set(v); S.touch = { i, t: performance.now() + 1400 }; S.knobTouched = true; dirty = true;
}
function destList() { return isMidi() ? PJ.dest.midi : PJ.dest.audio; }
// knob press (click without turning): removes a lock on the held trigs, FUNC toggles OFF on the MIDI parameters, applies a pending SEL
function knobPress(i) {
  wake();
  if (S.menu && S.menu.knobPress) { S.menu.knobPress(i); dirty = true; return; }
  if (S.menu) return;
  const it = pageItems()[i]; if (!it) return;
  if (lockSteps() && (S.rec === 'grid' || S.rec === 'step')) { knobReset(i); return; }
  if (S.selPend && S.selPend.k === it.k) { applySel(); return; }
  if (S.func && it.def.f === 'offn') { S.offMem = S.offMem || {}; const v = it.get(); if (v >= 0) { S.offMem[it.k] = v; it.set(-1); } else it.set(S.offMem[it.k] ?? (/^mv/.test(it.k) ? 64 : 0)); pop(it.def.l + ' ' + (it.get() < 0 ? 'OFF' : 'ON')); dirty = true; }
}
// FUNC + knob held: names a CC VAL parameter, MIDI LEARN on a CC SEL parameter (A.2.5)
function knobHold(i) {
  if (S.menu || !S.func || !isMidi()) return;
  const it = pageItems()[i]; if (!it) return;
  if (/^mv\d+$/.test(it.k)) { const snd = curSound(); snd.ccn = snd.ccn || {}; nameInput('CC NAME ' + it.def.l, snd.ccn[it.k] || it.def.l, nm => { snd.ccn[it.k] = nm.slice(0, 5); save(); }); }
  else if (/^mc\d+$/.test(it.k)) { S.learn = { k: it.k, t: S.trk, no: 0 }; pop('MIDI LEARN · SEND A CC', 60000); }
}
function applySel() { const p = S.selPend; if (!p) return; S.selPend = null; p.it.set(p.v); pop(p.it.def.l + ' CC ' + p.v); }
function knobReset(i) { const it = (S.menu && S.menu.knobs ? S.menu.knobs() : pageItems())[i]; if (!it) return; const L = lockSteps(); if (L) { const tr = curTrack(); L.forEach(j => { if (tr.s[j] && tr.s[j].l) delete tr.s[j].l[it.k]; }); syncPattern(); } else it.set(it.def.def); pop(it.def.l + ' RESET'); }
function dataTurn(s, fast) {
  wake();
  if (S.naming && S.nameFin) return nameChar(s > 0 ? 1 : -1);
  if (S.menu) { if (S.menu.data) S.menu.data(s, fast); else if (S.menu.items) { S.menu.i = clamp(S.menu.i - s, 0, S.menu.items().length - 1); } dirty = true; return; }
  if (S.func) { openPresetLoad(); return; }
  if ((S.rec === 'grid' || S.rec === 'step') && S.heldTrigs.length && !isMidi()) { presetLockTurn(s); return; }
  const li = levelItem();
  if (li) { li.set(clamp(li.get() + s * (fast ? 8 : 1), li.def.min, li.def.max)); pop(li.def.l + ' ' + li.get()); return; }
  setLevel(S.trk, kit().lvl[S.trk] + s * (fast ? 8 : 1)); pop('TRACK ' + (S.trk + 1) + ' LEVEL ' + kit().lvl[S.trk]);
}

// PRESET LOCK (10.12.2): hold a note trig and turn LEVEL/DATA to pick a preset from the pool; releasing the trig keeps it
function presetLockTurn(s) {
  const tr = curTrack(), st = tr.s[S.heldTrigs[0]]; if (!st) return;
  const used = J.pool.map((p, i) => p ? i : -1).filter(i => i >= 0);
  if (!S.plock) S.plock = { i: st.p == null || st.p < 0 ? -1 : st.p };
  const opts = [-1, ...used]; let j = opts.indexOf(S.plock.i); if (j < 0) j = 0;
  j = clamp(j + (s > 0 ? -1 : 1) * -1, 0, opts.length - 1); S.plock.i = opts[j];
  S.heldTrigs.forEach(x => { const t = tr.s[x]; if (t && t.y === 1) { if (S.plock.i < 0) delete t.p; else t.p = S.plock.i; } });
  S.edited = true; syncPattern(); dirty = true;
}

// ---------------------------------------------------------------- keyboard mode notes (8.5.1/8.5.2)
const KB_WHITE = [8, 9, 10, 11, 12, 13, 14, 15], KB_BLACK = { 1: 1, 2: 3, 4: 6, 5: 8, 6: 10 };
// KEYBOARD SETUP settings live in the active pattern; CONFIG sets MODE / ROOT / SCALE per pattern or per track (8.5.2)
function kbData(P = pat()) {
  if (!P.kb) { const o = J.pers; P.kb = { cfg: 0, fold: o.kbFold || 0, root: o.kbRoot || 0, scale: o.kbScale || 0, shape: o.chordShape || 0, bass: o.bassOct || 0, center: null, trk: Array.from({ length: 16 }, () => ({ fold: o.kbFold || 0, root: o.kbRoot || 0, scale: o.kbScale || 0 })) }; }
  return P.kb;
}
const KB_TRK = ['fold', 'root', 'scale'];
function kbs() { const d = kbData(), t = d.cfg ? d.trk[S.trk] : d; return { fold: t.fold || 0, root: t.root || 0, scale: t.scale || 0, shape: d.shape || 0, bass: d.bass || 0, center: d.center, cfg: d.cfg || 0 }; }
function kbSet(k, v) { const d = kbData(); if (d.cfg && KB_TRK.includes(k)) d.trk[S.trk][k] = v; else d[k] = v; save(); }
function scaleNotes() { const sc = PJ.scales[kbs().scale]; return sc ? sc[1] : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]; }
function kbNoteFor(i) {
  const base = 60 + 12 * S.kbOct, root = kbs().root, sc = scaleNotes(), mode = kbs().fold;
  if (mode === 1) { // FOLDED: TRIG 9 = lowest note, up through 16 then 1..8
    const idx = i >= 8 ? i - 8 : i + 8, oct = Math.floor(idx / sc.length), deg = idx % sc.length; return base + root + sc[deg] + 12 * oct;
  }
  let semi = null; const w = KB_WHITE.indexOf(i);
  if (w >= 0) semi = [0, 2, 4, 5, 7, 9, 11, 12][w]; else if (KB_BLACK[i] != null) semi = KB_BLACK[i];
  if (semi == null) return null;
  const pc = ((semi - root) % 12 + 12) % 12;
  if (mode === 0 && !sc.includes(pc % 12)) return null;
  return base + semi;
}
// KEYBOARD SETUP chord modes (8.5.2): CHORD ROOT, CHORD CENTER (voiced around the center position),
// CHORD SPREAD (center voicing, every second note an octave up), CHORD MEMORY (16 learned chords per pattern)
function chordFor(n) {
  const mode = kbs().fold; if (mode < 2 || mode > 4 || n == null) return n == null ? [] : [n];
  const sc = scaleNotes(), root = kbs().root;
  let notes;
  if (sc.length === 12) { const ch = PJ.chords[kbs().shape % PJ.chords.length]; notes = ch[1].map(x => n + x); }
  else {
    const sh = PJ.shapes[kbs().shape % PJ.shapes.length][1], pc = ((n - root) % 12 + 12) % 12;
    let deg = sc.indexOf(pc); if (deg < 0) deg = 0;
    notes = sh.map(x => { const d = deg + x; return n - sc[deg] + sc[d % sc.length] + 12 * Math.floor(d / sc.length); });
  }
  const rootNote = notes[0];
  if (mode >= 3) {   // fold every chord tone into the octave around the center position
    const c = kbCenter();
    notes = notes.map(x => { while (x < c - 6) x += 12; while (x >= c + 6) x -= 12; return x; }).sort((a, b) => a - b);
    if (mode === 4) notes = notes.map((x, i) => i % 2 ? x + 12 : x);
  }
  S.lastChord = notes.slice();
  if (kbs().bass) { const b = rootNote - 12 * kbs().bass; notes = notes.length > 3 ? [b, ...notes.filter(x => x % 12 !== rootNote % 12)] : [b, ...notes]; }
  return notes;
}
function kbCenter() { return kbs().center ?? (60 + 12 * S.kbOct); }
// notes played by TRIG key i in KEYBOARD mode (null: key not playable)
function kbNotes(i) {
  if (kbs().fold === 5) { const c = (pat().chords || [])[i]; return c && c.length ? c.map(x => clamp(x + 12 * S.kbOct, 0, 127)) : null; }
  const n = kbNoteFor(i); return n == null ? null : chordFor(n);
}

// ---------------------------------------------------------------- sequencer editing
function snapTrack() { return deep(curTrack().s); }
function toggleTrig(i, lock) {
  const tr = curTrack(); if (i >= trackLen()) return;
  if (tr.euc[0]) { if (!tr.s[i]) tr.s[i] = { y: 1, l: {} }; return; }
  if (tr.s[i]) { if (lock && tr.s[i].y === 1) tr.s[i].y = 2; else delete tr.s[i]; }
  else tr.s[i] = { y: lock ? 2 : 1, l: {} };
  pat().empty = false; syncPattern();
}
function lenIndexFor(steps) { let best = 0, bd = 1e9; PJ.lenTable.forEach((L, i) => { if (L > 0 && Math.abs(L - steps) < bd) { bd = Math.abs(L - steps); best = i; } }); return best; }
function recordNote(t, step, micro, note, vel) {
  const tr = pat().tr[t], snd = kit().tr[t]; let s = tr.s[step];
  // LIVE REC OVERDUB off (13.7.7): a new note replaces the trig that was there (its notes and locks)
  if (s && s.y === 1 && !J.pers.overdub && S.rec === 'live' && !(S.recSeen && S.recSeen.has(t * 1000 + step))) { delete tr.s[step]; s = null; }
  if (S.rec === 'live') { S.recSeen = S.recSeen || new Set(); S.recSeen.add(t * 1000 + step); clearTimeout(S.recSeenT); S.recSeenT = setTimeout(() => S.recSeen.clear(), 150); }
  if (!s || s.y === 2) { s = tr.s[step] = Object.assign({ l: {} }, s || {}, { y: 1, m: micro }); }
  const useNote = S.kb || S.trigMode !== 0;
  if (useNote) { if (s.n && s.n.length) { if (!s.n.find(x => x[0] === note)) s.n.push([note, vel, tr.tp.len, 0]); } else if (s.l.note != null && s.l.note !== note) { s.n = [[s.l.note, s.l.vel ?? vel, s.l.len ?? tr.tp.len, 0], [note, vel, tr.tp.len, 0]]; delete s.l.note; } else s.l.note = note; }
  if (S.trigMode === 1 || vel !== 100) s.l.vel = vel;
  pat().empty = false;
}
function recordOff(t, step, len16, note) {
  const s = pat().tr[t].s[step]; if (!s) return; const li = lenIndexFor(len16 / 16);
  if (s.n) { const n = s.n.find(x => x[0] === note); if (n) n[2] = li; } else s.l.len = li;
  syncPattern();
}
function shiftTrack(d) { const tr = curTrack(), n = trackLen(), o = {}; for (const i in tr.s) o[((+i + d) % n + n) % n] = tr.s[i]; tr.s = o; syncPattern(); pop('SHIFT ' + (d > 0 ? '→' : '←')); }
function microSet(d, all) {   // 10.8: [TRIG] + [FUNC] + [LEFT]/[RIGHT] micro times every trig of the track
  const tr = curTrack(); let v = 0; (all ? Object.keys(tr.s).map(Number) : S.heldTrigs).forEach(i => { const s = tr.s[i]; if (s) { s.m = clamp((s.m || 0) + d, -23, 23); if (!all || S.heldTrigs.includes(i)) v = s.m; } });
  syncPattern(); pop('µTIME ' + (v > 0 ? '+' : '') + v + '/384');
}
function transposeTrig(d) { const tr = curTrack(); S.heldTrigs.forEach(i => { const s = tr.s[i]; if (!s) return; if (s.n) s.n.forEach(n => n[0] = clamp(n[0] + d, 0, 127)); else s.l.note = clamp((s.l.note ?? tr.tp.note) + d, 0, 127); }); S.edited = true; syncPattern(); const s = tr.s[S.heldTrigs[0]]; if (s) pop('NOTE ' + noteName(s.n ? s.n[0][0] : s.l.note)); }

// copy / paste / clear (6.4, 16)
// paste and clear are undone by repeating the same key combination (6.4)
function undoable(op, ctx, snap, restore) {
  if ((op === 'paste' || op === 'clear') && S.undo && S.undo.op === op && S.undo.ctx === ctx) { S.undo.restore(S.undo.snap); S.undo = null; pop('UNDO ' + op.toUpperCase()); return true; }
  S.undo = (op === 'paste' || op === 'clear') ? { op, ctx, snap: snap(), restore } : null; return false;
}
function cpc(op) {
  const P = pat(), tr = curTrack();
  if (S.menu && S.menu.cpc) return S.menu.cpc(op);
  if (S.heldTrigs.length && S.rec) { // trigs: several held trigs are copied with their relative positions (10.12.5)
    const L = [...S.heldTrigs].sort((a, b) => a - b), i = L[0], n = trackLen();
    S.edited = true;
    if (op === 'copy') { S.clip.trigs = L.map(j => [j - i, deep(tr.s[j] || null)]); S.undo = null; return pop(L.length > 1 ? L.length + ' TRIGS COPIED' : 'TRIG COPIED'); }
    if (undoable(op, 'trig' + J.cur + ':' + S.trk + ':' + L.join(','), () => deep(tr.s), v => { curTrack().s = v; syncPattern(); })) return;
    if (op === 'paste') { if (S.clip.trigs) { S.clip.trigs.forEach(([o, t]) => { const j = i + o; if (j >= n) return; if (t) tr.s[j] = deep(t); else delete tr.s[j]; }); syncPattern(); pop('TRIG PASTED'); } }
    else { L.forEach(j => { if (tr.s[j]) { tr.s[j].l = {}; delete tr.s[j].n; delete tr.s[j].p; } }); syncPattern(); pop('TRIG LOCKS CLEARED'); }
    return;
  }
  if (S.ptnMode && S.ptnTrig != null) { // pattern slots in PTN mode (10.1.1)
    const i = S.bank * 16 + S.ptnTrig; S.ptnCombo = true;
    if (op === 'copy') { S.clip.pat = deep(pat(i)); S.undo = null; return pop('PATTERN ' + patName(i) + ' COPIED'); }
    if (undoable(op, 'ptn' + i, () => deep(J.pats[i] || null), v => { if (v) J.pats[i] = v; else delete J.pats[i]; syncPatternIdx(i); if (i === J.cur) syncPattern(true); })) return;
    if (op === 'paste') { if (S.clip.pat) { J.pats[i] = deep(S.clip.pat); pop('PASTED TO ' + patName(i)); } }
    else { J.pats[i] = newPattern(); pop('PATTERN ' + patName(i) + ' CLEARED'); }
    syncPatternIdx(i); if (i === J.cur) syncPattern(true); save(); return;
  }
  const pk = [...S.held].find(x => /^pg_/.test(x));
  if (pk) { // a parameter page (10.12.5)
    const L = pageItems();
    if (op === 'copy') { S.clip.page = null; S.clip.ppage = { g: S.grp, sub: S.sub[S.grp], v: L.map(it => it ? [it.k, it.get()] : null) }; S.undo = null; return pop('PAGE COPIED'); }
    if (undoable(op, 'pp' + J.cur + ':' + S.trk + ':' + S.grp + S.sub[S.grp], () => L.map(it => it ? it.get() : null), v => pageItems().forEach((it, j) => { if (it && v[j] != null) it.set(v[j]); }))) return;
    if (op === 'paste') { const c = S.clip.ppage; if (c && c.g === S.grp) { L.forEach((it, j) => { if (it && c.v[j] && c.v[j][0] === it.k) it.set(c.v[j][1]); }); pop('PAGE PASTED'); } }
    else resetPage();
    return;
  }
  if (S.held.has('page') && S.rec) {
    const a = S.stepPage * 16; S.pageUsed = true;
    if (op === 'copy') { S.clip.page = {}; for (let i = 0; i < 16; i++) if (tr.s[a + i]) S.clip.page[i] = deep(tr.s[a + i]); S.undo = null; return pop('PAGE COPIED'); }
    if (undoable(op, 'pg' + J.cur + ':' + S.trk + ':' + a, () => deep(tr.s), v => { curTrack().s = v; syncPattern(); })) return;
    S.pageEdited = true; for (let i = 0; i < 16; i++) { if (op === 'paste' && !(S.clip.page && S.clip.page[i])) continue; delete tr.s[a + i]; if (op === 'paste') tr.s[a + i] = deep(S.clip.page[i]); }
    syncPattern(); pop(op === 'paste' ? 'PAGE PASTED' : 'PAGE CLEARED');
    return;
  }
  if (S.held.has('trk')) { // preset of the selected track
    S.trkUsed = true;
    if (op === 'copy') { S.clip.snd = deep(curSound()); S.undo = null; return pop('PRESET COPIED'); }
    const t = S.trk; if (undoable(op, 'snd' + J.cur + ':' + t, () => deep(kit().tr[t]), v => { kit().tr[t] = v; sendSound(t); })) return;
    if (op === 'paste') { if (S.clip.snd) { kit().tr[S.trk] = deep(S.clip.snd); sendSound(S.trk); pop('PRESET PASTED'); } }
    else { kit().tr[S.trk] = newSound(); sendSound(S.trk); pop('PRESET CLEARED'); }
    return;
  }
  if (S.rec === 'grid') { // track sequence
    if (op === 'copy') { S.clip.track = deep(tr); S.undo = null; return pop('TRACK COPIED'); }
    const t = S.trk; if (undoable(op, 'trk' + J.cur + ':' + t, () => deep(pat().tr[t]), v => { pat().tr[t] = v; syncPattern(); })) return;
    if (op === 'paste') { if (S.clip.track) { pat().tr[S.trk] = deep(S.clip.track); syncPattern(); pop('TRACK PASTED'); } }
    else { tr.s = {}; tr.euc[0] = 0; syncPattern(); pop('TRACK CLEARED'); }
    return;
  }
  if (op === 'copy') { S.clip.pat = deep(P); S.undo = null; return pop('PATTERN COPIED'); }
  const c = J.cur; if (undoable(op, 'pat' + c, () => deep(P), v => { J.pats[c] = v; syncPatternIdx(c); if (c === J.cur) syncPattern(true); })) return;
  if (op === 'paste') { if (S.clip.pat) { J.pats[J.cur] = deep(S.clip.pat); syncPattern(true); pop('PATTERN PASTED'); } }
  else { const k = P.kit; J.pats[J.cur] = newPattern(); J.pats[J.cur].kit = k; syncPattern(true); pop('PATTERN CLEARED'); }
}
function sendSound(t) { engineSend({ t: 'snd', tr: t, d: soundJson(kit().tr[t]) }); if (!S.perf) syncPattern(); }

// ---------------------------------------------------------------- transport / patterns
function play() {
  if (S.playing && !S.paused) { engineSend({ t: 'pause' }); S.paused = true; return; }
  if (S.paused) { engineSend({ t: 'resume' }); S.paused = false; return; }
  engineSend({ t: 'bpm', v: curBpm() }); engineSend({ t: 'play' }); S.playing = true; S.paused = false;
}
let stopT = 0;
function stop() {
  const dbl = performance.now() - stopT < 400; stopT = performance.now();
  engineSend({ t: dbl ? 'stopHard' : 'stop' }); S.playing = false; S.paused = false; S.tpos.fill(-1); S.mpos = -1;
  if (S.rec === 'live') S.rec = null; engineSend({ t: 'rec', on: 0 });
  if (S.fill && !S.fillLatch) setFill(false);
}
function selectPattern(i) {
  if (S.songMode) { S.songMode = false; engineSend({ t: 'song', i: J.song, on: 0 }); }
  S.chain = null;
  if (!J.pats[i]) { J.pats[i] = newPattern(); syncPatternIdx(i); }
  if (S.playing) { S.queued = i; engineSend({ t: 'sel', i, cue: 1 }); pop('CUED ' + patName(i)); }
  else { setCur(i); engineSend({ t: 'sel', i, cue: 0 }); pop('PATTERN ' + patName(i)); }
}
function setCur(i) {
  J.cur = i; S.queued = -1; S.bank = i >> 4; S.stepPage = 0; S.heldTrigs = [];
  if (J.tmode === 1) engineSend({ t: 'bpm', v: pat().bpm }); syncMutes(); save();
}
function setChain(L) { L.forEach(i => { if (!J.pats[i]) { J.pats[i] = newPattern(); syncPatternIdx(i); } }); S.chain = L; engineSend({ t: 'chain', l: L }); pop('CHAIN ' + L.map(patName).join(' ').slice(0, 26)); if (!S.playing) setCur(L[0]); }
function setFill(on) { S.fill = on; S.fillOne = false; engineSend({ t: 'fill', on: on ? 1 : 0 }); }
function armFill() { S.fillOne = true; S.fillLatch = false; engineSend({ t: 'fill', on: 2 }); pop('FILL NEXT CYCLE'); }
function selectTrack(t) { S.trk = t; S.heldTrigs = []; engineSend({ t: 'trk', i: t }); pop('TRACK ' + (t + 1) + ' · ' + (kit().tr[t].name || '') + (isMidi(t) ? ' (MIDI)' : '')); }
function toggleMute(t, mode) {
  if ((mode || S.lastMute) === 'g') J.gm ^= 1 << t; else pat().pm ^= 1 << t;
  syncMutes(); save();
}
function tapTempo() {
  const n = performance.now(); S.tapT = S.tapT.filter(x => n - x < 2500); S.tapT.push(n);
  if (S.tapT.length >= 4) { const d = (S.tapT[S.tapT.length - 1] - S.tapT[0]) / (S.tapT.length - 1); setBpm(60000 / d); }
  pop('TAP ' + (S.tapT.length < 4 ? '·'.repeat(S.tapT.length) : curBpm().toFixed(1)));
}
function setBpm(b) { b = clamp(Math.round(b * 10) / 10, 30, 300); if (J.tmode === 1) pat().bpm = b; else J.bpm = b; engineSend({ t: 'bpm', v: b }); save(); if (J.tmode === 1) syncPattern(); else syncGlobals(); }
function tempSave() { S.temp[J.cur] = JSON.stringify(pat()); pop('PATTERN TEMP SAVED'); }
function tempReload() { const s = S.temp[J.cur], sv = s ? null : savedPattern(); if (!s && !sv) return pop('NOTHING TO RELOAD'); J.pats[J.cur] = s ? JSON.parse(s) : fixPattern(deep(sv)); if (S.perf) S.perfKit = deep(pat().kit); syncPattern(true); engineSend({ t: 'reloadKit' }); pop('PATTERN RELOADED'); }
function togglePerform() {
  S.perf = !S.perf;
  if (S.perf) S.perfKit = deep(pat().kit); else { S.perfKit = null; syncPattern(true); engineSend({ t: 'reloadKit' }); }
  engineSend({ t: 'perf', on: S.perf ? 1 : 0 }); pop('PERFORM KIT ' + (S.perf ? 'ON' : 'OFF'));
}
function randomizePage() {
  const L = pageItems(); L.forEach(it => { if (!it || it.k === 'note' || /dest$/.test(it.k)) return; const d = it.def; it.set(clamp(Math.round(d.min + Math.random() * (d.max - d.min)), d.min, d.max)); });
  pop('PAGE RANDOMIZED');
}
function resetPage() { pageItems().forEach(it => { if (it) it.set(it.def.def); }); pop('PAGE RESET'); }
// last saved state of the active pattern: the temp save, else the pattern in the last saved copy of the project
function savedPattern() {
  if (S.temp[J.cur]) return JSON.parse(S.temp[J.cur]);
  const pj = LIB.projects[J.name]; const o = pj && (typeof pj === 'string' ? JSON.parse(pj) : pj);
  return o && o.pats && o.pats[J.cur] ? o.pats[J.cur] : null;
}
function reloadPreset(t) {
  const P = savedPattern(); if (!P) return pop('NO SAVED STATE');
  kit().tr[t] = deep(P.kit.tr[t]); fixSound(kit().tr[t]); sendSound(t); if (!S.perf) syncPattern(true); pop('PRESET RELOADED T' + (t + 1));
}
function reloadPage() {
  const P = savedPattern(); if (!P) return pop('NO SAVED STATE');
  const old = P.kit.tr[S.trk];
  pageItems().forEach(it => { if (!it) return; if (S.grp === 'trig') it.set(P.tr[S.trk].tp[it.k]); else if (old.p[it.k] != null) it.set(old.p[it.k]); });
  pop('PAGE RELOADED');
}

// ---------------------------------------------------------------- live notes
function liveOn(t, note, vel, extra = {}) { engineSend(Object.assign({ t: 'note', tr: t, n: note, v: vel, on: 1 }, extra)); }
function liveOff(t, note) { engineSend({ t: 'note', tr: t, n: note, v: 0, on: 0 }); }
function trackNote(t) { return pat().tr[t].tp.note; }

// ---------------------------------------------------------------- keys
function keyDown(k) {
  wake(); S.held.add(k); dirty = true;
  if (S.naming && S.nameFin) return nameKey(k);
  if (k === 'settings') S.setDownT = performance.now();
  // [SETTINGS] held for a second + [TRIG 1-3]: LED intensity, + [TRIG 9]: LED backlight (13.7.1-2)
  if (/^t\d+$/.test(k) && S.held.has('settings') && performance.now() - (S.setDownT || 0) > 600) {
    const i = +k.slice(1);
    if (i < 3) { J.pers.led = i; applySkin(); save(); pop('LED INTENSITY ' + (i + 1)); }
    else if (i === 8) { J.pers.backlight = (J.pers.backlight ?? 1) ? 0 : 1; applySkin(); save(); pop('BACKLIGHT ' + (J.pers.backlight ? 'ON' : 'OFF')); }
    return;
  }
  if (S.learn && k === 'no') { if (++S.learn.no >= 2) { S.learn = null; pop('MIDI LEARN CANCELLED'); } return; }   // A.2.5: [NO] twice
  if (S.destPend && (k === 'yes' || k === 'no') && !S.menu) { const d = S.destPend; S.destPend = null; if (k === 'no') d.it.set(d.orig); return pop(k === 'yes' ? 'DESTINATION SET' : 'DESTINATION REVERTED'); }
  if (S.selPend && k === 'yes' && !S.menu) return applySel();
  if (S.held.has('tempo') && k === 'yes') { J.metro.on = J.metro.on ? 0 : 1; syncGlobals(); return pop('METRONOME ' + (J.metro.on ? 'ON' : 'OFF')); }
  if (S.menu && S.menu.key && S.menu.key(k, true) !== false) return;
  if (k === 'func') { S.func = true; return; }
  if (/^t\d+$/.test(k)) return trigDown(+k.slice(1));
  const F = S.func && !(S.rec === 'step' && (k === 'yes' || k === 'no'));   // 10.5: FUNC+YES / FUNC+NO do not save / reload in STEP RECORDING
  // PTN mode (10.1.1): [PTN], then [LEFT]/[RIGHT] for the bank and a [TRIG] key for the pattern; [TRIG]+[RECORD]/[STOP]/[PLAY] copy, paste, clear
  if (S.ptnMode) {
    if (S.ptnTrig != null && ['rec', 'stop', 'play'].includes(k)) return cpc({ rec: 'copy', stop: 'paste', play: 'clear' }[k]);
    if (k === 'left' || k === 'right') { S.bank = clamp(S.bank + (k === 'left' ? -1 : 1), 0, 7); return pop('BANK ' + BANKS[S.bank]); }
    if (k === 'yes' && S.func) { S.ptnMode = false; return openChainCreator(); }
    if (k === 'no' || k === 'ptn') { S.ptnMode = false; S.ptnTrig = null; if (k === 'ptn') S.ptnExit = true; return; }
  }
  if (S.lchain && (k === 'left' || k === 'right')) { S.bank = clamp(S.bank + (k === 'left' ? -1 : 1), 0, 7); return pop('BANK ' + BANKS[S.bank]); }
  // combos with held keys
  if (S.held.has('trk') && ['rec', 'stop', 'play'].includes(k)) return cpc({ rec: 'copy', stop: 'paste', play: 'clear' }[k]);
  if (S.heldTrigs.length && S.rec && ['rec', 'stop', 'play'].includes(k)) return cpc({ rec: 'copy', stop: 'paste', play: 'clear' }[k]);
  if (S.held.has('page') && S.rec && ['rec', 'stop', 'play'].includes(k)) return cpc({ rec: 'copy', stop: 'paste', play: 'clear' }[k]);
  const pk = [...S.held].find(x => /^pg_/.test(x) && x !== k);
  if (pk && ['rec', 'stop', 'play'].includes(k)) { S.pkUsed = true; return cpc({ rec: 'copy', stop: 'paste', play: 'clear' }[k]); }
  if (pk && k === 'yes') { S.pkUsed = true; return randomizePage(); } if (pk && k === 'no') { S.pkUsed = true; return reloadPage(); }
  if (S.held.has('preset') && S.perf && k === 'no') { engineSend({ t: 'reloadKit' }); S.perfKit = deep(pat().kit); return pop('KIT RELOADED'); }
  if (S.held.has('preset') && S.perf && k === 'yes') return openKitSave();
  if (S.held.has('trk') && k === 'no' && !S.trkSnap && [...S.held].some(x => /^t\d+$/.test(x))) return reloadPreset(S.trk);   // [TRK]+[TRIG]+[NO]
  if (S.held.has('trk') && k === 'no' && S.trkSnap) { const K = kit(); S.trkSnap.forEach((p, t) => { K.tr[t].p = p; sendSound(t); }); S.trkSnap = null; return pop('CONTROL ALL REVERTED'); }
  if (S.knobDown && S.knobDown.dataset.e != null && k === 'no' && S.rec !== 'live') return knobReset(+S.knobDown.dataset.e);
  if (S.held.has('song') && S.songMode) { S.songBuf = true; if (k === 'left') { S.rowLoop = !S.rowLoop; engineSend({ t: 'rowLoop', on: S.rowLoop ? 1 : 0 }); return pop(S.rowLoop ? 'ROW LOOP ON' : 'ROW LOOP OFF'); } if (k === 'up' || k === 'down') { const n = (J.songs[J.song] || { rows: [1] }).rows.length; S.songRow = clamp(S.songRow + (k === 'up' ? -1 : 1), 0, n - 1); engineSend({ t: 'songLoc', r: S.songRow }); return pop('SONG ROW ' + (S.songRow + 1)); } }
  if (S.held.has('ptn') && (k === 'left' || k === 'right')) { S.ptnUsed = true; S.bank = clamp(S.bank + (k === 'left' ? -1 : 1), 0, 7); return pop('BANK ' + BANKS[S.bank]); }
  if ((S.held.has('ptn') || S.held.has('trk')) && (k === 'plus' || k === 'minus')) {
    const d = (k === 'plus' ? 1 : -1) * (F ? 12 : 1);
    // pattern transpose (10.12.8-9): shown while [PTN] is held, takes effect when it is released
    if (S.held.has('ptn')) { S.ptrPend = clamp((S.ptrPend ?? pat().kit.ptr) + d, -36, 36); S.ptnUsed = true; return pop('PATTERN TRANSPOSE ' + (S.ptrPend > 0 ? '+' : '') + S.ptrPend, 5000); }
    S.trkUsed = true; S.ttPend = clamp((S.ttPend ?? curTrack().tt) + d, -36, 36); return pop('TRACK TRANSPOSE ' + (S.ttPend > 0 ? '+' : '') + S.ttPend, 5000);   // 10.12.7
  }
  if (S.held.has('page') && S.rec && (k === 'left' || k === 'right')) { S.stepPage = clamp(S.stepPage + (k === 'left' ? -1 : 1), 0, Math.ceil(trackLen() / 16) - 1); S.pageUsed = true; return; }
  if (S.held.has('page') && S.rec && k === 'no') { S.pageUsed = true; S.pageLoop = 0; engineSend({ t: 'pageLoop', m: 0 }); return pop('ALL PAGES PLAY'); }
  if (S.held.has('page') && k === 'yes' && !S.rec) { S.fillLatchPend = true; return; }
  if (S.heldTrigs.length && S.rec) {
    if (k === 'left' || k === 'right') { S.edited = true; return microSet(k === 'left' ? -1 : 1, S.func); }
    if (k === 'plus' || k === 'minus') return transposeTrig((k === 'plus' ? 1 : -1) * (S.func ? 12 : 1));
    if (k === 'yes') { const s = curTrack().s[S.heldTrigs[0]]; if (s) { const n = s.n ? s.n[0][0] : s.l.note ?? curTrack().tp.note; liveOn(S.trk, n, s.l.vel ?? curTrack().tp.vel, { lk: s.l, pool: s.p ?? -1 }); setTimeout(() => liveOff(S.trk, n), 300); } S.edited = true; return; }
    if (k === 'preset') { openPresetSave(true); return; }
    if (k === 'note' && S.rec === 'grid') { S.edited = true; return openNoteEdit(); }
  }
  if (S.rec === 'live' && S.held.has('rec') && k === 'play') { S.recQ = !S.recQ; engineSend({ t: 'rec', on: 1, q: S.recQ ? 1 : 0 }); return pop('QUANTIZE LIVE REC ' + (S.recQ ? 'ON' : 'OFF')); }
  if (S.held.has('rec') && k === 'play') { S.rec = 'live'; engineSend({ t: 'rec', on: 1, q: S.recQ ? 1 : 0 }); if (!S.playing) play(); S.recUsed = true; return; }
  if (S.held.has('rec') && k === 'stop') { S.recUsed = true; if (S.rec === 'step' && S.recStepT && performance.now() - S.recStepT < 1500) { S.stepJump = !S.stepJump; return pop('STEP REC ' + (S.stepJump ? 'JUMP' : 'STANDARD')); } S.rec = 'step'; S.stepPos = 0; S.recStepT = performance.now(); engineSend({ t: 'rec', on: 0 }); return pop('STEP REC ' + (S.stepJump ? 'JUMP' : 'STANDARD')); }

  if (F) {
    switch (k) {
      case 'rec': return cpc('copy'); case 'stop': return cpc('paste'); case 'play': return cpc('clear');
      case 'yes': return tempSave(); case 'no': return tempReload();
      case 'preset': return togglePerform();
      case 'settings': saveNow(); saveProjectAs(J.name, true); return pop('PROJECT SAVED');
      case 'voice': { const u = pat().vc.uni[S.trk]; u[0] = u[0] ? 0 : 1; syncPattern(); return pop('UNISON ' + (u[0] ? 'ON' : 'OFF')); }
      case 'tempo': return tapTempo();
      case 'pg_trig': return openQuantize(); case 'pg_syn': return openMachine(); case 'pg_fltr': return openSetup();
      case 'pg_amp': return openEuclid(); case 'pg_fx': S.grp = 'sfx'; return; case 'pg_mod': S.grp = 'mix'; return;
      case 'kb': S.kbUsed = true; S.kbWas = S.kb; return openKbSetup(); case 'arp': { if (isMidi()) return pop('ARP: AUDIO TRACKS ONLY'); const a = curSound().arp; a.m = a.m ? 0 : (a.lastM || 2); if (a.m) a.lastM = a.m; sendSound(S.trk); return pop('ARP ' + (a.m ? 'ON' : 'OFF')); }
      case 'trk': { if (S.mute) { const dbl = performance.now() - (S.muteT || 0) < 400; if (dbl && S.mute === 'g') { S.mute = 'p'; S.lastMute = 'p'; } else S.mute = null; } else { S.mute = S.lastMute; } S.muteT = performance.now(); S.trkUsed = true; return; }
      case 'ptn': S.ptnUsed = true; return openBankSelect(); case 'song': return openSongEdit();
      case 'page': return openPageSetup();
      case 'up': case 'down': return openTrigMode();
      case 'left': case 'right': if (S.rec === 'grid') return shiftTrack(k === 'left' ? -1 : 1); break;
      case 'plus': case 'minus': S.ttPend = clamp((S.ttPend ?? curTrack().tt) + (k === 'plus' ? 1 : -1), -36, 36); return pop('TRACK TRANSPOSE ' + (S.ttPend > 0 ? '+' : '') + S.ttPend, 5000);
    }
  }
  switch (k) {
    case 'play': if (S.rec === 'live') { S.rec = null; engineSend({ t: 'rec', on: 0 }); return; } return play();
    case 'stop': return stop();
    case 'rec': S.recUsed = false; return;
    case 'kb': S.kbUsed = false; S.kbWas = S.kb; S.kb = true; return;   // leaves on release unless used for a combo
    case 'preset': return openPresetMenu(); case 'settings': return openSettings(); case 'voice': return openVoice(); case 'tempo': return openTempo();
    case 'note': if ((J.pers.nedit || 0) === 1 && !S.rec && !S.held.has('rec')) return pop('NOTE EDIT: HOLD REC'); return openNoteEdit(); case 'arp': return openArp();
    case 'trk': S.trkUsed = false; S.trkSnap = null; return;
    case 'ptn': S.ptnBuf = []; S.ptnUsed = false; return;
    case 'song': S.songBuf = false; return;
    case 'page':
      S.pageUsed = false; S.pageDownT = performance.now();
      if (!S.rec) {
        if (S.trigMode === 3) { S.poolPage = (S.poolPage + 1) % 8; S.pageUsed = true; return pop('POOL ' + (S.poolPage * 16 + 1) + '-' + (S.poolPage * 16 + 16)); }   // 8.5.4 PRESET POOL pages
        if (S.held.has('yes')) { S.pageUsed = true; return armFill(); }                    // [YES] + [PAGE]: one pattern cycle
        if (S.fill || S.fillOne) { const was = S.fillOne && !S.fill; setFill(false); S.pageUsed = true; return pop(was ? 'FILL CANCELLED' : 'FILL OFF'); }
        setFill(true);                                                                       // held: FILL while [PAGE] is held
      }
      return;
    case 'yes': return;
    case 'no':
      if (S.rec === 'step' && !S.heldTrigs.length) { const tr = curTrack(); if (tr.s[S.stepPos]) { delete tr.s[S.stepPos]; syncPattern(); } stepAdvance(1); return; }   // 10.5: remove / rest
      return;
    case 'left': case 'right':
      if (S.rec === 'step') { S.stepPos = clamp(S.stepPos + (k === 'left' ? -1 : 1), 0, trackLen() - 1); S.stepPage = S.stepPos >> 4; return; }
      if (S.playing) engineSend({ t: 'nudge', f: k === 'left' ? .9 : 1.1 });
      return;
    case 'up': case 'down':
      if (S.kb && !J.pers.udNav) { S.kbOct = clamp(S.kbOct + (k === 'up' ? 1 : -1), -5, 4); pop('OCTAVE ' + S.kbOct); return; }
      // U/D KEY MODE (13.7.4): the parameter group's pages
      { const n = pageCount(); if (n > 1) S.sub[S.grp] = clamp(S.sub[S.grp] + (k === 'up' ? -1 : 1), 0, n - 1); }
      return;
    case 'plus': case 'minus': if (S.kb && (kbs().fold === 3 || kbs().fold === 4)) {
      const d = k === 'plus' ? 1 : -1, c = kbCenter();
      if (S.held.has('kb')) kbSet('center', clamp(c + d, 24, 108));
      else { const L = (S.lastChord || []).map(x => x - c).filter(x => d > 0 ? x > 0 : x < 0).sort((a, b) => d > 0 ? a - b : b - a); kbSet('center', clamp(c + (L.length ? L[0] : 4 * d), 24, 108)); }
      S.kbUsed = true; return pop('CENTER ' + noteName(kbCenter()));
    }
    if (S.kb) { S.kbOct = clamp(S.kbOct + (k === 'plus' ? 1 : -1), -5, 4); pop('OCTAVE ' + (S.kbOct > 0 ? '+' : '') + S.kbOct); } return;
  }
  if (/^pg_/.test(k)) {
    const g = k.slice(3); S.pkUsed = false;
    if (S.grp === g) S.sub[g] = (S.sub[g] + 1) % pageCount(); else { S.grp = g; if (!J.pers.remember) S.sub[g] = 0; }
    S.pkDown = performance.now(); setTimeout(() => { if (S.held.has(k)) { S.showAll = true; dirty = true; } }, 450);
  }
}
function keyUp(k) {
  S.held.delete(k); dirty = true;
  if (S.naming && S.nameFin) return nameKeyUp(k);
  if (S.menu && S.menu.key && S.menu.key(k, false) !== false) { if (k === 'func') { S.func = false; funcReleased(); } return; }
  if (k === 'func') { S.func = false; funcReleased(); if (S.mutePrep) { for (let t = 0; t < 16; t++) if (S.mutePrep >> t & 1) toggleMute(t, S.mute); S.mutePrep = 0; } return; }
  if (/^t\d+$/.test(k)) return trigUp(+k.slice(1));
  if (/^pg_/.test(k)) S.showAll = false;
  if (k === 'rec' && !S.recUsed) {   // [RECORD]: GRID RECORDING on/off; from LIVE RECORDING it switches to GRID RECORDING (10.4)
    if (S.rec === 'live') { S.rec = 'grid'; engineSend({ t: 'rec', on: 0 }); } else { S.rec = S.rec ? null : 'grid'; if (!S.rec) engineSend({ t: 'rec', on: 0 }); }
    S.heldTrigs = [];
  }
  if (k === 'kb') { if (S.kbUsed) S.kb = S.kbWas; else if (S.kbWas && !S.func) S.kb = false; }   // [KEYBOARD] held for a combo keeps the previous mode
  if (k === 'trk') { S.trkSnap = null; applyTrackTranspose(); }
  if (k === 'ptn') {
    if (S.ptrPend != null) { pat().kit.ptr = S.ptrPend; S.ptrPend = null; syncPattern(); pop('PATTERN TRANSPOSE ' + pat().kit.ptr); }
    if (S.ptnBuf.length) {
      const held = S.ptnHeld && S.held.has('t' + S.ptnHeld);
      if (S.ptnBuf.length === 1 && held) { S.lchain = [S.ptnBuf[0]]; S.lchainHeld = new Set([S.ptnHeld]); }   // legacy chain (10.1.3)
      else if (S.ptnBuf.length === 1) selectPattern(S.ptnBuf[0]); else setChain(S.ptnBuf);
      S.ptnBuf = [];
    } else if (!S.ptnUsed && !S.ptnExit) { S.ptnMode = true; S.ptnTrig = null; pop('SELECT PATTERN', 900); }
    S.ptnExit = false;
  }
  if (k === 'page') {
    if (S.rec === 'grid' && !S.pageUsed) { const np = Math.ceil(trackLen() / 16); S.stepPage = (S.stepPage + 1) % np; }
    if (!S.rec) { if (S.fillLatchPend && S.held.has('yes') && S.fill) { S.fillLatch = true; pop('FILL LATCHED'); } else if (S.fill && !S.fillLatch && !S.fillOne) setFill(false); }
    S.fillLatchPend = false;
  }
  if (k === 'yes') S.fillLatchPend = false;
  if (k === 'left' || k === 'right') { if (S.playing && S.rec !== 'step') engineSend({ t: 'nudge', f: 1 }); }
  if (k === 'song' && !S.songBuf && S.songMode && performance.now() - (S.songT || 0) < 400) openSongEdit();
  if (k === 'song') S.songT = performance.now();
}
function funcReleased() { applyTrackTranspose(); if (S.tempoPrep != null) { setBpm(S.tempoPrep); S.tempoPrep = null; pop('TEMPO ' + curBpm().toFixed(1)); } }
function applyTrackTranspose() { if (S.ttPend == null) return; curTrack().tt = S.ttPend; S.ttPend = null; syncPattern(); pop('TRACK TRANSPOSE ' + (curTrack().tt > 0 ? '+' : '') + curTrack().tt); }
// STEP RECORDING (10.5): STANDARD advances one step, JUMP advances by the trig LEN and locks LEN on every trig
function jumpSteps() { const L = PJ.lenTable[curTrack().tp.len]; return Math.max(1, Math.round(L > 0 ? L * 16 : 1)); }
function stepAdvance(n) { S.stepPos = (S.stepPos + (n ?? (S.stepJump ? jumpSteps() : 1))) % trackLen(); S.stepPage = S.stepPos >> 4; }
function stepTrig(t, extra) {
  const tr = pat().tr[t], pos = S.stepPos; let s = tr.s[pos];
  if (!s || s.y === 2) s = tr.s[pos] = Object.assign({ l: {} }, s || {}, { y: 1 });   // locks that were there stay (10.5)
  if (extra) Object.assign(s, extra);
  if (S.stepJump && t === S.trk) s.l.len = curTrack().tp.len;
  pat().empty = false; return s;
}
function lenFromMs(ms) { return lenIndexFor(ms / (60000 / curBpm() / 4) / 16); }
function trigDown(i) {
  const now = performance.now();
  if (S.held.has('kb')) S.kbUsed = true;
  if (S.held.has('trk')) {
    S.trkUsed = true;
    if ((J.pers.trkSel || 0) === 3 && !S.rec) { const n = trackNote(i); liveHeld[i] = { t: i, notes: [n] }; liveOn(i, n, 100); S.hit[i] = performance.now() + 120; return; }   // INVERTED
    selectTrack(i); return;
  }
  if (S.ptnMode) { S.ptnTrig = i; S.ptnCombo = false; return; }
  if (S.lchain) { if (S.lchainHeld.size) { S.lchain.push(S.bank * 16 + i); pop('CHAIN ' + S.lchain.map(patName).join(' ').slice(-26)); } S.lchainHeld.add(i); return; }
  if (S.held.has('ptn')) { S.ptnBuf.push(S.bank * 16 + i); S.ptnHeld = i; S.ptnUsed = true; return; }
  if (S.held.has('song')) { S.songBuf = true; return selectSong(i); }
  if (S.held.has('page') && S.rec) {
    const np = Math.ceil(trackLen() / 16); S.pageUsed = true;
    if (i < 8) { if (i < np) S.stepPage = i; return; }
    if (i - 8 < np) { S.pageLoop = (S.pageLoop || 0) ^ (1 << (i - 8)); engineSend({ t: 'pageLoop', m: S.pageLoop }); pop(S.pageLoop ? 'LOOP PAGES ' + [...Array(8).keys()].filter(b => S.pageLoop >> b & 1).map(b => b + 1).join(' ') : 'ALL PAGES PLAY'); }   // 10.3 page loop
    return;
  }
  if (S.mute) { if (S.func) { S.mutePrep ^= 1 << i; } else toggleMute(i, S.mute); return; }
  if (S.rec === 'live' && S.held.has('no')) { (S.erase = S.erase || new Set()).add(i); return; }   // 10.12.1: [NO] + [TRIG] erases in time
  if (S.func && !S.rec) { S.mutePrep = 0; toggleMute(i, S.lastMute); pop('QUICK MUTE T' + (i + 1)); return; }
  if (S.rec === 'grid') {
    const si = S.stepPage * 16 + i, tr = curTrack();
    if (si >= trackLen()) return;
    S.heldTrigs.push(si); S.edited = false; S.trigPress[i] = { t: now, added: false, si }; S.plock = null; S.extGrid = false;
    if (!tr.s[si] || (S.func && tr.s[si].y === 1)) { toggleTrig(si, S.func); S.trigPress[i].added = true; }
    return;
  }
  if (S.rec === 'step') {
    const si = S.stepPage * 16 + i;
    (S.stepT = S.stepT || {})[i] = now;
    if (S.func) {   // [FUNC] + [TRIG]: a note trig on that track (PRESET POOL mode: on the active track with that pool preset)
      if (S.trigMode === 3) { const pl = S.poolPage * 16 + i; if (!J.pool[pl]) return; stepTrig(S.trk, { p: pl }); liveOn(S.trk, trackNote(S.trk), 100, { pool: pl }); setTimeout(() => liveOff(S.trk, trackNote(S.trk)), 200); }
      else { stepTrig(i); liveOn(i, trackNote(i), 100); setTimeout(() => liveOff(i, trackNote(i)), 200); S.hit[i] = now + 120; }
      S.stepTrigKey = i; syncPattern(); return;
    }
    if (S.kb && S.trigMode === 0) { const ns = kbNotes(i); if (!ns) return; (S.kbStep = S.kbStep || {})[i] = ns; S.kbStepPos = S.stepPos; ns.forEach(x => { recordNote(S.trk, S.stepPos, 0, x, 100); liveOn(S.trk, x, 100); }); if (S.stepJump) stepTrig(S.trk); S.kbDown.add(i); syncPattern(); return; }
    S.stepPos = si; S.heldTrigs = [si]; return;
  }
  // playing modes
  playTrigKey(i, true);
}
function trigUp(i) {
  if (S.ptnMode && S.ptnTrig === i) { const p = S.bank * 16 + i; S.ptnTrig = null; if (!S.ptnCombo) { S.ptnMode = false; selectPattern(p); } return; }
  if (S.lchain) { S.lchainHeld.delete(i); if (!S.lchainHeld.size) { const L = S.lchain; S.lchain = null; if (L.length > 1) setChain(L); else selectPattern(L[0]); } return; }
  if (S.erase && S.erase.has(i)) { S.erase.delete(i); return; }
  if (S.rec === 'grid') {
    const p = S.trigPress[i]; S.heldTrigs = S.heldTrigs.filter(x => !p || x !== p.si);
    if (p && !p.added && !S.edited && !S.knobTouched && performance.now() - p.t < 500) toggleTrig(p.si, false);
    delete S.trigPress[i]; if (!S.heldTrigs.length) { S.knobTouched = false; S.edited = false; S.plock = null; }
    return;
  }
  if (S.rec === 'step') {
    const dur = performance.now() - ((S.stepT || {})[i] || performance.now()), lockLen = S.held.has('yes');
    if (S.stepTrigKey === i) {   // FUNC+TRIG trig placed: [YES] held locks the length to the press time
      S.stepTrigKey = null; const t = S.trigMode === 3 ? S.trk : i, s = pat().tr[t].s[S.stepPos]; if (s && lockLen) s.l.len = lenFromMs(dur);
      stepAdvance(); syncPattern(); return;
    }
    if (S.kb && S.kbDown.has(i)) {
      S.kbDown.delete(i); ((S.kbStep || {})[i] || []).forEach(x => liveOff(S.trk, x));
      if (lockLen) { const s = curTrack().s[S.kbStepPos]; if (s) { const li = lenFromMs(dur); if (s.n) s.n.forEach(n => n[2] = li); else s.l.len = li; } }
      if (!S.kbDown.size) { stepAdvance(); syncPattern(); }
      return;
    }
    S.heldTrigs = S.heldTrigs.filter(x => x !== S.stepPage * 16 + i); return;
  }
  playTrigKey(i, false);
}
// external MIDI notes on the auto channel (10.3, 10.5): set note/velocity of held trigs, step record, NOTE EDIT / CHORD LEARN
function onExtNote(n, v, on) {
  if (S.menu && S.menu.extNote) { S.menu.extNote(n, v, on); dirty = true; return; }
  if (S.rec === 'grid' && S.heldTrigs.length && on) {
    const tr = curTrack();
    S.heldTrigs.forEach(i => { let s = tr.s[i]; if (!s) return; if (s.y === 2) s.y = 1;
      if (!S.extGrid) { delete s.n; s.l.note = n; s.l.vel = v; }   // the first note sets TRIG VELOCITY for all notes on the trig
      else { if (!s.n) s.n = [[s.l.note ?? tr.tp.note, s.l.vel ?? v, s.l.len ?? tr.tp.len, 0]]; delete s.l.note; if (!s.n.find(x => x[0] === n) && s.n.length < 16) s.n.push([n, s.n[0][1], s.n[0][2], 0]); } });
    S.extGrid = true; S.edited = true; syncPattern(); return;
  }
  if (S.rec === 'step') {
    S.extHeld = S.extHeld || new Map();
    if (on) {
      if (!S.extHeld.size) { S.extPos = S.stepPos; S.extFirst = true; }
      const s = stepTrig(S.trk), tr = curTrack();
      if (S.extFirst) { delete s.n; s.l.note = n; if (!S.func) s.l.vel = v; S.extFirst = false; }   // FUNC held: velocity from the VEL parameter
      else { if (!s.n) s.n = [[s.l.note ?? tr.tp.note, s.l.vel ?? tr.tp.vel, s.l.len ?? tr.tp.len, 0]]; delete s.l.note; if (!s.n.find(x => x[0] === n)) s.n.push([n, S.func ? tr.tp.vel : v, s.n[0][2], 0]); }
      S.extHeld.set(n, performance.now()); syncPattern();
    } else if (S.extHeld.has(n)) {
      const t0 = S.extHeld.get(n); S.extHeld.delete(n);
      if (S.held.has('yes')) { const s = curTrack().s[S.extPos]; if (s) { const li = lenFromMs(performance.now() - t0); if (s.n) s.n.forEach(x => x[2] = li); else s.l.len = li; } }
      if (!S.extHeld.size) { stepAdvance(); syncPattern(); }
    }
  }
}
const liveHeld = {};
function playTrigKey(i, on) {
  if (on) {
    let t = S.trk, notes, vel = 100, extra = {};
    if (S.kb && S.trigMode === 0) { notes = kbNotes(i); if (!notes) return; S.kbDown.add(i); }
    else if (S.trigMode === 1) { notes = [trackNote(t)]; vel = i === 15 ? 127 : (i + 1) * 8; }
    else if (S.trigMode === 2) { notes = [trackNote(t)]; extra.rr = i; }
    else if (S.trigMode === 3) { notes = [trackNote(t)]; extra.pool = S.poolPage * 16 + i; if (!J.pool[extra.pool]) return; }
    else {
      // TRK SELECT (13.7.9): NORMAL select + play, SILENT select only, MANUAL play only, INVERTED select only ([TRK]+[TRIG] plays)
      const ts = J.pers.trkSel || 0;
      if (ts === 0 || ts === 1 || ts === 3) { if (S.trk !== i) { S.trk = i; S.heldTrigs = []; engineSend({ t: 'trk', i }); } }
      if (ts === 1 || ts === 3) { dirty = true; return; }
      t = i; notes = [trackNote(i)];
    }
    liveHeld[i] = { t, notes };
    notes.forEach(n => liveOn(t, n, vel, extra));
    S.hit[t] = performance.now() + 120;
  } else {
    const h = liveHeld[i]; if (!h) return; delete liveHeld[i]; S.kbDown.delete(i);
    h.notes.forEach(n => liveOff(h.t, n));
  }
}

// ---------------------------------------------------------------- engine events
function onEvents(list) {
  for (const e of list) {
    const [ty, a, b, c, d] = e;
    switch (ty) {
      case 0: S.tpos[a] = b; if (S.rec === 'live' && S.held.has('no') && S.playing) liveErase(a, b); if (a === S.trk && S.rec && S.playing && J.pers.follow !== 0 && !S.heldTrigs.length && !S.held.has('page')) { const pg = b >> 4; if (pg !== S.stepPage && J.pers.follow) S.stepPage = pg; } break;
      case 1: if (a !== S.mpos) S.rowSteps = (S.rowSteps || 0) + 1; S.mpos = a; break;
      case 2: S.hit[a] = performance.now() + 110; break;
      case 3: if (a !== J.cur) setCur(a); S.queued = b; if (c >= 0) S.chainPos = c; break;
      case 4: if (b !== S.songRow || c !== S.songRep) S.rowSteps = 0; S.songRow = b; S.songRep = c; break;
      case 5: S.playing = false; pop('SONG END'); break;
      case 6: if (S.rec === 'live') { recordNote(a, b, c, d, e[5]); syncPattern(); } break;
      case 7: if (S.rec === 'live') recordOff(a, b, c, d); break;
      case 8: S.voiceMask = [a, b, c]; S.gr = d / 10; break;
      case 9: break;
      case 12: S.fill = !!a; if (!a) S.fillOne = false; break;
      case 13: onExtNote(a, b, !!c); break;
      case 14: tapTempo(); break;
      case 11: if (a === 0) { S.playing = false; S.paused = false; S.tpos.fill(-1); } else if (a === 1) { S.playing = true; S.paused = false; } else S.paused = true; break;
    }
  }
  dirty = true;
}
function onMeters() { }
// LIVE RECORDING (10.12.1): [NO] + [TRIG] erases the trigs of that track as the playhead reaches them; [NO] + knob erases that lock
function liveErase(t, step) {
  const tr = pat().tr[t]; let ch = false;
  if (S.erase && S.erase.has(t) && tr.s[step]) { delete tr.s[step]; ch = true; }
  if (t === S.trk && S.knobDown && S.knobDown.dataset.e != null) {
    const it = pageItems()[+S.knobDown.dataset.e], s = tr.s[step];
    if (it && s && s.l && s.l[it.k] != null) { delete s.l[it.k]; if (s.y === 2 && !Object.keys(s.l).length) delete tr.s[step]; ch = true; }
  }
  if (ch) syncPattern();
}
// naming screen: [SETTINGS] creates a random name (6.5)
// NAMING SCREEN (6.5): [LEFT]/[RIGHT] cursor, [UP]/[DOWN] or LEVEL/DATA select the character, [FUNC]+[NO] erases,
// [FUNC]+[YES] inserts a space, [SETTINGS] makes a random name; hold [FUNC] for the pop-up of all characters, pick with
// the arrows and release [FUNC] to insert; [FUNC]+[RECORD]/[STOP]/[PLAY] copy / paste / clear the name
const NAME_CH = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.!?#&+=/()*%@<>:';
function nameState() { const inp = $('#nameInp'); return { inp, v: inp.value.toUpperCase(), c: inp.selectionStart ?? inp.value.length }; }
function nameSet(v, c) { const inp = $('#nameInp'); inp.value = v.slice(0, 15); c = clamp(c, 0, inp.value.length); inp.setSelectionRange(c, Math.min(c + 1, inp.value.length)); }
function nameChar(d) { const { v, c } = nameState(); const ch = v[c] || ' '; let j = NAME_CH.indexOf(ch); if (j < 0) j = 0; const n = NAME_CH[(j + d + NAME_CH.length) % NAME_CH.length]; nameSet(v.slice(0, c) + n + v.slice(c + 1), c); }
function namePopDraw() {
  const el = $('#namePop'); if (!el) return; el.classList.toggle('on', !!S.namePop);
  if (S.namePop) el.innerHTML = [...NAME_CH].map((ch, i) => `<span class="${i === S.namePop.i ? 'hl' : ''}">${ch === ' ' ? '␣' : ch.replace('<', '&lt;').replace('>', '&gt;')}</span>`).join('');
}
function nameKey(k) {
  const { v, c } = nameState();
  if (k === 'func') { S.func = true; S.namePop = { i: Math.max(0, NAME_CH.indexOf(v[c] || 'A')), moved: false, combo: false }; namePopDraw(); return; }
  if (S.func && S.namePop && ['up', 'down', 'left', 'right'].includes(k)) { const P = S.namePop; P.moved = true; P.i = (P.i + { left: -1, right: 1, up: -10, down: 10 }[k] + NAME_CH.length) % NAME_CH.length; namePopDraw(); return; }
  if (S.func && k === 'no') { if (S.namePop) S.namePop.combo = true; const at = c > 0 ? c - 1 : 0; nameSet(v.slice(0, at) + v.slice(at + 1), at); return; }
  if (S.func && k === 'yes') { if (S.namePop) S.namePop.combo = true; nameSet(v.slice(0, c) + ' ' + v.slice(c), c + 1); return; }
  if (S.func && (k === 'rec' || k === 'stop' || k === 'play')) { if (S.namePop) S.namePop.combo = true; if (k === 'rec') { S.clip = S.clip || {}; S.clip.name = v; pop('NAME COPIED'); } else if (k === 'stop' && S.clip && S.clip.name != null) nameSet(S.clip.name, S.clip.name.length); else if (k === 'play') nameSet('', 0); return; }
  if (k === 'yes') return S.nameFin(true);
  if (k === 'no') return S.nameFin(false);
  if (k === 'settings') { nameRandom(); return; }
  if (k === 'left' || k === 'right') { const n = clamp(c + (k === 'left' ? -1 : 1), 0, Math.min(14, v.length)); if (n >= v.length && k === 'right') nameSet(v + ' ', n); else nameSet(v, n); return; }
  if (k === 'up' || k === 'down') { nameChar(k === 'up' ? 1 : -1); return; }
}
function nameKeyUp(k) {
  if (k !== 'func') return; S.func = false; const P = S.namePop; S.namePop = null; namePopDraw();
  if (P && P.moved && !P.combo) { const { v, c } = nameState(); nameSet(v.slice(0, c) + NAME_CH[P.i] + v.slice(c + 1), c + 1); }
}
function nameRandom() {
  const A = ['DARK', 'SOFT', 'COLD', 'WARM', 'DEEP', 'NEON', 'IRON', 'GLASS', 'DUST', 'VELVET', 'LUNAR', 'ACID', 'HOLLOW', 'SILVER'], B = ['BELL', 'PAD', 'BASS', 'KEYS', 'WAVE', 'PULSE', 'DRIFT', 'SWARM', 'TONE', 'LEAD', 'HAZE', 'BLOOM', 'ECHO', 'RIDGE'];
  const inp = $('#nameInp'); if (inp) inp.value = A[Math.random() * A.length | 0] + ' ' + B[Math.random() * B.length | 0];
}

// ---------------------------------------------------------------- computer keyboard
const KEYMAP = { ' ': 'play', Enter: 'yes', Escape: 'no', Backspace: 'no', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', r: 'rec', k: 'kb', p: 'page', '=': 'plus', '-': 'minus', '.': 'stop', t: 'trk', n: 'note', a: 'arp' };
const TRIGKEYS = '1234567890'.split('').concat(['q', 'w', 'e', 'y', 'u', 'i']);
function onKey(e, down) {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
  if (e.metaKey || e.ctrlKey) return;
  let k = null;
  if (e.key === 'Shift') k = 'func';
  else if (e.code === 'Space') k = S.playing && down ? 'stop' : 'play';
  else if (KEYMAP[e.key] && e.key !== ' ') k = KEYMAP[e.key];
  else { const i = TRIGKEYS.indexOf(e.key.toLowerCase()); if (i >= 0) k = 't' + i; }
  if (!k) return;
  e.preventDefault();
  if (down) { if (e.repeat) return; if (e.code === 'Space') { k = S.playing ? 'stop' : 'play'; S.spaceK = k; } keyDown(k); }
  else { if (e.code === 'Space') k = S.spaceK || 'play'; keyUp(k); }
  pressVis(k, down);
}
function pressVis(k, down) { const el = $(`[data-k="${k}"]`); if (el) el.classList.toggle('dn', down); }
function wake() { S.lastInput = performance.now(); if (S.saver) { S.saver = false; dirty = true; } }
