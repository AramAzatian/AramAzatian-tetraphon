// Tetraphon — MIDI CC / NRPN control (appendix C) and the PORT CONFIG destinations (13.4.2).
// Incoming CC/NRPN set track parameters on the track channels (or the AUTO channel for the active track) and
// FX / mixer parameters on the FX CONTROL channel. Turning a knob sends the same messages when ENCODER DEST is
// INT + EXT; trig keys and mutes follow TRIG KEY DEST and MUTE DEST.
'use strict';
// [param, CC, NRPN MSB, NRPN LSB]
const MIDI_TRACK_MAP = [
  ['note', 3, 3, 0], ['vel', 4, 3, 1], ['len', 5, 3, 2], ['fltt', 13], ['lfot', 14], ['ptim', 9, 3, 6], ['port', 65, 3, 7],
  ...Array.from({ length: 24 }, (_, i) => ['s' + i, 40 + i, 1, 73 + i]),
  ...Array.from({ length: 8 }, (_, i) => ['s' + (24 + i), 70 + i, 1, 97 + i]),
  ['ffrq', 16, 1, 20], ['fF', 17, 1, 21], ['fG', 18, 1, 22], ['fenv', 24, 1, 26], ['fatk', 20, 1, 16], ['fdec', 21, 1, 17], ['fsus', 22, 1, 18],
  ['frel', 23, 1, 19], ['fdel', 19, 1, 23], ['fkey', 26, 1, 69], ['fbase', 27, 1, 24], ['fwid', 28, 1, 25], ['frst', 25, 1, 68],
  ['aatk', 84, 1, 30], ['ahold', 85, 1, 31], ['adec', 86, 1, 32], ['asus', 87, 1, 33], ['arel', 88, 1, 34], ['arst', 92, 1, 41], ['amode', 91, 1, 40],
  ['apan', 89, 1, 38], ['avol', 90, 1, 39],
  ['br', 78, 1, 5], ['over', 81, 1, 8], ['srr', 79, 1, 6], ['srrt', 80, 1, 7], ['odrt', 82, 1, 9], ['dels', 30, 1, 36], ['revs', 31, 1, 37], ['chrs', 29, 1, 35],
  ...['spd', 'mul', 'fade', 'dest', 'wave', 'sph', 'mode', 'dep'].flatMap((x, i) => [['l1' + x, 102 + i, 1, 42 + i], ['l2' + x, 111 + i, 1, 50 + i], ['l3' + x, null, 1, [58, 59, 60, 61, 62, 70, 71, 72][i]]]),
];
// MIDI machine tracks: CC VAL 1-16 (C.11) replace SYN page 4 / AMP numbers
const MIDI_VAL_MAP = Array.from({ length: 16 }, (_, i) => ['mv' + (i + 1), 70 + i, 1, i < 8 ? 16 + i : 60 + i - 8]);
const MIDI_FX_MAP = [
  ['dtim', 21, 2, 0], ['dpp', 22, 2, 1], ['dwid', 23, 2, 2], ['dfb', 24, 2, 3], ['dhpf', 25, 2, 4], ['dlpf', 26, 2, 5], ['drev', 27, 2, 6], ['dmix', 28, 2, 7],
  ['rpre', 29, 2, 8], ['rdec', 30, 2, 9], ['rfrq', 31, 2, 10], ['rgan', 89, 2, 11], ['rhpf', 90, 2, 12], ['rlpf', 91, 2, 13], ['rmix', 92, 2, 15],
  ['cdep', 16, 2, 41], ['cspd', 9, 2, 42], ['chpf', 70, 2, 43], ['cwid', 71, 2, 44], ['cdel', 12, 2, 45], ['crev', 13, 2, 46], ['cmix', 14, 2, 47],
  ['cthr', 111, 2, 16], ['catk', 112, 2, 17], ['crel', 113, 2, 18], ['cmup', 114, 2, 19], ['pvol', 119, 2, 24], ['crat', 115, 2, 20], ['cscs', 116, 2, 21],
  ['cscf', 117, 2, 22], ['ccmx', 118, 2, 23],
  ['dual', 82, 2, 40], ['inl', 72, 2, 30], ['inbal', 74, 2, 32], ['indel', 78, 2, 36], ['inrev', 80, 2, 38], ['incho', 76, 2, 34],
  ['inlL', 72, 2, 30], ['inlR', 73, 2, 31], ['inpanL', 74, 2, 32], ['inpanR', 75, 2, 33], ['indelL', 78, 2, 36], ['indelR', 79, 2, 37],
  ['inrevL', 80, 2, 38], ['inrevR', 81, 2, 39], ['inchoL', 76, 2, 34], ['inchoR', 77, 2, 35], ['movd', 17, 2, 50],
];
const MIDI_DUAL_KEYS = new Set(['inlL', 'inlR', 'inpanL', 'inpanR', 'indelL', 'indelR', 'inrevL', 'inrevR', 'inchoL', 'inchoR']);
const midiIdx = (map, col) => { const m = new Map(); map.forEach(r => { if (r[col] != null && !m.has(col === 1 ? r[1] : r[2] * 128 + r[3])) m.set(col === 1 ? r[1] : r[2] * 128 + r[3], r[0]); }); return m; };
const MIDI_BY = {
  trCC: midiIdx(MIDI_TRACK_MAP, 1), trNR: midiIdx(MIDI_TRACK_MAP.filter(r => r[2] != null), 2),
  valCC: midiIdx(MIDI_VAL_MAP, 1), valNR: midiIdx(MIDI_VAL_MAP, 2),
  fxCC: midiIdx(MIDI_FX_MAP.filter(r => !MIDI_DUAL_KEYS.has(r[0])), 1), fxCCd: midiIdx(MIDI_FX_MAP.filter(r => MIDI_DUAL_KEYS.has(r[0]) || !/^in/.test(r[0])), 1),
  fxNR: midiIdx(MIDI_FX_MAP.filter(r => !MIDI_DUAL_KEYS.has(r[0])), 2), fxNRd: midiIdx(MIDI_FX_MAP.filter(r => MIDI_DUAL_KEYS.has(r[0]) || !/^in/.test(r[0])), 2),
  key: new Map([...MIDI_TRACK_MAP, ...MIDI_VAL_MAP, ...MIDI_FX_MAP].map(r => [r[0], r])),
};
const midiNrpn = Array.from({ length: 16 }, () => ({ msb: -1, lsb: -1, vmsb: 0 }));
let midiFromInput = false;

// value <-> 7-bit: full 0..127 ranges map 1:1, bipolar ranges are centred on 64, wider ranges are scaled
function midiToVal(d, v7) {
  const span = d.max - d.min;
  let v = span === 127 ? d.min + v7 : d.min < 0 && d.max > 0 && span <= 128 ? v7 - 64 : span < 127 ? d.min + v7 : d.min + v7 / 127 * span;
  v = d.step ? Math.round(v / d.step) * d.step : Math.round(v);
  return clamp(v, d.min, d.max);
}
function valToMidi(d, v) {
  const span = d.max - d.min;
  const x = span === 127 ? v - d.min : d.min < 0 && d.max > 0 && span <= 128 ? v + 64 : span < 127 ? v - d.min : (v - d.min) / span * 127;
  return clamp(Math.round(x), 0, 127);
}
function midiHi(d, v) { return clamp(Math.round((v - d.min) / Math.max(1e-9, d.max - d.min) * 16383), 0, 16383); }   // NRPN 14-bit

function midiTrackOf(ch) {
  const M = J.midi, r = [];
  for (let t = 0; t < 16; t++) if (M.ch[t] === ch) r.push(t);
  if (ch === M.auto && !r.length) r.push(S.trk);
  return r;
}
function midiSetTrack(t, k, raw, hi) {
  const snd = kit().tr[t];
  if (k === 'note' || k === 'vel' || k === 'len' || k === 'fltt' || k === 'lfot' || k === 'ptim' || k === 'port') {
    const d = PD[k] || PJ.trig.flat().find(p => p && p.k === k); if (!d) return;
    pat().tr[t].tp[k] = hi != null ? clamp(Math.round(d.min + hi / 16383 * (d.max - d.min)), d.min, d.max) : midiToVal(d, raw); syncPattern(); return;
  }
  const d = defOf(snd, k); if (!d || snd.p[k] == null) return;
  const v = hi != null ? clamp(d.step ? Math.round((d.min + hi / 16383 * (d.max - d.min)) / d.step) * d.step : Math.round(d.min + hi / 16383 * (d.max - d.min)), d.min, d.max) : midiToVal(d, raw);
  snd.p[k] = v; engineSend({ t: 'p', tr: t, k, v });
  if (!S.perf) { save(); clearTimeout(S.kitT); S.kitT = setTimeout(() => syncPattern(true), 400); }
}
function midiSetKit(k, raw, hi) {
  const d = KD[k]; if (!d) return;
  const v = hi != null ? clamp(Math.round(d.min + hi / 16383 * (d.max - d.min)), d.min, d.max) : midiToVal(d, raw);
  kit().k[k] = v; engineSend({ t: 'kp', k, v }); if (!S.perf) save();
}
function midiParam(ch, num, raw, hi, nrpn) {
  const M = J.midi;
  midiFromInput = true;
  try {
    if (M.fx && ch === M.fx) {
      const dual = (kit().k.dual ?? 0) > 0.5;
      const k = nrpn ? (dual ? MIDI_BY.fxNRd : MIDI_BY.fxNR).get(num) : (dual ? MIDI_BY.fxCCd : MIDI_BY.fxCC).get(num);
      if (k) midiSetKit(k, raw, hi);
      if (!(ch === M.auto || M.ch.includes(ch))) return;
    }
    for (const t of midiTrackOf(ch)) {
      if (!nrpn && num === 94) { const on = raw > 0; if (!!(J.gm >> t & 1) !== on) { J.gm ^= 1 << t; syncMutes(); save(); } continue; }
      if (!nrpn && num === 110) { const on = raw > 0; if (!!(pat().pm >> t & 1) !== on) { pat().pm ^= 1 << t; syncMutes(); save(); } continue; }
      if (!nrpn && num === 95) { setLevel(t, raw); continue; }
      if (nrpn && num === 1 * 128 + 108) { const on = hi > 0; if (!!(J.gm >> t & 1) !== on) { J.gm ^= 1 << t; syncMutes(); save(); } continue; }
      if (nrpn && num === 1 * 128 + 110) { setLevel(t, Math.round(hi / 16383 * 127)); continue; }
      const midiTrack = kit().tr[t].m === 'midi';
      const k = nrpn ? ((midiTrack && MIDI_BY.valNR.get(num)) || MIDI_BY.trNR.get(num)) : ((midiTrack && MIDI_BY.valCC.get(num)) || MIDI_BY.trCC.get(num));
      if (k) midiSetTrack(t, k, raw, hi);
    }
  } finally { midiFromInput = false; dirty = true; }
}
// incoming MIDI from the browser (Web MIDI) or the plugin host
window.onMidiIn = b => {
  if (typeof S !== 'undefined' && S.learn && (b[0] & 0xF0) === 0xB0 && b.length >= 3) {   // MIDI LEARN on a CC SEL parameter (A.2.5)
    const L = S.learn, M = J.midi || {}, ch = (b[0] & 15) + 1;
    if (ch === (M.ch && M.ch[L.t]) || ch === M.auto) { S.learn = null; const prev = S.trk; S.trk = L.t; const it = sItem(L.k); if (it) it.set(b[1]); S.trk = prev; pop('LEARNED CC ' + b[1], 1500); dirty = true; return; }
  }
  if (!J || !J.midi || !J.midi.cc || (J.midi.in ?? 3) === 0) return;
  const st = b[0] & 0xF0, ch = (b[0] & 15) + 1;
  if (st !== 0xB0 || b.length < 3) return;
  const n = b[1], v = b[2], N = midiNrpn[ch - 1];
  if (n === 99) { N.msb = v; return; } if (n === 98) { N.lsb = v; return; }
  if (n === 6 && N.msb >= 0 && N.lsb >= 0) { N.vmsb = v; midiParam(ch, N.msb * 128 + N.lsb, v, v << 7, true); return; }
  if (n === 38 && N.msb >= 0 && N.lsb >= 0) { midiParam(ch, N.msb * 128 + N.lsb, N.vmsb, (N.vmsb << 7) | v, true); return; }
  midiParam(ch, n, v, null, false);
};

// ---------------------------------------------------------------- output (ENCODER / TRIG KEY / MUTE DEST)
function midiOut(b) { engineSend({ t: 'mout', b }); }
function midiOutCh(t) { const M = J.midi; return (M.och ?? 0) === 1 && t >= 0 && M.ch[t] ? M.ch[t] : M.auto; }   // OUTPUT CH: AUTO / TRACK
function midiSendParam(ch, row, d, v) {
  const c = ch - 1;
  if ((J.midi.pout ?? 0) === 1 && row[2] != null) {
    const hi = midiHi(d, v);
    midiOut([0xB0 | c, 99, row[2]]); midiOut([0xB0 | c, 98, row[3]]); midiOut([0xB0 | c, 6, hi >> 7]); midiOut([0xB0 | c, 38, hi & 127]);
  } else if (row[1] != null) midiOut([0xB0 | c, row[1], valToMidi(d, v)]);
}
// called for every message the UI sends to the engine; returns false to keep the message away from the engine
function midiHook(o) {
  if (!J || !J.midi || midiFromInput) return true;
  const M = J.midi;
  if ((M.out ?? 3) === 0) return true;
  if (o.t === 'p' && (M.enc ?? 0) === 1) {
    const snd = kit().tr[o.tr]; const row = (snd && snd.m === 'midi' && MIDI_VAL_MAP.find(r => r[0] === o.k)) || MIDI_BY.key.get(o.k); const d = snd && defOf(snd, o.k);
    if (row && d) midiSendParam(midiOutCh(o.tr), row, d, o.v);
  } else if (o.t === 'kp' && (M.enc ?? 0) === 1 && M.fx) {
    const row = MIDI_BY.key.get(o.k), d = KD[o.k]; if (row && d) midiSendParam(M.fx, row, d, o.v);
  } else if (o.t === 'lvl' && (M.enc ?? 0) === 1) {
    midiOut([0xB0 | (midiOutCh(o.tr) - 1), 95, clamp(Math.round(o.v), 0, 127)]);
  } else if (o.t === 'note' && o.tr >= 0 && (M.trig ?? 0) > 0 && (o.pool == null || o.pool < 0)) {
    const c = midiOutCh(o.tr) - 1;
    midiOut(o.on ? [0x90 | c, o.n & 127, clamp(o.v | 0, 1, 127)] : [0x80 | c, o.n & 127, 0]);
    if (M.trig === 2) return false;                     // EXT: the trig keys only send MIDI
  } else if (o.t === 'mutes' && (M.mute ?? 0) > 0) {
    const was = S.midiMutes ?? 0, now = o.g | o.p;
    for (let t = 0; t < 16; t++) if (((was ^ now) >> t) & 1) midiOut([0xB0 | (midiOutCh(t) - 1), 94, (now >> t & 1) ? 127 : 0]);
    S.midiMutes = now;
    if (M.mute === 2) return false;                     // EXT: mutes only send MIDI
  }
  return true;
}
