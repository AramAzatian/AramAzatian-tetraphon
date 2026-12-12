// Tetraphon — menus and special screens (PRESET/KIT, SETTINGS, VOICE, TEMPO, NOTE EDIT, ARP, SETUP, SONG ...).
'use strict';
const LIB = { presets: [], kits: [], projects: {}, pprot: {} };
const TAGS = ['BASS', 'LEAD', 'PAD', 'KEYS', 'PLUCK', 'DRUM', 'KICK', 'SNARE', 'HIHAT', 'PERC', 'FX', 'NOISE', 'BELL', 'ARP', 'CHORD', 'EVOLVE', 'MIDI'];
function libLoad() {
  try { const p = JSON.parse(localStorage.getItem('tp.presets') || 'null'); if (p) LIB.presets = p; } catch (e) { }
  try { const k = JSON.parse(localStorage.getItem('tp.kits') || 'null'); if (k) LIB.kits = k; } catch (e) { }
  try { LIB.projects = JSON.parse(localStorage.getItem('tp.projects') || '{}') || {}; } catch (e) { LIB.projects = {}; }
  try { LIB.pprot = JSON.parse(localStorage.getItem('tp.pprot') || '{}') || {}; } catch (e) { LIB.pprot = {}; }
  let stored = null; try { stored = localStorage.getItem('tp.presets'); } catch (e) { }
  if (stored == null && !LIB.presets.length) LIB.presets = factoryPresets();   // first start (an EMPTY RESET keeps it empty)
  while (LIB.presets.length < 2048) LIB.presets.push(null);
  while (LIB.kits.length < 128) LIB.kits.push(null);
}
function libSave(which) {
  try {
    if (!which || which === 'p') localStorage.setItem('tp.presets', JSON.stringify(trimNulls(LIB.presets)));
    if (!which || which === 'k') localStorage.setItem('tp.kits', JSON.stringify(trimNulls(LIB.kits)));
    if (!which || which === 'j') { localStorage.setItem('tp.projects', JSON.stringify(LIB.projects)); localStorage.setItem('tp.pprot', JSON.stringify(LIB.pprot)); }
  } catch (e) { pop('STORAGE FULL'); }
  if (HOST) engineSend({ t: 'lib', d: JSON.stringify({ presets: trimNulls(LIB.presets), kits: trimNulls(LIB.kits), projects: LIB.projects, pprot: LIB.pprot }) });
}
function trimNulls(a) { let n = a.length; while (n > 0 && !a[n - 1]) n--; return a.slice(0, n); }

// ---------------------------------------------------------------- generic menu plumbing
function openMenu(m, push) { if (push && S.menu) S.menuStack.push(S.menu); else if (!push) S.menuStack = []; m.i = m.i || 0; S.menu = m; dirty = true; }
function closeMenu() { if (S.menu && S.menu.onClose) S.menu.onClose(); S.menu = S.menuStack.pop() || null; dirty = true; }
function closeAll() { while (S.menu) closeMenu(); }
function listMenu(title, items, o = {}) {
  const src = typeof items === 'function' ? items : () => items;
  const m = Object.assign({ title, items: () => (src() || []).filter(Boolean), i: 0 }, o);   // conditional entries may be false/undefined
  m.key = (k, down) => {
    if (!down) return k === 'func' ? false : true;
    if (o.keyx && o.keyx(k) === true) return true;
    const L = m.items(), it = L[m.i];
    if (k === 'up' || k === 'down') { const step = S.func ? 8 : 1; m.i = clamp(m.i + (k === 'up' ? -step : step), 0, Math.max(0, L.length - 1)); return true; }
    if (k === 'left' || k === 'right') { if (it && it.adj) it.adj(k === 'left' ? -1 : 1); else if (o.lr) o.lr(k === 'left' ? -1 : 1, it); else if (k === 'right' && it && it.sub) openMenu(it.sub(), true); else if (k === 'left' && o.left) o.left(); return true; }
    if (k === 'yes') { if (S.func && o.funcYes) { o.funcYes(it); return true; } if (it && it.act) it.act(); else if (it && it.sub) openMenu(it.sub(), true); else if (it && it.adj) it.adj(1); return true; }
    if (k === 'no') { if (S.func && o.funcNo) { o.funcNo(it); return true; } closeMenu(); return true; }
    if (/^pg_/.test(k) && !S.func) { closeAll(); return false; }
    return false;
  };
  m.data = s => { m.i = clamp(m.i - s, 0, Math.max(0, m.items().length - 1)); };
  return m;
}
const yn = (v) => v ? 'ON' : 'OFF';
function optItem(l, opts, get, set) { return { l, v: () => opts[get()] ?? get(), adj: d => set(clamp(get() + d, 0, opts.length - 1)) }; }
function numItem(l, mn, mx, get, set, f) { return { l, v: () => f ? f(get()) : get(), adj: d => set(clamp(get() + d * (S.func ? 10 : 1), mn, mx)) }; }
function boolItem(l, get, set) { return { l, v: () => yn(get()), adj: () => set(get() ? 0 : 1) }; }

// knob screen: 8 parameters on the DATA ENTRY knobs, drawn like a parameter page
function knobScreen(title, knobsFn, o = {}) {
  const m = Object.assign({ title, knobs: knobsFn }, o);
  m.draw = () => { drawTop(); drawKnobCells(m.title, m.knobs(), m.sub); if (o.extra) o.extra(); };
  m.key = (k, down) => {
    if (!down) return k === 'func' ? false : true;
    if (o.keyx && o.keyx(k) === true) return true;
    if (k === 'no') { closeMenu(); return true; }
    if (k === 'yes' && S.func && o.funcYes) { o.funcYes(); return true; }
    if (/^pg_/.test(k) && !S.func) { closeAll(); return false; }
    if (k === 'yes') return true;
    return false;
  };
  return m;
}
function kv(l, mn, mx, get, set, f, dflt) { return { k: l, def: { l, min: mn, max: mx, def: dflt ?? mn, f: 'n' }, get, set, fmt: f }; }
function drawKnobCells(title, items, sub) {
  inv(0, 15, W, 12); txt(title, 4, 24, 8, 'left', '#000', 700); if (sub) txt(sub, 252, 24, 7, 'right', '#000');
  items.forEach((it, i) => {
    const cx = (i % 4) * 64 + 32, y = i < 4 ? 32 : 84;
    if (!it) return;
    const v = it.get(), d = it.def, t = (v - d.min) / Math.max(1e-6, d.max - d.min);
    txt(d.l, cx, y + 8, 7.5, 'center', '#9a9a9a', 600);
    sc.strokeStyle = '#444'; sc.lineWidth = 2; sc.beginPath(); sc.arc(cx, y + 23, 10, Math.PI * .75, Math.PI * 2.25); sc.stroke();
    sc.strokeStyle = '#fff'; sc.beginPath(); sc.arc(cx, y + 23, 10, Math.PI * .75, Math.PI * .75 + Math.PI * 1.5 * clamp(t, 0, 1)); sc.stroke(); sc.lineWidth = 1;
    const s = it.fmt ? it.fmt(v) : (d.opts ? d.opts[Math.round(v - d.min)] : String(Math.round(v * 100) / 100));
    txt(String(s), cx, y + 41, 7.5, 'center', '#fff', 600);
  });
}

// ---------------------------------------------------------------- naming (6.5): a text field over the screen
function nameInput(title, value, done) {
  S.naming = true;
  const box = $('#nameBox'), inp = $('#nameInp');
  $('#nameTitle').textContent = title; inp.value = (value || '').toUpperCase(); box.classList.add('on'); S.namePop = null; if (typeof namePopDraw === 'function') namePopDraw(); setTimeout(() => { inp.focus(); inp.setSelectionRange(0, inp.value.length); }, 30);
  const fin = ok => { S.naming = false; S.nameFin = null; S.namePop = null; S.func = false; box.classList.remove('on'); inp.onkeydown = null; $('#nameOk').onclick = $('#nameNo').onclick = null; if (ok) done(inp.value.toUpperCase().slice(0, 15) || 'UNTITLED'); };
  inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') fin(true); if (e.key === 'Escape') fin(false); };
  $('#nameOk').onclick = () => fin(true); $('#nameNo').onclick = () => fin(false);
  S.nameFin = fin;
}
function confirmBox(q, yes) { openMenu(listMenu(q, [{ l: 'YES', act: () => { closeMenu(); yes(); } }, { l: 'NO', act: () => closeMenu() }]), true); }

// ---------------------------------------------------------------- PRESET/KIT (9.2)
// one browser for the +Drive presets (8 banks x 256), the kits (8 banks x 16) and the pool (128) (9.2)
const BROWSE = { preset: { sort: 0, bank: -1, tags: [], search: '', all: 1 }, kit: { sort: 0, bank: -1, tags: [], search: '', all: 1 }, pool: { sort: 0, bank: -1, tags: [], search: '', all: 1 } };
function previewSound(s, on, note) { engineSend({ t: 'prev', d: soundJson(s) }); if (on !== false) { const n = note ?? trackNote(S.trk); liveOn(-1, n, 100); setTimeout(() => liveOff(-1, n), 450); } }
function loadPresetToTrack(p) { const s = fixSound(p); kit().tr[S.trk] = s; sendSound(S.trk); pop('LOADED ' + s.name); }
function addToPool(p, quiet) { if (p.m === 'midi') { if (!quiet) pop('MIDI PRESETS CANNOT GO TO THE POOL'); return false; } const i = J.pool.findIndex(x => !x); if (i < 0) { pop('POOL FULL'); return false; } J.pool[i] = deep(p); syncGlobals(); if (!quiet) pop('ADDED TO POOL ' + (i + 1)); return true; }
function poolUsed(i) { return Object.values(J.pats).some(P => P.tr.some(t => Object.values(t.s).some(st => st.p === i))); }
function slotName(kind, i) { return kind === 'preset' ? BANKS[i >> 8] + String((i & 255) + 1).padStart(3, '0') : kind === 'kit' ? BANKS[i >> 4] + String((i & 15) + 1).padStart(2, '0') : String(i + 1).padStart(3, '0'); }
function libBrowser(kind, mode, o = {}) {
  const B = BROWSE[kind], arr = () => kind === 'preset' ? LIB.presets : kind === 'kit' ? LIB.kits : J.pool, per = kind === 'preset' ? 256 : 16;
  const sel = new Set();
  const list = () => {
    const A = arr(); let L = [];
    for (let i = 0; i < A.length; i++) {
      const x = A[i];
      if (B.bank >= 0 && kind !== 'pool' && (i / per | 0) !== B.bank) continue;
      if (mode === 'save' ? (!B.all && x) : !x && !(mode === 'manage' && kind === 'pool')) continue;
      if (x && B.tags.length && !B.tags.every(t => (x.tags || []).includes(t))) continue;
      if (x && B.search && !(x.name || '').includes(B.search)) continue;
      if (!x && (B.tags.length || B.search)) continue;
      L.push(i);
    }
    if (B.sort) L.sort((a, b) => ((A[a] || {}).name || '~').localeCompare((A[b] || {}).name || '~'));
    return L;
  };
  const title = () => ({ load: 'LOAD ', save: 'SAVE ', manage: '' }[mode]) + (kind === 'pool' ? 'PRESET POOL' : kind === 'kit' ? (mode === 'manage' ? 'KIT MANAGER' : 'KIT') : (mode === 'manage' ? 'PRESET MANAGER' : 'PRESET'));
  const m = listMenu(title(), () => list().map(i => { const x = arr()[i]; return { i, l: (sel.has(i) ? '■ ' : '') + (x && x.wp ? '◆' : '') + slotName(kind, i) + ' ' + (x ? x.name : '----'), dim: !x, v: () => x ? (x.tags || []).slice(0, 2).join(' ') : '' }; }), {
    hint: (B.bank >= 0 && kind !== 'pool' ? 'BANK ' + BANKS[B.bank] + ' ' : '') + (B.search ? '"' + B.search + '" ' : '') + (B.tags.length ? B.tags.join('+') + ' ' : '') + (B.sort ? 'ABC' : '123'),
    funcYes: () => { const it = m.items()[m.i]; if (it && arr()[it.i] && kind !== 'kit') previewSound(arr()[it.i]); },
    funcNo: () => { B.search = ''; pop('SEARCH CLEARED'); },
    left: () => openSorting(), lr: (d, it) => { if (d < 0) openSorting(); else if (mode === 'manage') openOps(); },
    keyx: k => {
      if (S.held.has('trk') && /^t\d+$/.test(k)) return false;
      const it = m.items()[m.i], x = it && arr()[it.i];
      if (/^t\d+$/.test(k)) {
        const t = +k.slice(1);
        if (kind === 'kit') { if (x) { const n = x.tr[t]; const nn = pat().tr[t].tp.note; engineSend({ t: 'prev', d: soundJson(fixSound(deep(n))) }); liveOn(-1, nn, 100); setTimeout(() => liveOff(-1, nn), 400); } return true; }   // preview the kit's presets
        if (x && (t === S.trk || S.kb)) previewSound(x, true, S.kb ? kbNoteFor(t) ?? 60 : trackNote(S.trk));
        return true;
      }
    }
  });
  Object.defineProperty(m, 'title', { get: title });
  const hintF = () => (B.bank >= 0 && kind !== 'pool' ? 'BANK ' + BANKS[B.bank] + ' ' : '') + (B.search ? '"' + B.search + '" ' : '') + (B.tags.length ? B.tags.join('+').slice(0, 14) + ' ' : '') + (B.sort ? 'ABC' : '123') + (sel.size ? ' ·' + sel.size : '');
  Object.defineProperty(m, 'hint', { get: hintF });
  const targets = () => { if (sel.size) return [...sel]; const it = m.items()[m.i]; return it ? [it.i] : []; };
  const save = () => { if (kind === 'preset') libSave('p'); else if (kind === 'kit') libSave('k'); else syncGlobals(); };
  const yesAct = () => {
    const it = m.items()[m.i]; if (!it) return; const i = it.i, x = arr()[i];
    if (mode === 'manage') { if (!x && kind !== 'pool') return; if (sel.has(i)) sel.delete(i); else sel.add(i); return; }   // select / deselect
    if (mode === 'load') { if (!x) return; if (kind === 'kit') loadKit(x); else loadPresetToTrack(deep(x)); closeAll(); return; }
    saveHere(i);
  };
  const saveHere = i => {
    const x = arr()[i];
    if (x && x.wp) return pop('WRITE PROTECTED');
    if (kind === 'kit') { const go = () => nameInput('KIT NAME', kit().name || 'KIT', nm => { const K = deep(kit()); K.name = nm; K.tags = x ? x.tags || [] : []; kit().name = nm; LIB.kits[i] = K; libSave('k'); window.save(); closeAll(); pop('KIT SAVED'); }); return x ? confirmBox('OVERWRITE ' + x.name + '?', go) : go(); }
    const snap = o.src ? o.src() : deep(curSound());
    if (kind === 'pool') { if (snap.m === 'midi') return pop('MIDI PRESETS CANNOT GO TO THE POOL'); const go = () => { J.pool[i] = snap; syncGlobals(); pop('SAVED TO POOL ' + (i + 1)); }; return x ? confirmBox('OVERWRITE ' + x.name + '?', go) : go(); }
    const go = () => nameInput('PRESET NAME', snap.name, nm => { snap.name = nm; if (snap.m === 'midi' && !(snap.tags || []).includes('MIDI')) snap.tags = [...(snap.tags || []), 'MIDI']; openTags(snap, () => { LIB.presets[i] = snap; libSave('p'); curSound().name = nm; window.save(); closeAll(); pop('PRESET SAVED'); }); });
    if (x) confirmBox('OVERWRITE ' + x.name + '?', go); else go();
  };
  m.key0 = m.key; m.key = (k, down) => { if (down && k === 'yes' && !S.func) { yesAct(); return true; } return m.key0(k, down); };
  function openSorting() {
    const items = () => {
      const L = [];
      if (kind !== 'pool') L.push({ l: kind === 'kit' ? 'ADD TO POOL' : 'ADD TO PRESET POOL', act: () => { const ts = targets(); let n = 0; ts.forEach(i => { const x = arr()[i]; if (!x) return; if (kind === 'kit') x.tr.forEach(p => { if (addToPool(fixSound(deep(p)), true)) n++; }); else if (addToPool(x, ts.length > 1)) n++; }); if (ts.length > 1 || kind === 'kit') pop(n + ' ADDED TO POOL'); closeMenu(); } });
      if (kind !== 'pool') L.push({ l: 'SEL BANK', v: () => '(' + (B.bank < 0 ? 'ALL' : BANKS[B.bank]) + ')', act: () => openBank() });
      L.push({ l: B.sort ? 'SORT 123' : 'SORT ABC', act: () => { B.sort ^= 1; closeMenu(); } });
      if (kind !== 'kit') L.push({ l: 'FILTER', v: () => B.tags.length ? B.tags.length + ' TAGS' : '', sub: () => listMenu('FILTER', () => TAGS.map(t => ({ l: t, v: () => B.tags.includes(t) ? '■' : '□', act: () => { const j = B.tags.indexOf(t); if (j >= 0) B.tags.splice(j, 1); else B.tags.push(t); m.i = 0; } }))) });
      L.push({ l: 'SEARCH', v: () => B.search, act: () => nameInput('SEARCH', B.search, nm => { B.search = nm === 'UNTITLED' ? '' : nm; m.i = 0; closeMenu(); }) });
      if (mode !== 'load') L.push(boolItem('SHOW ALL SLOTS', () => B.all, v => { B.all = v; m.i = 0; }));
      return L;
    };
    openMenu(listMenu('SORTING', items, { lr: d => { if (d > 0) closeMenu(); } }), true);
  }
  function openBank() {
    const bm = listMenu('SELECT BANK', () => [{ l: 'ALL', v: () => B.bank < 0 ? '◀' : '', act: () => { B.bank = -1; m.i = 0; closeMenu(); closeMenu(); } }, ...BANKS.split('').map((b, i) => ({ l: 'BANK ' + b, v: () => B.bank === i ? '◀' : '', act: () => { B.bank = i; m.i = 0; closeMenu(); closeMenu(); } }))], {
      keyx: k => { if (/^t\d+$/.test(k)) { const t = +k.slice(1); if (t >= 7) { B.bank = t - 8; m.i = 0; closeMenu(); closeMenu(); } return true; } }
    });
    bm.trigLights = i => i === 7 ? (B.bank < 0 ? 't-sel' : 't-key') : i > 7 ? (B.bank === i - 8 ? 't-sel' : 't-key') : 't-dark';
    openMenu(bm, true);
  }
  function openOps() {
    const it0 = m.items()[m.i]; if (!it0) return;
    const one = () => { const it = m.items()[m.i]; return it ? it.i : -1; };
    const L = [];
    if (kind === 'kit') L.push({ l: 'LOAD TO PATTERN', act: () => { const x = arr()[one()]; if (x) { loadKit(x); closeAll(); } } });
    else L.push({ l: 'LOAD TO TRACK', act: () => { const x = arr()[one()]; if (x) { loadPresetToTrack(deep(x)); closeAll(); } } });
    if (kind !== 'pool') L.push({ l: 'COPY TO BANK', sub: () => listMenu('COPY TO BANK', BANKS.split('').map((b, bi) => ({ l: 'BANK ' + b, act: () => { let n = 0; targets().forEach(i => { const x = arr()[i]; if (!x) return; for (let j = bi * per; j < (bi + 1) * per; j++) if (!arr()[j]) { arr()[j] = Object.assign(deep(x), { wp: 0 }); n++; break; } }); save(); pop(n + ' COPIED TO BANK ' + b); closeMenu(); closeMenu(); } }))) });
    L.push({ l: 'SAVE TO HERE', act: () => { closeMenu(); saveHere(one()); } });
    if (kind === 'kit') L.push({ l: 'LOAD TO EMPTY', act: () => { const x = arr()[one()]; if (!x) return; let n = 0; for (let p = 0; p < 128; p++) if (!J.pats[p] || J.pats[p].empty) { const P = pat(p); P.kit = deep(x); P.kit.tr.forEach(fixSound); syncPatternIdx(p); n++; } window.save(); pop('KIT LOADED TO ' + n + ' PATTERNS'); closeMenu(); } });
    L.push({ l: 'RENAME', act: () => { const i = one(), x = arr()[i]; if (!x) return; if (x.wp) return pop('WRITE PROTECTED'); nameInput('RENAME', x.name, nm => { x.name = nm; save(); closeMenu(); }); } });
    if (kind === 'preset') L.push({ l: 'EDIT TAGS', act: () => { const x = arr()[one()]; if (!x) return; if (x.wp) return pop('WRITE PROTECTED'); openTags(x, () => libSave('p')); } });
    L.push({ l: 'DELETE', act: () => { const ts = targets().filter(i => arr()[i] && !arr()[i].wp); if (!ts.length) return pop('NOTHING TO DELETE'); confirmBox('DELETE ' + ts.length + (ts.length > 1 ? ' ITEMS?' : ' ' + arr()[ts[0]].name + '?'), () => { ts.forEach(i => arr()[i] = null); sel.clear(); save(); closeMenu(); }); } });
    L.push({ l: 'SELECT ALL', act: () => { list().forEach(i => { if (arr()[i]) sel.add(i); }); closeMenu(); } });
    if (kind === 'pool') L.push({ l: 'SELECT UNUSED', act: () => { list().forEach(i => { if (arr()[i] && !poolUsed(i)) sel.add(i); }); closeMenu(); } });
    if (kind === 'kit') L.push({ l: 'SELECT UNUSED', act: () => { list().forEach(i => { const x = arr()[i]; if (x && !Object.values(J.pats).some(P => P.kit && P.kit.name === x.name)) sel.add(i); }); closeMenu(); } });
    L.push({ l: 'DESELECT ALL', act: () => { sel.clear(); closeMenu(); } });
    if (kind !== 'pool') L.push({ l: 'TOGGLE', v: () => 'WRITE PROTECT', act: () => { targets().forEach(i => { const x = arr()[i]; if (x) x.wp = x.wp ? 0 : 1; }); save(); closeMenu(); } });
    if (kind !== 'pool') L.push({ l: 'SEND SYSEX', act: () => { const ts = targets().filter(i => arr()[i]); if (!ts.length) return; saveFile(fileName((kind === 'kit' ? 'kits_' : 'presets_') + (arr()[ts[0]].name || ''), kind === 'kit' ? '.tkit.json' : '.tpreset.json'), JSON.stringify(ts.length === 1 && kind === 'preset' ? { type: 'preset', d: arr()[ts[0]] } : { type: kind + 's', d: ts.map(i => arr()[i]) })); pop('SENT ' + ts.length); closeMenu(); } });
    openMenu(listMenu(kind === 'kit' ? 'KIT OPERATIONS' : 'PRESET OPERATIONS', L, { lr: d => { if (d < 0) closeMenu(); } }), true);
  }
  openMenu(m, !!S.menu);
  return m;
}
function loadKit(k) { const K = deep(k); K.tr.forEach(fixSound); if (S.perf) S.perfKit = K; else pat().kit = K; syncPattern(true); engineSend({ t: 'reloadKit' }); pop('KIT ' + k.name); }
function openPresetMenu() {
  openMenu(listMenu('PRESET/KIT', [
    { l: 'LOAD (PRESET)', act: openPresetLoad }, { l: 'SAVE (PRESET)', act: () => openPresetSave(false) }, { l: 'MANAGE (PRESET)', act: openPresetManage },
    { l: 'POOL', act: openPool }, { l: 'LOAD (KIT)', act: openKitLoad }, { l: 'SAVE (KIT)', act: openKitSave }, { l: 'MANAGE (KIT)', act: openKitManage }
  ]));
}
function openPresetLoad() { return libBrowser('preset', 'load'); }
function openPresetSave(fromTrig) {
  const src = () => { const s = deep(curSound()); if (fromTrig && S.heldTrigs.length) { const st = curTrack().s[S.heldTrigs[0]]; if (st && st.l) for (const k in st.l) if (s.p[k] != null) s.p[k] = st.l[k]; } return s; };
  const snap = src(); return libBrowser('preset', 'save', { src: () => deep(snap) });
}
function openPresetManage() { return libBrowser('preset', 'manage'); }
function openPool() { return libBrowser('pool', 'manage'); }
function openKitLoad() { return libBrowser('kit', 'load'); }
function openKitSave() { return libBrowser('kit', 'save'); }
function openKitManage() { return libBrowser('kit', 'manage'); }
function openTags(snd, done) {
  snd.tags = snd.tags || [];
  openMenu(listMenu('TAGS', () => [{ l: '<SAVE>', act: () => { closeMenu(); done(); } }, ...TAGS.map(t => ({ l: t, v: () => snd.tags.includes(t) ? '■' : '□', act: () => { const i = snd.tags.indexOf(t); if (i >= 0) snd.tags.splice(i, 1); else snd.tags.push(t); } }))]), true);
}

// ---------------------------------------------------------------- SETTINGS (13)
function saveProjectAs(name, quiet) { J.name = name; LIB.projects[name] = JSON.stringify(J); libSave('j'); saveNow(); if (!quiet) pop('PROJECT SAVED AS ' + name); }
function loadProject(o) {
  stop(); J = fixProject(typeof o === 'string' ? JSON.parse(o) : o); S.trk = 0; S.queued = -1; S.chain = null; S.songMode = false; S.perf = false; S.temp = {};
  syncAll(); saveNow(); closeAll(); pop('LOADED ' + J.name);
}
function openSettings() {
  const M = J.midi;
  const maskItems = (title, getM, setM, bits, labels) => () => knobScreenMask(title, getM, setM, bits, labels);
  openMenu(listMenu('SETTINGS', [
    { l: 'PROJECT', sub: () => listMenu('PROJECT', [
      { l: 'LOAD PROJECT', sub: () => listMenu('LOAD PROJECT', () => [...Object.keys(LIB.projects).sort().map(n => ({ l: (LIB.pprot[n] ? '◆' : '') + n, act: () => confirmBox('LOAD ' + n + '?', () => loadProject(LIB.projects[n])) })), { l: 'CREATE NEW', act: () => confirmBox('CREATE NEW PROJECT?', () => loadProject(newProject())) }]) },
      { l: 'SAVE PROJECT AS', sub: () => listMenu('SAVE PROJECT AS', () => projSlots().map(n => ({ l: n ? (LIB.pprot[n] ? '◆' : '') + n + (n === J.name ? ' ◀' : '') : '--- EMPTY ---', dim: !n, act: () => {
        if (n && LIB.pprot[n]) return pop('WRITE PROTECTED');
        const go = () => nameInput('PROJECT NAME', n || J.name, nm => { if (LIB.pprot[nm] && nm !== n) return pop('WRITE PROTECTED'); if (n && nm !== n) delete LIB.projects[n]; saveProjectAs(nm); closeMenu(); });
        if (n) confirmBox('OVERWRITE ' + n + '?', go); else go(); } }))) },
      { l: 'MANAGE PROJECTS', sub: () => listMenu('PROJECT MANAGER', () => projSlots().map(n => ({ l: n ? (LIB.pprot[n] ? '◆' : '') + n + (n === J.name ? ' ◀' : '') : '--- EMPTY ---', dim: !n, sub: () => n ? projectOps(n) : emptySlotOps() })), { lr: (d, it) => { if (d > 0 && it && it.sub) openMenu(it.sub(), true); } }) },
      { l: 'EXPORT TO FILE', act: exportProject }, { l: 'IMPORT FROM FILE', act: importProject },
      { l: 'LOAD DEMO PROJECT', act: () => confirmBox('LOAD DEMO?', () => loadProject(demoProject())) }]) },
    { l: 'SONG', sub: () => listMenu('SONG', [
      { l: 'RENAME', act: () => { const s = ensureSong(J.song); nameInput('SONG NAME', s.name, nm => { s.name = nm; save(); }); } },
      { l: 'CLEAR', act: () => confirmBox('CLEAR SONG ' + (J.song + 1) + '?', () => { J.songs[J.song] = null; syncGlobals(); }) },
      { l: 'LOAD', sub: () => listMenu('LOAD SONG', () => J.songs.map((s, i) => ({ l: String(i + 1).padStart(2, '0') + ' ' + (s ? s.name : '----'), dim: !s, v: () => i === J.song ? '◀' : '', act: () => { selectSong(i); closeAll(); } }))) },
      { l: 'SAVE TO PROJ', act: () => { const o = savedProject(); if (!o) return pop('SAVE THE PROJECT FIRST'); o.songs = o.songs || Array(16).fill(null); o.songs[J.song] = deep(J.songs[J.song]); LIB.projects[J.name] = JSON.stringify(o); libSave('j'); pop('SONG SAVED TO PROJECT'); } }]) },
    { l: 'PATTERN', sub: () => listMenu('PATTERN', [
      { l: 'RENAME', act: () => nameInput('PATTERN NAME', pat().name, nm => { pat().name = nm; save(); }) },
      { l: 'CLEAR', sub: () => listMenu('CLEAR', [
        { l: 'WHOLE PATTERN', act: () => confirmBox('CLEAR PATTERN?', () => { J.pats[J.cur] = newPattern(); syncPattern(true); }) },
        { l: 'KIT DATA', act: () => confirmBox('CLEAR KIT?', () => { pat().kit = newKit(); syncPattern(true); }) },
        { l: 'SEQUENCE DATA', act: () => confirmBox('CLEAR SEQUENCE?', () => { pat().tr.forEach(t => { t.s = {}; t.euc[0] = 0; }); syncPattern(true); }) }]) },
      { l: 'SAVE TO PROJ', sub: () => partMenu('SAVE TO PROJ', patternToProj, 'SAVE') }, { l: 'RELOAD FROM PROJ', sub: () => partMenu('RELOAD FROM PROJ', patternFromProj, 'RELOAD') }]) },
    { l: 'MIDI CONFIG', sub: () => listMenu('MIDI CONFIG', [
      { l: 'SYNC', sub: () => listMenu('SYNC', [boolItem('CLOCK RECEIVE', () => M.crx, v => { M.crx = v; syncGlobals(); }), boolItem('CLOCK SEND', () => M.ctx, v => { M.ctx = v; syncGlobals(); }),
        boolItem('TRANSPORT RECEIVE', () => M.trx, v => { M.trx = v; syncGlobals(); }), boolItem('TRANSPORT SEND', () => M.ttx, v => { M.ttx = v; syncGlobals(); }),
        boolItem('PRG CH RECEIVE', () => M.pcrx, v => { M.pcrx = v; syncGlobals(); }), boolItem('PRG CH SEND', () => M.pctx, v => { M.pctx = v; syncGlobals(); })]) },
      { l: 'PORT CONFIG', sub: () => listMenu('PORT CONFIG', [
        { l: 'TURBO SPEED', v: () => 'N/A', act: () => pop('NOT NEEDED IN SOFTWARE') },
        { l: 'OUT PORT FUNC', v: () => 'MIDI', act: () => pop('DIN SYNC NEEDS THE HARDWARE PORT') }, { l: 'THRU PORT FUNC', v: () => 'MIDI', act: () => pop('DIN SYNC NEEDS THE HARDWARE PORT') },
        optItem('INPUT FROM', ['DISABLED', 'MIDI', 'USB', 'MIDI+USB'], () => M.in ?? 3, v => { M.in = v; syncGlobals(); }),
        optItem('OUTPUT TO', ['DISABLED', 'MIDI', 'USB', 'MIDI+USB'], () => M.out ?? 3, v => { M.out = v; syncGlobals(); }),
        optItem('OUTPUT CH', ['AUTO CH', 'TRACK CH'], () => M.och || 0, v => { M.och = v; save(); }),
        optItem('PARAM OUTPUT', ['CC', 'NRPN'], () => M.pout || 0, v => { M.pout = v; save(); }),
        optItem('ENCODER DEST', ['INT', 'INT+EXT'], () => M.enc || 0, v => { M.enc = v; save(); }),
        optItem('TRIG KEY DEST', ['INT', 'INT+EXT', 'EXT'], () => M.trig || 0, v => { M.trig = v; save(); }),
        optItem('MUTE DEST', ['INT', 'INT+EXT', 'EXT'], () => M.mute || 0, v => { M.mute = v; save(); }),
        boolItem('RECEIVE NOTES', () => M.notes, v => { M.notes = v; syncGlobals(); }), boolItem('RECEIVE CC/NRPN', () => M.cc, v => { M.cc = v; syncGlobals(); })]) },
      { l: 'CHANNELS', sub: () => listMenu('CHANNELS', () => [
        ...M.ch.map((c, t) => numItem('TRACK ' + (t + 1), 0, 16, () => M.ch[t], v => { M.ch[t] = v; syncGlobals(); }, v => v ? v : 'OFF')),
        numItem('FX CONTROL CH', 0, 16, () => M.fx, v => { M.fx = v; syncGlobals(); }, v => v ? v : 'OFF'),
        numItem('AUTO CHANNEL', 1, 16, () => M.auto, v => { M.auto = v; syncGlobals(); }),
        numItem('PROGRAM CHG IN CH', 0, 16, () => M.pcin, v => { M.pcin = v; syncGlobals(); }, v => v ? v : 'AUTO'),
        numItem('PROGRAM CHG OUT CH', 0, 16, () => M.pcout, v => { M.pcout = v; syncGlobals(); }, v => v ? v : 'AUTO')]) }]) },
    { l: 'SYSEX DUMP', act: () => openSysex() },
    { l: 'AUDIO ROUTING', sub: () => listMenu('AUDIO ROUTING', [
      { l: 'TO MAIN', act: () => openMask('TO MAIN', () => J.toMain, v => { J.toMain = v; syncGlobals(); }, 20, ['DEL', 'REV', 'CHO', 'IN']) },
      { l: 'TO SEND FX', act: () => openMask('TO SEND FX', () => J.toFx, v => { J.toFx = v; syncGlobals(); }, 19, ['DEL>', 'CHO>', 'IN']) },
      optItem('USB OUT', ['MAIN', 'TRACKS', 'EXT IN', 'OFF'], () => J.usb.out, v => { J.usb.out = v; syncGlobals(); }),
      numItem('USB OUT L (TRACK)', 0, 15, () => J.usb.l, v => { J.usb.l = v; syncGlobals(); }, v => v + 1),
      numItem('USB OUT R (TRACK)', 0, 15, () => J.usb.r, v => { J.usb.r = v; syncGlobals(); }, v => v + 1),
      optItem('PRE/POST FADER', ['PRE', 'POST'], () => J.usb.post, v => { J.usb.post = v; syncGlobals(); }),
      boolItem('EXT INPUT (BROWSER)', () => S.extIn ? 1 : 0, async v => { S.extIn = v && await enableInput(true); if (!v) enableInput(false); })]) },
    { l: 'PERSONALIZE', sub: () => listMenu('PERSONALIZE', [
      optItem('LED INTENSITY', ['1', '2', '3'], () => J.pers.led ?? 2, v => { J.pers.led = v; applySkin(); save(); }),
      boolItem('LED BACKLIGHT', () => J.pers.backlight ?? 1, v => { J.pers.backlight = v; applySkin(); save(); }),
      boolItem('REMEMBER SUBPAGE', () => J.pers.remember || 0, v => { J.pers.remember = v; save(); }),
      optItem('U/D KEY MODE', ['KB OCT', 'NAV'], () => J.pers.udNav || 0, v => { J.pers.udNav = v; save(); }),
      boolItem('PAGE AUTOCOPY', () => J.pers.autocopy ?? 1, v => { J.pers.autocopy = v; save(); }),
      optItem('NOTE PARAM', ['CHRO', 'SCALE'], () => J.pers.noteParam || 0, v => { J.pers.noteParam = v; save(); }),
      boolItem('LIVE REC OVERDUB', () => J.pers.overdub || 0, v => { J.pers.overdub = v; save(); }),
      optItem('PARAM LIVE REC', ['ALL STEPS', 'TRIG STEPS'], () => J.pers.plrec || 0, v => { J.pers.plrec = v; save(); }),
      optItem('TRK SELECT', ['NORMAL', 'SILENT', 'MANUAL', 'INVERTED'], () => J.pers.trkSel || 0, v => { J.pers.trkSel = v; save(); }),
      optItem('NOTE PREVIEW', ['ALWAYS', 'PAUSED', 'NEVER'], () => J.pers.nprev || 0, v => { J.pers.nprev = v; save(); }),
      optItem('NOTE EDIT MENU', ['ANY', 'REC'], () => J.pers.nedit || 0, v => { J.pers.nedit = v; save(); }),
      boolItem('FOLLOW PLAYING PAGE', () => J.pers.follow ?? 1, v => { J.pers.follow = v; save(); }),
      optItem('SKIN', ['BLACK', 'DARK GREY', 'GREY', 'WHITE'], () => J.pers.skin || 0, v => { J.pers.skin = v; applySkin(); save(); })]) },
    { l: 'SYSTEM', sub: () => listMenu('SYSTEM', [
      { l: 'USB CONFIG', v: () => HOST ? 'HOST' : 'BROWSER', act: () => pop(HOST ? 'AUDIO/MIDI COME FROM THE HOST' : 'WEB AUDIO + WEB MIDI') },
      { l: 'FORMAT +DRIVE', sub: () => listMenu('FORMAT +DRIVE', [{ l: 'PROJ+PST+KIT', act: () => confirmBox('ERASE LIBRARY?', () => { LIB.presets = Array(2048).fill(null); LIB.kits = Array(128).fill(null); LIB.projects = {}; libSave('p'); libSave('k'); libSave('j'); pop('+DRIVE FORMATTED'); }) }]) },
      numItem('MASTER TUNE', 400, 480, () => J.mtune, v => { J.mtune = v; syncGlobals(); }, v => v + ' Hz'),
      { l: 'STARTUP MENU', act: () => openStartup() },
      { l: 'ABOUT', act: () => pop('TETRAPHON 0.1 · ' + (HOST ? 'NATIVE' : 'WEB/WASM'), 2500) }]) }
  ]));
}
// PROJECT MANAGER commands (13.1.3)
// the +Drive holds up to 128 projects: saved projects first, then the free slots
function projSlots() { const L = Object.keys(LIB.projects).sort().slice(0, 128); while (L.length < 128) L.push(null); return L; }
function emptySlotOps() {
  return listMenu('EMPTY SLOT', [
    { l: 'INIT NEW', act: () => { let i = 1; while (LIB.projects['PROJECT ' + i]) i++; const c = newProject(); c.name = 'PROJECT ' + i; LIB.projects[c.name] = JSON.stringify(c); libSave('j'); closeMenu(); pop(c.name + ' CREATED'); } },
    { l: 'SAVE TO', act: () => nameInput('PROJECT NAME', J.name, nm => { if (LIB.pprot[nm]) return pop('WRITE PROTECTED'); saveProjectAs(nm); closeMenu(); }) }
  ], { lr: d => { if (d < 0) closeMenu(); } });
}
function projectOps(n) {
  const prot = () => !!LIB.pprot[n];
  return listMenu(n, () => [
    { l: 'LOAD FROM', act: () => confirmBox('LOAD ' + n + '?', () => loadProject(LIB.projects[n])) },
    { l: 'SAVE TO', act: () => { if (prot()) return pop('WRITE PROTECTED'); confirmBox('SAVE ACTIVE PROJECT TO ' + n + '?', () => { J.name = n; LIB.projects[n] = JSON.stringify(J); libSave('j'); saveNow(); closeMenu(); pop('SAVED TO ' + n); }); } },
    { l: 'CLEAR', act: () => { if (prot()) return pop('WRITE PROTECTED'); confirmBox('CLEAR ' + n + '?', () => { const c = newProject(); c.name = n; LIB.projects[n] = JSON.stringify(c); libSave('j'); closeMenu(); pop(n + ' CLEARED'); }); } },
    { l: 'DELETE', act: () => { if (prot()) return pop('WRITE PROTECTED'); confirmBox('DELETE ' + n + '?', () => { delete LIB.projects[n]; libSave('j'); closeMenu(); closeMenu(); }); } },
    { l: 'RENAME', act: () => { if (prot()) return pop('WRITE PROTECTED'); nameInput('RENAME PROJECT', n, nm => { LIB.projects[nm] = LIB.projects[n]; delete LIB.projects[n]; if (J.name === n) J.name = nm; libSave('j'); closeMenu(); closeMenu(); }); } },
    { l: 'TOGGLE', v: () => prot() ? 'PROTECTED' : 'WRITABLE', act: () => { if (prot()) delete LIB.pprot[n]; else LIB.pprot[n] = 1; libSave('j'); } },
    ...(n === J.name ? [{ l: 'PURGE ALL', act: () => confirmBox('PURGE UNUSED POOL PRESETS?', () => { let c = 0; J.pool.forEach((p, i) => { if (p && !poolUsed(i)) { J.pool[i] = null; c++; } }); syncGlobals(); pop(c + ' PRESETS PURGED'); }) }] : [])
  ], { lr: d => { if (d < 0) closeMenu(); } });
}
// PATTERN > SAVE TO PROJ / RELOAD FROM PROJ (13.3.3-4): whole pattern, kit data or sequence data, against the saved project
function savedProject() { const pj = LIB.projects[J.name]; return pj ? (typeof pj === 'string' ? JSON.parse(pj) : pj) : null; }
function patternToProj(part) {
  const o = savedProject(); if (!o) return pop('SAVE THE PROJECT FIRST');
  o.pats = o.pats || {}; const P = deep(pat()), old = o.pats[J.cur] || newPattern();
  o.pats[J.cur] = part === 'kit' ? Object.assign(old, { kit: P.kit }) : part === 'seq' ? Object.assign(P, { kit: old.kit }) : P;
  LIB.projects[J.name] = JSON.stringify(o); libSave('j'); delete S.temp[J.cur]; pop(['PATTERN', 'KIT', 'SEQUENCE'][['whole', 'kit', 'seq'].indexOf(part)] + ' SAVED TO PROJECT');
}
function patternFromProj(part) {
  const o = savedProject(), sv = o && o.pats && o.pats[J.cur]; if (!sv) return pop('PATTERN NOT SAVED YET');
  const P = fixPattern(deep(sv));
  if (part === 'kit') pat().kit = P.kit; else if (part === 'seq') { P.kit = pat().kit; J.pats[J.cur] = P; } else J.pats[J.cur] = P;
  if (S.perf) S.perfKit = deep(pat().kit); syncPattern(true); engineSend({ t: 'reloadKit' }); pop('RELOADED FROM PROJECT');
}
function partMenu(title, fn, verb) { return listMenu(title, [['WHOLE PATTERN', 'whole'], ['KIT DATA', 'kit'], ['SEQUENCE DATA', 'seq']].map(([l, k]) => ({ l, act: () => confirmBox(verb + ' ' + l + '?', () => fn(k)) }))); }
function openMask(title, get, set, bits, extra, o = {}) {
  const ok = i => !(o.audioOnly && kit().tr[i].m === 'midi') && !(o.notSelf && i === S.trk);
  const T = typeof title === 'function' ? title : () => title;
  const m = listMenu(T(), () => [{ l: 'TRIG KEYS 1-16 TOGGLE TRACKS', v: () => '' }, ...Array.from({ length: 16 }, (_, i) => Object.assign(boolItem('TRACK ' + (i + 1) + (ok(i) ? '' : ' (N/A)'), () => get() >> i & 1, () => { if (ok(i)) set(get() ^ (1 << i)); }), { dim: !ok(i) })), ...extra.map((x, j) => boolItem(x, () => get() >> (16 + j) & 1, () => set(get() ^ (1 << (16 + j)))))], {
    keyx: k => {
      if (S.held.has('trk') && /^t\d+$/.test(k) && o.trackSel) { selectTrack(+k.slice(1)); m.title = T(); return true; }   // 9.6.1: select the active track inside the screen
      if (/^t\d+$/.test(k)) { const i = +k.slice(1); if (ok(i)) set(get() ^ (1 << i)); return true; }
      if (o.down && k === 'down' && m.i >= m.items().length - 1) { closeMenu(); o.down(); return true; }
    }
  });
  m.trigLights = i => !ok(i) ? 't-dark' : (get() >> i & 1) ? 't-gm' : (i === S.trk && o.trackSel ? 't-sel' : '');
  openMenu(m, true); return m;
}
function knobScreenMask() { }
// files: browser download / file picker, or the native save / open dialogs of the app and plugin
function saveFile(name, text) {
  if (HOST) { engineSend({ t: 'saveFile', name, d: text }); return; }
  const blob = new Blob([text], { type: 'application/json' }), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
}
function openFile(cb) {
  if (HOST) { window.__hostFileCb = cb; engineSend({ t: 'openFile' }); return; }
  const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json';
  i.onchange = () => { const f = i.files[0]; if (f) f.text().then(cb); };
  i.click();
}
const fileName = (n, ext) => (n || 'untitled').replace(/\W+/g, '_') + ext;
function exportProject() { saveFile(fileName(J.name || 'project', '.tetraphon.json'), JSON.stringify(J)); pop('EXPORTED'); }
function importProject() { openFile(t => { try { const o = JSON.parse(t); if (!o.pats) throw 0; loadProject(o); } catch (e) { pop('INVALID FILE'); } }); }
function factoryLibrary() { LIB.presets = factoryPresets(); while (LIB.presets.length < 2048) LIB.presets.push(null); LIB.kits = Array(128).fill(null); LIB.projects = {}; LIB.pprot = {}; libSave(); }
// STARTUP MENU (14): [TRIG 1] TEST MODE, [TRIG 2] EMPTY RESET, [TRIG 3] FACTORY RESET, [TRIG 4] OS UPGRADE, [TRIG 5] EXIT
function openStartup() {
  const acts = [() => runTestMode(),
    // EMPTY RESET: all patterns and presets of the active project are erased; the +Drive library stays
    () => confirmBox('EMPTY RESET?', () => { const n = J.name; loadProject(newProject()); J.name = n; saveNow(); pop('EMPTY RESET DONE'); }),
    // FACTORY RESET: the active project and the first project slot get the factory content, preset banks A and B the factory presets
    () => confirmBox('FACTORY RESET?', () => { const F = factoryPresets(); for (let i = 0; i < 512; i++) LIB.presets[i] = F[i] || null; const d = demoProject(); LIB.projects[d.name] = JSON.stringify(d); delete LIB.pprot[d.name]; libSave(); loadProject(d); pop('FACTORY RESET DONE'); }),
    () => pop('OS UPDATES COME WITH THE APP'), () => closeMenu()];
  const m = listMenu('STARTUP MENU', ['1 TEST MODE', '2 EMPTY RESET', '3 FACTORY RESET', '4 OS UPGRADE', '5 EXIT'].map((l, i) => ({ l, act: acts[i] })), { keyx: k => { if (/^t\d+$/.test(k)) { const i = +k.slice(1); if (i < 5) acts[i](); return true; } } });
  m.trigLights = i => i < 5 ? 't-key' : 't-dark';
  openMenu(m, true);
}
// STARTUP MENU TEST MODE (14.1): walks the keys / LEDs and plays every track once
function runTestMode() {
  closeAll(); let i = 0; pop('TEST MODE', 900);
  const step = () => {
    if (i >= 16) { S.testLed = -1; dirty = true; let st = 'OK'; try { localStorage.setItem('tp.test', '1'); localStorage.removeItem('tp.test'); } catch (e) { st = 'ERROR'; }
      const log = ['KEYS / LEDS: 16 OK', 'AUDIO ENGINE: ' + (HOST || window.TP_VOICES != null || audioOn ? 'RUNNING' : 'NOT STARTED'), 'TRACKS PLAYED: 16', 'STORAGE: ' + st, 'MIDI OUT: ' + ((J.midi.out ?? 3) ? 'ENABLED' : 'DISABLED'), 'ERRORS: ' + (st === 'OK' ? 0 : 1)];
      return openMenu(listMenu('TEST LOG', log.map(l => ({ l }))), true); }
    S.testLed = i; const n = trackNote(i); liveOn(i, n, 100); S.hit[i] = performance.now() + 150; const t = i; setTimeout(() => liveOff(t, n), 140);
    i++; dirty = true; setTimeout(step, 180);
  };
  step();
}
// SYSEX DUMP (13.5): backups of the project, a pattern or a preset as files
function openSysex() {
  const free = () => LIB.presets.findIndex(x => !x);
  openMenu(listMenu('SYSEX DUMP', [
    { l: 'SYSEX SEND', sub: () => listMenu('SYSEX SEND', [
      { l: 'PROJECT', act: () => exportProject() },
      { l: 'PATTERN ' + patName(J.cur), act: () => { saveFile(fileName('pattern_' + patName(J.cur) + '_' + (pat().name || ''), '.tpattern.json'), JSON.stringify({ type: 'pattern', d: pat() })); pop('PATTERN SENT'); } },
      { l: 'PRESET T' + (S.trk + 1), act: () => { saveFile(fileName('preset_' + (curSound().name || 'preset'), '.tpreset.json'), JSON.stringify({ type: 'preset', d: curSound() })); pop('PRESET SENT'); } }]) },
    { l: 'SYSEX RECEIVE', sub: () => listMenu('SYSEX RECEIVE', [
      { l: 'PATTERN TO ' + patName(J.cur), act: () => openFile(t => { try { const o = JSON.parse(t); if (o.type !== 'pattern') throw 0; J.pats[J.cur] = fixPattern(o.d); syncPattern(true); pop('PATTERN RECEIVED'); } catch (e) { pop('INVALID FILE'); } }) },
      { l: 'PRESET ANYWHERE', v: () => (LIB.presets.filter(x => !x).length) + ' FREE', act: () => openFile(t => { try { const o = JSON.parse(t); if (o.type !== 'preset') throw 0; const i = free(); if (i < 0) return pop('LIBRARY FULL'); LIB.presets[i] = fixSound(o.d); libSave('p'); pop('PRESET → SLOT ' + (i + 1)); } catch (e) { pop('INVALID FILE'); } }) }]) }]), true);
}

// ---------------------------------------------------------------- VOICE SETUP (10.7)
function openVoice() {
  const vc = () => pat().vc;
  const lockedTotal = () => vc().lock.reduce((a, b) => a + b, 0);
  openMenu(knobScreen('VOICE SETUP', () => [
    kv('STEAL', 0, 3, () => vc().steal, v => { vc().steal = v; syncPattern(); }, v => ['CYCLE', 'TRACK', 'LO', 'HI'][v]),
    kv('REUSE', 0, 1, () => vc().reuse, v => { vc().reuse = v; syncPattern(); }, yn),
    kv('VOICES', 0, 16, () => vc().lock[S.trk], v => { const others = lockedTotal() - vc().lock[S.trk]; vc().lock[S.trk] = Math.min(v, 16 - others); syncPattern(); }, v => v ? v + ' (' + (16 - lockedTotal()) + ')' : 'DYN'),
    null,
    kv('STATE', 0, 1, () => vc().uni[S.trk][0], v => { vc().uni[S.trk][0] = v; syncPattern(); }, yn),
    kv('V.AMNT', 2, 8, () => vc().uni[S.trk][1], v => { vc().uni[S.trk][1] = v; syncPattern(); }),
    kv('SPREAD', 0, 127, () => vc().uni[S.trk][2], v => { vc().uni[S.trk][2] = v; syncPattern(); }), null
  ], { extra: drawVoices, cpc: op => { if (op === 'copy') { S.clip.vc = deep(vc()); pop('VOICE SETUP COPIED'); } else if (op === 'paste' && S.clip.vc) { pat().vc = deep(S.clip.vc); syncPattern(); pop('VOICE SETUP PASTED'); } } }));
  Object.defineProperty(S.menu, 'sub', { get: () => 'T' + (S.trk + 1) });
}
function drawVoices() {
  const m = S.voiceMask || [0, 0, 0];
  for (let v = 0; v < 16; v++) { const word = v < 6 ? m[0] : v < 12 ? m[1] : m[2], sh = (v < 6 ? v : v < 12 ? v - 6 : v - 12) * 5, t = (word >> sh) & 31, x = 200 + (v % 8) * 7, y = 122 - (v < 8 ? 7 : 0); if (t) { inv(x, y - 5, 5, 5); } else frame(x, y - 5, 5, 5); }
  txt('VOICES', 192, 141, 7, 'right', '#9fe');
}

// ---------------------------------------------------------------- TEMPO (7.5)
// A BPM (pressed: 4 BPM steps, FUNC in PROJECT mode: PREP until FUNC is released), B decimals, D SWING, FUNC+E PROJECT/PATTERN,
// E-H metronome; LEVEL/DATA and [UP]/[DOWN] also set the tempo
const SIGS = []; [1, 2, 4, 8, 16].forEach(d => { for (let n = 1; n <= 16; n++) SIGS.push([n, d]); });
function openTempo() {
  const sigI = () => Math.max(0, SIGS.findIndex(x => x[0] === J.metro.n && x[1] === (J.metro.d || 4)));
  const m = knobScreen('TEMPO', () => [
    kv('BPM', 30, 300, () => Math.floor(S.tempoPrep ?? curBpm()), () => { }, v => S.tempoPrep != null ? v + ' PREP' : v),
    kv('FINE', 0, 9, () => Math.round(((S.tempoPrep ?? curBpm()) % 1) * 10), () => { }, v => '.' + v),
    kv('MODE', 0, 1, () => J.tmode, () => { }, v => (v ? 'PATTERN' : 'PROJECT')),
    kv('SWING', 50, 80, () => pat().sw, () => { }, v => v + '%'),
    S.func ? kv('MODE', 0, 1, () => J.tmode, () => { }, v => v ? 'PATTERN' : 'PROJECT') : kv('METRO', 0, 1, () => J.metro.on, () => { }, yn),
    kv('SIG', 0, SIGS.length - 1, sigI, () => { }, v => SIGS[v][0] + '/' + SIGS[v][1]),
    kv('PREROLL', 0, 16, () => J.metro.pre, () => { }, v => v ? v + ' BAR' : 'OFF'),
    kv('VOL', 0, 127, () => J.metro.vol, () => { })
  ], { keyx: k => { if (k === 'up' || k === 'down') { setBpm(curBpm() + (k === 'up' ? .1 : -.1)); return true; } if (k === 'tempo' && S.func) { tapTempo(); return true; } } });
  m.knob = (i, s, fast) => {
    if (i === 0) {
      const d = s * (fast && !S.func ? 4 : 1);
      if (S.func && J.tmode === 0) { S.tempoPrep = clamp(Math.round(((S.tempoPrep ?? curBpm()) + d) * 10) / 10, 30, 300); return; }   // PREP
      return setBpm(curBpm() + d);
    }
    if (i === 1) return setBpm(clamp(curBpm() + s * .1, 30, 300));
    if (i === 3) { pat().sw = clamp(pat().sw + s, 50, 80); return syncPattern(); }
    if (i === 4) { if (S.func) { J.tmode = s > 0 ? 1 : 0; engineSend({ t: 'glob', d: globalsJson(J) }); engineSend({ t: 'bpm', v: curBpm() }); save(); return pop('TEMPO MODE ' + (J.tmode ? 'PATTERN' : 'PROJECT')); } J.metro.on = s > 0 ? 1 : 0; return syncGlobals(); }
    if (i === 5) { const x = SIGS[clamp(sigI() + s, 0, SIGS.length - 1)]; J.metro.n = x[0]; J.metro.d = x[1]; return syncGlobals(); }
    if (i === 6) { J.metro.pre = clamp(J.metro.pre + s, 0, 16); return syncGlobals(); }
    if (i === 7) { J.metro.vol = clamp(J.metro.vol + s * (fast ? 8 : 1), 0, 127); return syncGlobals(); }
  };
  m.data = (s, fast) => setBpm(curBpm() + s * (fast ? 4 : 1));
  const d0 = m.draw; m.draw = () => { d0(); if (S.tempoPrep != null && (performance.now() / 300 | 0) % 2) { inv(2, 132, 30, 10); txt('PREP.', 17, 140, 7, 'center', '#000', 700); } };
  openMenu(m);
}

// ---------------------------------------------------------------- NOTE EDIT (10.12 / NOTE EDIT menu)
// NOTE PREVIEW (13.7.10): ALWAYS, PAUSED (only while the sequencer is stopped / paused), NEVER
function notePreview(n, v) {
  const m = J.pers.nprev || 0; if (m === 2 || (m === 1 && S.playing && !S.paused)) return;
  liveOn(S.trk, n, v); setTimeout(() => liveOff(S.trk, n), 250);
}
// NOTE EDIT (10.3.1): knobs E-H = NOTE, TIME, LEN, VEL of the highlighted note (FUNC: all notes of the step), LEVEL/DATA = keyboard MODE,
// press E / F sorts by pitch / time, [YES] picks a row up and puts it down, [FUNC]+[YES] previews, [TRIG] keys add notes like KEYBOARD mode
function openNoteEdit() {
  if (!S.rec) { S.rec = 'grid'; engineSend({ t: 'rec', on: 0 }); }
  const st = { step: Math.max(0, S.heldTrigs.length ? S.heldTrigs[0] : S.tpos[S.trk] >= 0 && !S.playing ? S.tpos[S.trk] : S.stepPage * 16), row: 0, move: false, sort: 0, arm: false };
  const tr = () => curTrack();
  const notesOf = (i, make) => {
    const s = tr().s[i]; if (!s) return make ? (tr().s[i] = { y: 1, l: {}, n: [[tr().tp.note, tr().tp.vel, tr().tp.len, 0]] }).n : [];
    if (s.n && s.n.length) return s.n;
    const one = [[s.l.note ?? tr().tp.note, s.l.vel ?? tr().tp.vel, s.l.len ?? tr().tp.len, 0]];
    if (make) { s.n = one; delete s.l.note; delete s.l.vel; delete s.l.len; if (s.y === 2) s.y = 1; return s.n; }
    return s.y === 1 ? one : [];
  };
  const cur = () => notesOf(st.step, false)[st.row];
  const row = () => { const n = notesOf(st.step, true); st.row = clamp(st.row, 0, n.length - 1); return n[st.row]; };   // the step may have changed under the cursor
  const COLS = [[0, 0, 127, noteName], [3, -23, 23, v => (v > 0 ? '+' : '') + v], [2, 0, 127, v => fmt(PD.len, v)], [1, 1, 127, v => v]];   // E NOTE, F TIME, G LEN, H VEL
  const addNote = (nn, vel) => { const a = notesOf(st.step, true); if (!a.find(x => x[0] === nn) && a.length < 16) a.push([nn, vel, tr().tp.len, 0]); syncPattern(); notePreview(nn, vel); };
  const sortRows = () => { const a = notesOf(st.step, false); if (!a.length) return; const r = a[st.row]; if (st.sort === 1) a.sort((x, y) => y[0] - x[0]); else if (st.sort === 2) a.sort((x, y) => x[3] - y[3]); st.row = Math.max(0, a.indexOf(r)); };
  const m = {
    title: 'NOTE EDIT',
    knobs: () => [null, null, null, null, ...COLS.map(([c, mn, mx, f], j) => kv(['NOTE', 'TIME', 'LEN', 'VEL'][j] + (st.sort === j + 1 ? '▼' : ''), mn, mx, () => cur() ? cur()[c] : (c === 1 ? 100 : c === 2 ? 14 : 0), () => { }, f))],
    knob: (i, d, fast) => {
      if (i < 4) return;
      const [c, mn, mx] = COLS[i - 4];
      const step1 = (n, x) => {
        if (c !== 0) return clamp(x + d * (fast && !S.func ? 8 : 1), mn, mx);
        // NOTE PARAM (13.7.6) applies here as well
        if (!!(J.pers.noteParam || 0) !== !!(fast && !S.func)) { const sc = scaleNotes(), root = kbs().root; let v = x; do { v += d; } while (v >= 0 && v <= 127 && !sc.includes(((v - root) % 12 + 12) % 12)); return clamp(v, 0, 127); }
        return clamp(x + d, 0, 127);
      };
      if (S.func) notesOf(st.step, true).forEach(n => n[c] = step1(n, n[c])); else { const r = row(); r[c] = step1(r, r[c]); if (c === 0) notePreview(r[0], r[1]); }
      if (st.sort) sortRows(); syncPattern();
    },
    knobPress: i => { if (i === 4 || i === 5) { st.sort = st.sort === i - 3 ? 0 : i - 3; sortRows(); pop(st.sort ? 'SORT BY ' + (st.sort === 1 ? 'PITCH' : 'TIME') : 'NO SORT'); } },
    data: s2 => { const v = clamp(kbs().fold + (s2 > 0 ? 1 : -1), 0, 5); kbSet('fold', v); pop('KB MODE ' + ['NORMAL', 'FOLDED', 'CHORD ROOT', 'CHORD CENTER', 'CHORD SPREAD', 'CHORD MEMORY'][v]); },
    extNote: (n, v, on) => { if (on && st.arm) addNote(n, v); },
    draw: () => {
      drawTop(); inv(0, 15, W, 12);
      txt('NOTE EDIT · ' + ((st.step >> 4) + 1) + ':' + String((st.step % 16) + 1).padStart(2, '0') + ' · T' + (S.trk + 1) + (st.arm ? ' · REC' : ''), 4, 24, 8, 'left', '#000', 700);
      txt(['NORMAL', 'FOLDED', 'CH.ROOT', 'CH.CENT', 'CH.SPRD', 'CH.MEM'][kbs().fold], 252, 24, 7, 'right', '#000');
      const L = notesOf(st.step, false);
      if (!L.length) txt('NO NOTE TRIG · TRIG KEYS / FUNC+DOWN ADD NOTES', 128, 62, 7.5, 'center', '#999');
      L.slice(0, 7).forEach((n, r) => { const y = 30 + r * 12; const sel = r === st.row; if (sel) { if (st.move) frame(0, y, W, 12); else inv(0, y, W, 12); } const c = sel && !st.move ? '#000' : '#fff';
        txt(noteName(n[0]), 8, y + 9, 8, 'left', c, 700); txt('TIME ' + (n[3] > 0 ? '+' : '') + n[3], 66, y + 9, 7.5, 'left', c); txt('LEN ' + fmt(PD.len, n[2]), 132, y + 9, 7.5, 'left', c); txt('VEL ' + n[1], 250, y + 9, 7.5, 'right', c); });
      const it = m.knobs(); drawKnobRow(it.slice(4), 116);
    },
    trigLights: i => { const n = kbNoteFor(i); return n == null ? 't-dark' : 't-key'; },
    key: (k, down) => {
      if (!down) return k === 'func' ? false : true;
      const L = notesOf(st.step, false), n = trackLen();
      if (st.move && (k === 'up' || k === 'down')) {   // move the picked up row among the rows with the same timing
        const a = notesOf(st.step, true), j = st.row + (k === 'up' ? -1 : 1);
        if (j >= 0 && j < a.length && a[j][3] === a[st.row][3]) { [a[j], a[st.row]] = [a[st.row], a[j]]; st.row = j; st.sort = 0; syncPattern(); }
        return true;
      }
      if (k === 'left' || k === 'right') {
        const d = k === 'left' ? -1 : 1;
        if (S.func) { for (let j = 1; j <= n; j++) { const i = ((st.step + d * j) % n + n) % n; if (tr().s[i] && tr().s[i].y === 1) { st.step = i; break; } } } else st.step = ((st.step + d) % n + n) % n;
        st.row = 0; st.move = false; S.stepPage = st.step >> 4; return true;
      }
      if (k === 'page' && S.func) { st.step = ((st.step >> 4) + 1) * 16 % Math.max(16, Math.ceil(n / 16) * 16); if (st.step >= n) st.step = 0; st.row = 0; S.stepPage = st.step >> 4; return true; }
      if (k === 'up') { if (S.func) { if (L.length) { const a = notesOf(st.step, true); a.splice(st.row, 1); if (!a.length) delete tr().s[st.step]; st.row = Math.max(0, st.row - 1); syncPattern(); } } else st.row = Math.max(0, st.row - 1); return true; }
      if (k === 'down') { if (S.func) { const a = notesOf(st.step, true); if (a.length && a.length < 16 && L.length) { const b = a[st.row]; a.splice(st.row + 1, 0, [clamp(b[0] - 3, 0, 127), b[1], b[2], b[3]]); st.row++; } syncPattern(); } else st.row = Math.min(L.length - 1, st.row + 1); return true; }
      if (k === 'no') { if (st.move) { st.move = false; return true; } closeMenu(); return true; }
      if (k === 'yes') { if (S.func) { L.forEach(x => { liveOn(S.trk, x[0], x[1]); setTimeout(() => liveOff(S.trk, x[0]), 300); }); } else if (L.length) st.move = !st.move; return true; }
      if (k === 'rec') { st.arm = !st.arm; pop(st.arm ? 'MIDI NOTE INPUT ON' : 'MIDI NOTE INPUT OFF'); return true; }
      if (S.held.has('trk') && /^t\d+$/.test(k)) return false;
      if (/^t\d+$/.test(k)) {
        const i = +k.slice(1);
        if (S.func) { const si = (st.step >> 4) * 16 + i; if (si < n) { st.step = si; st.row = 0; } return true; }   // [FUNC]+[TRIG] selects the step
        const ns = kbNotes(i); if (ns) ns.forEach(x => addNote(x, 100)); return true;
      }
      if (['stop', 'play'].includes(k) && S.func) return false;
      if (/^pg_/.test(k)) { closeAll(); return false; }
      return k !== 'func' && k !== 'play' && k !== 'stop';
    }
  };
  openMenu(m);
}
function drawKnobRow(items, y) {
  items.forEach((it, j) => { if (!it) return; const cx = 32 + j * 64; txt(it.def.l, cx, y + 8, 7, 'center', '#9a9a9a', 600); const v = it.get(); txt(String(it.fmt ? it.fmt(v) : v), cx, y + 20, 7.5, 'center', '#fff', 600); });
}

// ---------------------------------------------------------------- ARPEGGIATOR (9.7)
function openArp() {
  const st = { step: 0 };
  const A = () => curSound().arp;
  const m = knobScreen('ARPEGGIATOR', () => [
    kv('MODE', 0, 4, () => A().m, v => { A().m = v; if (v) A().lastM = v; sendSound(S.trk); }, v => ['OFF', 'TRUE', 'UP', 'DOWN', 'CYCL'][v]),
    kv('SPD', 0, 15, () => A().spd, v => { A().spd = v; sendSound(S.trk); }, v => PJ.rateL[v]),
    kv('RNG', 1, 4, () => A().rng, v => { A().rng = v; sendSound(S.trk); }),
    Object.assign(kv('N.LEN', 0, 127, () => A().nl, v => { A().nl = v; sendSound(S.trk); }), { fmt: v => fmt(PD.len, v) }),
    kv('OFS', -48, 48, () => A().ofs[st.step], v => { A().ofs[st.step] = v; sendSound(S.trk); }, v => (v > 0 ? '+' : '') + v),
    kv('LEN', 1, 16, () => A().len, v => { A().len = v; sendSound(S.trk); }), null, null
  ], {
    sub: () => 'T' + (S.trk + 1) + ' · STEP ' + (st.step + 1),
    keyx: k => {
      if (k === 'left' || k === 'right') { const d = k === 'left' ? -1 : 1; if (S.func) { const a = A(), L = a.len; const o = a.ofs.slice(0, L), u = a.mu.slice(0, L); for (let i = 0; i < L; i++) { a.ofs[(i + d + L) % L] = o[i]; a.mu[(i + d + L) % L] = u[i]; } sendSound(S.trk); } else st.step = clamp(st.step + d, 0, A().len - 1); return true; }
      if (k === 'down') { A().mu[st.step] = 1; sendSound(S.trk); return true; }
      if (k === 'up') { A().mu[st.step] = 0; sendSound(S.trk); return true; }
      if (/^t\d+$/.test(k)) { selectTrack(+k.slice(1)); st.step = Math.min(st.step, A().len - 1); return true; }   // 9.7: [TRIG] selects whose arpeggiator is edited
    },
    cpc: op => { const a = A(); if (op === 'copy') S.clip.arp = deep(a); else if (op === 'paste' && S.clip.arp) { curSound().arp = deep(S.clip.arp); sendSound(S.trk); } else if (op === 'clear') { curSound().arp = Object.assign(newArp(), { m: a.m }); sendSound(S.trk); } pop('ARP ' + op.toUpperCase()); }
  });
  Object.defineProperty(m, 'sub', { get: () => 'T' + (S.trk + 1) + ' · STEP ' + (st.step + 1) });
  m.trigLights = i => i === S.trk ? 't-sel' : (kit().tr[i].m === 'midi' ? 't-dark' : (kit().tr[i].arp.m ? 't-key' : ''));
  const d0 = m.draw; m.draw = () => { if (isMidi()) { drawTop(); inv(0, 15, W, 12); txt('ARPEGGIATOR · T' + (S.trk + 1), 4, 24, 8, 'left', '#000', 700); txt('NOT AVAILABLE ON MIDI TRACKS', 128, 80, 8, 'center', '#999'); return; } d0();
    for (let i = 0; i < A().len; i++) { const x = 4 + i * 15.5, y = 118; if (i === st.step) inv(x, y, 13, 9); else frame(x, y, 13, 9); txt(A().mu[i] ? '-' : String(A().ofs[i]), x + 6.5, y + 7, 6, 'center', i === st.step ? '#000' : '#fff'); } };
  openMenu(m);
}

// ---------------------------------------------------------------- QUANTIZE (10.10)
function openQuantize() {
  const orig = deep(pat().tr.map(t => t.s)); let qt = 0, qp = 0;
  const apply = () => pat().tr.forEach((t, ti) => { const q = ti === S.trk ? Math.max(qt, qp) : qp; for (const i in t.s) if (orig[ti][i]) t.s[i].m = Math.round((orig[ti][i].m || 0) * (1 - q / 127)); });
  openMenu(knobScreen('QUANTIZE', () => [null, null, null, null,
    kv('TRACK', 0, 127, () => qt, v => { qt = v; apply(); syncPattern(); }), null, null,
    kv('PATTERN', 0, 127, () => qp, v => { qp = v; apply(); syncPattern(); })], { keyx: k => { if (/^t\d+$/.test(k)) { selectTrack(+k.slice(1)); qt = 0; return true; } } }));
  Object.defineProperty(S.menu, 'sub', { get: () => 'T' + (S.trk + 1) });
}

// ---------------------------------------------------------------- MACHINE (FUNC+SYN)
function openMachine() {
  let cat = 0;
  const m = listMenu('MACHINE', () => cat === 0
    ? MACHS.map(id => ({ l: PJ.machines[id].name, v: () => curSound().m === id ? '◀' : '', act: () => { const s = curSound(); if (s.m !== id) { setMachine(s, id); if (id === 'midi') S.sub = Object.assign(S.sub, { syn: 0, fltr: 0, amp: 0 }); sendSound(S.trk); } closeMenu(); pop(PJ.machines[id].name); } }))
    : FILTS.map(id => ({ l: PJ.filters[id].name, v: () => curSound().f === id ? '◀' : '', dim: curSound().m === 'midi', act: () => { const s = curSound(); if (s.m === 'midi') return; if (s.f !== id) { setFilter(s, id); sendSound(S.trk); } closeMenu(); pop(PJ.filters[id].name); } })), {
    lr: d => { cat = clamp(cat + d, 0, 1); m.i = 0; }
  });
  Object.defineProperty(m, 'title', { get: () => cat ? '◀ FLTR MACHINES' : 'SYN MACHINES ▶' });
  openMenu(m);
}

// ---------------------------------------------------------------- SETUP (9.6)
function modSlots(key, title) {
  // 9.6.2: knobs A-D pick the destinations (pending until [YES]), E-H set the depths; LEVEL/DATA tests the modulation source
  const su = () => curSound().su, arr = () => { const a = su()[key]; while (a.length < 4) a.push(['', 0]); return a; };
  const dests = () => ['', ...Object.keys(curSound().p).filter(k => !(k in PD && PD[k] && PJ.trig.flat().some(p => p && p.k === k)) && defOf(curSound(), k))];
  const lab = k => { if (!k) return '---'; const d = defOf(curSound(), k); return d ? d.l : k; };
  const pend = [null, null, null, null], st = { test: 64 };
  const m = knobScreen(title, () => [0, 1, 2, 3].map(i => kv('DST' + (i + 1), 0, dests().length - 1, () => pend[i] != null ? pend[i] : Math.max(0, dests().indexOf(arr()[i][0])), v => { pend[i] = v; }, v => (pend[i] != null && (performance.now() / 250 | 0) % 2 ? '' : lab(dests()[v])))).concat(
    [0, 1, 2, 3].map(i => kv('DEP' + (i + 1), -128, 127, () => arr()[i][1], v => { arr()[i][1] = v; sendSound(S.trk); }, v => (v > 0 ? '+' : '') + v))), {
    keyx: k => {
      if (k === 'yes' && !S.func && pend.some(x => x != null)) { pend.forEach((v, i) => { if (v != null) arr()[i][0] = dests()[v]; pend[i] = null; }); sendSound(S.trk); pop('DESTINATIONS SET'); return true; }
      if (k === 'no' && pend.some(x => x != null)) { pend.fill(null); pop('SELECTION REVERTED'); return true; }
    }
  });
  m.data = (s, fast) => {   // test: key position, velocity or controller amount, then a short note
    st.test = clamp(st.test + s * (fast ? 8 : 2), 0, 127);
    const v = st.test, w = { at: 0, mw: 1, bc: 2, pb: 3 }[key];
    const note = key === 'kt' ? clamp(24 + Math.round(v * 72 / 127), 0, 127) : trackNote(S.trk), vel = key === 'vm' ? Math.max(1, v) : 100;
    if (w != null) engineSend({ t: 'ctl', w, v: w === 3 ? (v - 64) / 64 : v / 127 });
    clearTimeout(st.t); liveOn(S.trk, note, vel); st.t = setTimeout(() => { liveOff(S.trk, note); if (w != null) engineSend({ t: 'ctl', w, v: 0 }); }, 260);
    pop('TEST ' + (key === 'kt' ? noteName(note) : key === 'pb' ? (v - 64) : v));
  };
  openMenu(m, true);
}
function openSetup() {
  const su = () => curSound().su, K = () => kit();
  openMenu(listMenu('SETUP', [
    { l: 'KIT', sub: () => listMenu('KIT', [
      { l: 'CONTROL ALL CONFIG', act: () => openMask('CONTROL ALL CONFIG', () => K().ctl ?? 0xffff, v => { K().ctl = v; save(); }, 16, [], { audioOnly: true }) },
      { l: 'COMPRESSOR ROUTING', act: () => openMask('COMPRESSOR ROUTING', () => K().comp, v => { K().comp = v; syncPattern(); }, 21, ['IN L', 'IN R', 'DEL', 'REV', 'CHO'], { audioOnly: true }) },
      { l: 'TRACK LAYERING', act: () => openLayering() },
      { l: 'TRACK CHOKE', act: () => openChoke() },
      { l: 'PATTERN TRANSPOSE CONF', act: () => openMask('PATTERN TRANSPOSE CONF', () => K().ptc, v => { K().ptc = v; syncPattern(); }, 16, []) },
      { l: 'TRACK SWAP', act: openTrackSwap }]) },
    { l: 'TRACK', sub: () => listMenu('TRACK T' + (S.trk + 1), () => [
      optItem('PLAY MODE', ['POLY', 'POLY M.LFO', 'MONO', 'MONO LEG.'], () => su().play, v => { su().play = v; sendSound(S.trk); }),
      Object.assign(optItem('MONO NOTE PRIO', ['LAST', 'LOW', 'HIGH'], () => su().prio, v => { if (su().play >= 2) { su().prio = v; sendSound(S.trk); } }), { dim: su().play < 2 }),
      optItem('VELOCITY TO VOL', ['OFF', 'LOG', 'LIN', 'EXP', 'EXP 2'], () => su().vc, v => { su().vc = v; sendSound(S.trk); }),
      numItem('OCTAVE', -5, 5, () => su().oct, v => { su().oct = v; sendSound(S.trk); }, v => (v > 0 ? '+' : '') + v),
      numItem('PITCH BEND DEPTH', 0, 24, () => su().pbd, v => { su().pbd = v; sendSound(S.trk); }),
      { l: 'PORTAMENTO', sub: () => listMenu('PORTAMENTO', [
        optItem('TYPE', ['TRACK', 'VOICE', 'LEGATO ONLY'], () => su().pt, v => { su().pt = v; sendSound(S.trk); }),
        optItem('SLOPE', ['CONST RATE', 'CONST TIME'], () => su().ps, v => { su().ps = v; sendSound(S.trk); }),
        numItem('AMOUNT', 0, 100, () => su().pa, v => { su().pa = v; sendSound(S.trk); }),
        optItem('STYLE', ['GLIDE', 'GLISSANDO'], () => su().pst, v => { su().pst = v; sendSound(S.trk); }),
        optItem('GATING', ['OFF', 'ON'], () => su().pg, v => { su().pg = v; sendSound(S.trk); })]) },
      { l: 'KEY TRACKING', act: () => modSlots('kt', 'KEY TRACKING') }, { l: 'VELOCITY MOD', act: () => modSlots('vm', 'VELOCITY MOD') },
      { l: 'AFTERTOUCH', act: () => modSlots('at', 'AFTERTOUCH') }, { l: 'PITCH BEND', act: () => modSlots('pb', 'PITCH BEND') },
      { l: 'MODULATION WHEEL', act: () => modSlots('mw', 'MOD WHEEL') }, { l: 'BREATH CTRL', act: () => modSlots('bc', 'BREATH CTRL') },
      { l: 'RENAME', act: () => nameInput('PRESET NAME', curSound().name, nm => { curSound().name = nm; save(); }) }]) }
  ]));
}
// TRACK LAYERING / CHOKE (9.6.1): [TRK]+[TRIG] selects the active track, [DOWN] at the end of the list opens the choke screen
function openLayering() { const K = () => kit(); openMask(() => 'LAYER T' + (S.trk + 1) + ' → TRACKS', () => K().layer[S.trk], v => { K().layer[S.trk] = v & ~(1 << S.trk); syncPattern(); }, 16, [], { trackSel: true, notSelf: true, down: openChoke }); }
function openChoke() { const K = () => kit(); openMask(() => 'T' + (S.trk + 1) + ' CHOKES TRACKS', () => K().choke[S.trk], v => { K().choke[S.trk] = v & ~(1 << S.trk); syncPattern(); }, 16, [], { trackSel: true, notSelf: true }); }
function openTrackSwap() {
  let first = -1;
  const m = listMenu('TRACK SWAP', [{ l: 'HOLD TWO TRIG KEYS', v: () => first >= 0 && S.held.has('t' + first) ? 'T' + (first + 1) + ' + ?' : '' }], {
    keyx: k => { if (!/^t\d+$/.test(k)) return; const i = +k.slice(1); if (first >= 0 && !S.held.has('t' + first)) first = -1; if (first < 0) first = i; else if (i !== first) { const P = pat(), a = first; [P.tr[a], P.tr[i]] = [P.tr[i], P.tr[a]]; [P.kit.tr[a], P.kit.tr[i]] = [P.kit.tr[i], P.kit.tr[a]]; [P.kit.lvl[a], P.kit.lvl[i]] = [P.kit.lvl[i], P.kit.lvl[a]]; syncPattern(true); pop('TRACKS ' + (a + 1) + ' AND ' + (i + 1) + ' SWAPPED'); first = -1; } return true; }
  });
  m.trigLights = i => i === first ? 't-sel' : 't-key';
  openMenu(m, true);
}

// ---------------------------------------------------------------- EUCLIDEAN SEQUENCER (10.6)
function openEuclid() {
  const e = () => curTrack().euc, P = () => pat();
  openMenu(knobScreen('SEQUENCER · EUCLIDEAN', () => [
    kv('PL1', 0, trackLen(), () => e()[1], v => { e()[1] = v; syncPattern(); }),
    kv('PL2', 0, trackLen(), () => e()[2], v => { e()[2] = v; syncPattern(); }),
    P().mode === 1 ? kv('LEN', 2, 128, () => curTrack().len, v => { curTrack().len = v; syncPattern(); }) : null,
    kv('EUC', 0, 1, () => e()[0], v => {
      if (!v && S.func && e()[0]) { const mk = euclidMask(curTrack()), tr = curTrack(), s = {}; mk.forEach((x, i) => { if (x) s[i] = tr.s[i] && tr.s[i].y === 1 ? tr.s[i] : Object.assign({ l: {} }, tr.s[i] || {}, { y: 1 }); }); tr.s = s; }
      e()[0] = v; syncPattern();
    }, yn),
    kv('RO1', -64, 64, () => e()[3], v => { e()[3] = v; syncPattern(); }),
    kv('RO2', -64, 64, () => e()[4], v => { e()[4] = v; syncPattern(); }),
    kv('TRO', -64, 64, () => e()[5], v => { e()[5] = v; syncPattern(); }),
    kv('OP', 0, 3, () => e()[6], v => { e()[6] = v; syncPattern(); }, v => ['OR', 'XOR', 'AND', 'SUB'][v])
  ], { sub: 'T' + (S.trk + 1), extra: () => { const mk = euclidMask(curTrack()), n = Math.min(64, mk.length); for (let i = 0; i < n; i++) { const x = 4 + i * 3.9, y = 141; if (mk[i]) inv(x, y - 3, 3, 3); else { sc.fillStyle = '#444'; sc.fillRect(x, y - 1, 3, 1); } } } }));
}

// ---------------------------------------------------------------- KEYBOARD SETUP (8.5.2)
function openKbSetup() {
  const K = () => kbs(), chroma = () => scaleNotes().length === 12, shapeName = v => chroma() ? PJ.chords[v % PJ.chords.length][0] : PJ.shapes[v % PJ.shapes.length][0];
  const m = knobScreen('KEYBOARD SETUP', () => [
    kv('MODE', 0, 5, () => K().fold, v => kbSet('fold', v), v => ['NORMAL', 'FOLDED', 'CH.ROOT', 'CH.CENT', 'CH.SPRD', 'CH.MEM'][v]),
    kv('ROOT', 0, 11, () => K().root, v => kbSet('root', v), v => NOTE_N[v]),
    kv('SCALE', 0, PJ.scales.length - 1, () => K().scale, v => kbSet('scale', v), v => PJ.scales[v][0].slice(0, 9)),
    kv(chroma() ? 'TYPE' : 'SHAPE', 0, (chroma() ? PJ.chords.length : PJ.shapes.length) - 1, () => Math.min(K().shape, (chroma() ? PJ.chords.length : PJ.shapes.length) - 1), v => kbSet('shape', v), shapeName),
    (K().fold >= 2 && K().fold <= 4) ? kv('BASS OCT', 0, 3, () => K().bass, v => kbSet('bass', v), v => v ? '-' + v : 'OFF') : null,   // BASS OCT only in CHORD ROOT / CENTER / SPREAD
    (K().fold === 3 || K().fold === 4) ? kv('CENTER', 24, 108, () => kbCenter(), v => kbSet('center', v), noteName) : null, null, null
  ], {
    extra: () => {
      if (S.func && !S.kbCfgUsed) { inv(40, 40, 176, 56); txt('CONFIG', 128, 56, 8, 'center', '#000', 700); txt('MODE/ROOT/SCALE: ' + (K().cfg ? 'PER TRACK' : 'PER PATTERN'), 128, 72, 7.5, 'center', '#000'); txt('LEFT/RIGHT TO CHANGE', 128, 86, 7, 'center', '#000'); return; }
      for (let i = 0; i < 16; i++) { const n = kbNoteFor(i), x = 8 + i * 15, y = 130; if (n == null) { sc.fillStyle = '#333'; sc.fillRect(x, y, 12, 10); } else { inv(x, y, 12, 10); txt(NOTE_N[n % 12], x + 6, y + 8, 6, 'center', '#000', 700); } }
      if (K().fold === 3 || K().fold === 4) { const c = kbCenter(), x = 8 + clamp((c % 12) * 15 * 16 / 12, 0, 235); txt('▲', x + 6, 129, 6, 'center', '#9fe'); }
    },
    keyx: k => {
      if (k === 'func') { S.kbCfgUsed = false; return false; }
      if (S.func && (k === 'left' || k === 'right')) { const d = kbData(); d.cfg = d.cfg ? 0 : 1; S.kbCfgUsed = false; save(); pop('KB CONFIG ' + (d.cfg ? 'PER TRACK' : 'PER PATTERN')); return true; }
      if (k === 'up' || k === 'plus' || k === 'down' || k === 'minus') { S.kbOct = clamp(S.kbOct + (k === 'up' || k === 'plus' ? 1 : -1), -5, 4); pop('OCTAVE ' + S.kbOct); return true; }
      if (k === 'yes' && S.func) { S.kbCfgUsed = true; openChordLearn(); return true; }                     // CHORD MEMORY LEARN
      if (k === 'kb') { S.kb = !S.kb; return true; }
      if (S.held.has('trk') && /^t\d+$/.test(k)) return false;
      if (/^t\d+$/.test(k) && +k.slice(1) < 8) { kbSet('shape', +k.slice(1)); pop('SHAPE ' + shapeName(+k.slice(1))); return true; }
      if (/^t\d+$/.test(k)) return true;
    },
    // CHORD MEMORY: copy / paste / clear the 16 chords of the pattern
    cpc: op => { if (K().fold !== 5) return pop('CHORD MEMORY MODE ONLY'); const P = pat(); if (op === 'copy') { S.clip.chords = deep(P.chords || []); pop('CHORDS COPIED'); } else if (op === 'paste') { if (S.clip.chords) { P.chords = deep(S.clip.chords); save(); pop('CHORDS PASTED'); } } else { P.chords = Array(16).fill(null); save(); pop('CHORDS CLEARED'); } }
  });
  Object.defineProperty(m, 'sub', { get: () => (K().cfg ? 'T' + (S.trk + 1) + ' · ' : '') + 'OCT ' + (S.kbOct > 0 ? '+' : '') + S.kbOct });
  openMenu(m);
}
// CHORD MEMORY LEARN (8.5.2): play a chord on the TRIG keys (or MIDI), YES, pick a slot with a TRIG key, YES
function openChordLearn() {
  const st = { notes: [], stage: 0, slot: 0 };
  const P = () => { const x = pat(); if (!x.chords) x.chords = Array(16).fill(null); return x.chords; };
  const play = ns => ns.forEach(n => { liveOn(S.trk, n, 100); setTimeout(() => liveOff(S.trk, n), 400); });
  openMenu({
    title: 'CHORD MEMORY LEARN',
    extNote: (n, v, on) => { if (on && !st.stage && !st.notes.includes(n) && st.notes.length < 8) { st.notes.push(n); st.notes.sort((a, b) => a - b); } },
    draw: () => {
      drawTop(); inv(0, 15, W, 12); txt('CHORD MEMORY LEARN · ' + (st.stage ? 'SELECT SLOT' : 'PLAY CHORD'), 4, 24, 8, 'left', '#000', 700);
      txt(st.notes.length ? st.notes.map(noteName).join(' ') : '---', 128, 62, 11, 'center', '#fff', 700);
      txt(st.stage ? 'TRIG = SLOT ' + (st.slot + 1) + '  ·  YES SAVES' : 'FUNC+NO CLEAR · FUNC+YES PREVIEW · YES NEXT', 128, 92, 7, 'center', '#999');
      for (let i = 0; i < 16; i++) { const x = 8 + i * 15; if (P()[i]) inv(x, 118, 12, 8); else { sc.fillStyle = '#333'; sc.fillRect(x, 118, 12, 8); } if (st.stage && i === st.slot) { sc.fillStyle = '#ff3b30'; sc.fillRect(x, 128, 12, 2); } }
    },
    trigLights: i => st.stage ? (i === st.slot ? 't-sel' : P()[i] ? 't-key' : 't-dark') : (kbNoteFor(i) == null ? 't-dark' : ''),
    key: (k, down) => {
      if (!down) { if (/^t\d+$/.test(k) && !st.stage) { const n = kbNoteFor(+k.slice(1)); if (n != null) liveOff(S.trk, n); } return k === 'func' ? false : true; }
      if (/^t\d+$/.test(k)) {
        const i = +k.slice(1);
        if (st.stage) st.slot = i;
        else { const n = kbNoteFor(i); if (n != null) { if (!st.notes.includes(n) && st.notes.length < 8) st.notes.push(n); st.notes.sort((a, b) => a - b); liveOn(S.trk, n, 100); } }
        return true;
      }
      if (k === 'no') { if (S.func && !st.stage) { st.notes = []; return true; } if (st.stage) { st.stage = 0; return true; } closeMenu(); return true; }
      if (k === 'yes') {
        if (S.func) { play(st.notes); return true; }
        if (!st.stage) { if (st.notes.length) st.stage = 1; return true; }
        P()[st.slot] = st.notes.map(n => n - 12 * S.kbOct); save(); pop('CHORD → SLOT ' + (st.slot + 1)); st.notes = []; st.stage = 0; return true;
      }
      return k !== 'func';
    }
  }, true);
}


// ---------------------------------------------------------------- BANK, TRIG MODE
function openBankSelect() {
  const st = { stage: 0 };
  const m = listMenu('BANK SELECT', () => BANKS.split('').map((b, i) => ({ l: 'BANK ' + b, v: () => i === S.bank ? '◀' : '', act: () => { S.bank = i; st.stage = 1; m.title = 'BANK ' + BANKS[i] + ' · SELECT PATTERN'; } })), {
    keyx: k => {
      if (/^t\d+$/.test(k)) { const i = +k.slice(1);
        if (st.stage === 0) { if (i >= 8) { S.bank = i - 8; m.i = S.bank; st.stage = 1; m.title = 'BANK ' + BANKS[S.bank] + ' · SELECT PATTERN'; } return true; }
        closeMenu(); selectPattern(S.bank * 16 + i); return true; }
      if (k === 'ptn') { closeMenu(); return true; }
      if (k === 'up' || k === 'down') { S.bank = clamp(S.bank + (k === 'up' ? -1 : 1), 0, 7); m.i = S.bank; return true; }
    }
  });
  m.i = S.bank;
  m.trigLights = i => st.stage === 0 ? (i >= 8 ? (i - 8 === S.bank ? 't-sel' : 't-key') : 't-dark') : (S.bank * 16 + i === J.cur ? 't-sel' : (J.pats[S.bank * 16 + i] && !J.pats[S.bank * 16 + i].empty ? 't-has' : ''));
  openMenu(m);
}
// CHAIN CREATOR (10.1.3): [PTN], [FUNC]+[YES]; [LEFT]/[RIGHT] bank, [TRIG] adds a pattern, [FUNC]+[LEFT] removes the last one, [YES] confirms
function openChainCreator(done) {
  const L = [];
  const m = {
    title: 'CHAIN',
    draw: () => {
      drawTop(); inv(0, 15, W, 12); txt('CHAIN CREATOR · BANK ' + BANKS[S.bank], 4, 24, 8, 'left', '#000', 700); txt(L.length + '/64', 252, 24, 7, 'right', '#000');
      for (let j = 0; j < Math.min(L.length, 40); j++) { const x = 4 + (j % 8) * 31, y = 40 + (j / 8 | 0) * 16; frame(x, y - 9, 28, 12); txt(patName(L[j]), x + 14, y, 7.5, 'center', '#fff', 600); }
      if (!L.length) txt('PRESS TRIG KEYS TO ADD PATTERNS', 128, 80, 7.5, 'center', '#999');
      txt('YES CONFIRM · NO CANCEL · FUNC+LEFT DELETE', 128, 140, 6.5, 'center', '#9fe');
    },
    trigLights: i => { const p = S.bank * 16 + i; return L[L.length - 1] === p ? 't-sel' : (J.pats[p] && !J.pats[p].empty ? 't-has' : ''); },
    key: (k, down) => {
      if (!down) return k !== 'func';
      if (/^t\d+$/.test(k)) { if (L.length < 64) L.push(S.bank * 16 + +k.slice(1)); return true; }
      if (k === 'left' && S.func) { L.pop(); return true; }
      if (k === 'left' || k === 'right') { S.bank = clamp(S.bank + (k === 'left' ? -1 : 1), 0, 7); return true; }
      if (k === 'yes') { closeMenu(); if (L.length) { if (done) done(L.slice()); else if (L.length === 1) selectPattern(L[0]); else setChain(L.slice()); } return true; }
      if (k === 'no') { closeMenu(); return true; }
      return k !== 'func';
    }
  };
  openMenu(m, !!done);
}
function openTrigMode() {
  const m = listMenu('TRIG MODE', ['TRACKS', 'VELOCITIES', 'RETRIGS', 'PRESET POOL'].map((l, i) => ({ l, v: () => S.trigMode === i ? '◀' : '', dim: i >= 2 && isMidi(), act: () => { if (i >= 2 && isMidi()) return pop('AUDIO TRACKS ONLY'); S.trigMode = i; closeMenu(); pop('TRIG MODE ' + l); } })));
  m.i = S.trigMode; openMenu(m);
}

// ---------------------------------------------------------------- PAGE SETUP (10.11)
const SPEEDS = ['1/8X', '1/4X', '1/2X', '3/4X', '1X', '3/2X', '2X'];
function openPageSetup() {
  const P = () => pat();
  const setLen = (o, v) => { const old = o.len; o.len = v; if (v > old && (J.pers.autocopy ?? 1)) { const tracks = o === P() ? P().tr : [o]; tracks.forEach(t => { for (let i = old; i < v; i++) if (t.s[i % old] && !t.s[i]) t.s[i] = deep(t.s[i % old]); }); } syncPattern(); };
  const m = knobScreen('PAGE SETUP', () => P().mode === 0
    ? [kv('LENGTH', 2, 128, () => P().len, v => { setLen(P(), v); P().tr.forEach(t => t.len = v); }), kv('SPEED', 0, 6, () => P().spd, v => { P().spd = v; P().tr.forEach(t => t.spd = v); syncPattern(); }, v => SPEEDS[v]), null, null, null, null, null, null]
    : [kv('TRK LEN', 2, 128, () => curTrack().len, v => setLen(curTrack(), v)), kv('TRK SPD', 0, 6, () => curTrack().spd, v => { curTrack().spd = v; syncPattern(); }, v => SPEEDS[v]), null, null,
       kv('CHANGE', 0, 1024, () => P().chg, v => { P().chg = v; syncPattern(); }, v => v ? v : 'OFF'), kv('RESET', 0, 1024, () => P().rst, v => { P().rst = v; syncPattern(); }, v => v ? v : 'INF'),
       kv('MASTER', 2, 128, () => P().len, v => { P().len = v; syncPattern(); }), null], {
    funcYes: () => { P().mode = P().mode ? 0 : 1; if (!P().mode) P().tr.forEach(t => { t.len = P().len; t.spd = P().spd; }); syncPattern(); pop(P().mode ? 'PER TRACK' : 'PER PATTERN'); },
    keyx: k => {
      if (/^t\d+$/.test(k)) { const i = +k.slice(1), o = P().mode ? curTrack() : P(), base = Math.floor((o.len - 1) / 16) * 16; const v = clamp(base + i + 1, 2, 128); if (P().mode) setLen(curTrack(), v); else { setLen(P(), v); P().tr.forEach(t => t.len = v); } return true; }
      if (k === 'page') { const o = P().mode ? curTrack() : P(); const v = (Math.floor((o.len - 1) / 16) + 1) % 8 * 16 + 16; if (P().mode) setLen(curTrack(), v); else { setLen(P(), v); P().tr.forEach(t => t.len = v); } return true; }
      if (S.func && (k === 'up' || k === 'down')) { const L = [2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128], o = P().mode ? curTrack() : P(); const v = k === 'up' ? (L.find(x => x > o.len) ?? 128) : ([...L].reverse().find(x => x < o.len) ?? 2); if (P().mode) setLen(curTrack(), v); else { setLen(P(), v); P().tr.forEach(t => t.len = v); } return true; }
    }
  });
  Object.defineProperty(m, 'sub', { get: () => P().mode ? 'PER TRACK · T' + (S.trk + 1) : 'PER PATTERN' });
  m.trigLights = i => { const o = P().mode ? curTrack() : P(), base = Math.floor((o.len - 1) / 16) * 16; return base + i < o.len ? 't-key' : 't-dark'; };
  openMenu(m);
}

// ---------------------------------------------------------------- SONG MODE (10.13)
const LABELS = ['---', 'INTRO', 'VERSE', 'CHORUS', 'BRIDGE', 'BREAK', 'DROP', 'BUILD', 'OUTRO', 'A', 'B', 'C', 'D'];
function ensureSong(i) { if (!J.songs[i]) J.songs[i] = { name: 'SONG ' + (i + 1), loop: 1, rows: [] }; return J.songs[i]; }
function newSongRow(p) { const P = pat(p); return { p, n: 1, len: 0, bpm: 0, lab: 0, mute: P.pm || null }; }
function selectSong(i) { J.song = i; ensureSong(i); S.songMode = true; S.songRow = 0; S.chain = null; syncGlobals(); setTimeout(() => engineSend({ t: 'song', i, on: 1 }), 40); pop('SONG ' + (i + 1)); }
// SONG EDIT (10.13): [UP]/[DOWN] rows, [LEFT]/[RIGHT] columns, LEVEL/DATA or any knob edits the highlighted column
function openSongEdit() {
  const s = ensureSong(J.song);
  if (!s.rows.length) {   // empty song: INSERT ROW / CREATE ROWS FROM CHAIN
    openMenu(listMenu('SONG ' + (J.song + 1) + ' IS EMPTY', [
      { l: 'INSERT ROW', act: () => { s.rows.push(newSongRow(J.cur)); syncGlobals(); closeMenu(); openSongEdit(); } },
      { l: 'CREATE ROWS FROM CHAIN', sub: () => listMenu('CREATE ROWS FROM CHAIN', [
        { l: 'FROM CURRENT CHAIN', dim: !(S.chain && S.chain.length), act: () => { if (!(S.chain && S.chain.length)) return pop('NO CHAIN'); s.rows = S.chain.map(newSongRow); syncGlobals(); closeAll(); openSongEdit(); } },
        { l: 'NEW CHAIN', act: () => openChainCreator(L => { s.rows = L.map(newSongRow); syncGlobals(); closeAll(); openSongEdit(); }) }]) }]));
    return;
  }
  const st = { col: 2, muteEdit: false };
  const rows = () => s.rows;
  const cur = () => rows()[clamp(m.i, 0, rows().length - 1)];
  const COLS = ['#', 'LABEL', 'PTN', 'CNT', 'LEN', 'BPM', 'MUTE'], xs = [4, 22, 76, 108, 136, 170, 206];
  const edit = (col, d, fast) => {
    if (m.i >= rows().length) { s.loop = s.loop ? 0 : 1; return syncGlobals(); }
    const r = cur();
    if (col === 1) r.lab = clamp((r.lab || 0) + d, 0, LABELS.length - 1);
    else if (col === 2) { r.p = clamp(r.p + d * (fast ? 16 : 1), 0, 127); r.mute = pat(r.p).pm || null; }   // FUNC: banks; the row mute follows the pattern
    else if (col === 3) r.n = clamp(r.n + d, 1, 99);
    else if (col === 4) { let v = r.len || 0; v = v === 0 && d > 0 ? Math.max(2, pat(r.p).len) : clamp(v + d * (fast ? 16 : 1), 1, 1024); r.len = v < 2 ? 0 : v; }
    else if (col === 5) r.bpm = clamp((r.bpm || 0) + d * (fast ? 10 : 1), 0, 300);
    else return;
    syncGlobals();
  };
  const lenTxt = v => !v ? '---' : v > 999 ? 'K' + String(v - 1000).padStart(2, '0') : String(v);
  const m = {
    title: 'SONG EDIT', i: clamp(S.songRow, 0, s.rows.length),
    knob: (k, d, fast) => edit(st.col, d, fast),
    data: (d, fast) => edit(st.col, d, fast),
    draw: () => {
      inv(0, 0, W, 12); txt('SONG ' + String(J.song + 1).padStart(2, '0') + ' · ' + s.name, 4, 9, 8, 'left', '#000', 700);
      if (S.songMode) txt((S.playing ? '▶ ' : '■ ') + (S.songRow + 1) + '/' + rows().length, 252, 9, 7.5, 'right', '#000', 700);
      COLS.forEach((h, i) => { if (i === st.col) { inv(xs[i] - 2, 15, (xs[i + 1] || W) - xs[i], 9); txt(h, xs[i], 22, 6.5, 'left', '#000', 700); } else txt(h, xs[i], 22, 6.5, 'left', '#9fe', 600); });
      const all = [...rows(), null], top = clamp(m.i - 4, 0, Math.max(0, all.length - 8));
      for (let j = 0; j < 9 && top + j < all.length; j++) {
        const r = all[top + j], y = 26 + j * 12.5, sel = top + j === m.i;
        if (sel) { sc.setLineDash([2, 2]); sc.strokeStyle = '#fff'; sc.beginPath(); sc.moveTo(0, y + .5); sc.lineTo(W, y + .5); sc.moveTo(0, y + 12.5); sc.lineTo(W, y + 12.5); sc.stroke(); sc.setLineDash([]); }
        if (!r) { txt('END: ' + (s.loop ? 'LOOP' : 'STOP'), 22, y + 9, 7.5, 'left', '#fff', 700); continue; }
        const play = S.songMode && S.songRow === top + j;
        const cell = (i, t, bold) => { const hl = sel && i === st.col; if (hl) inv(xs[i] - 2, y + 1, (xs[i + 1] || W) - xs[i], 11); txt(t, xs[i], y + 9, 7, 'left', hl ? '#000' : '#fff', bold ? 700 : 500); };
        cell(0, (play ? '▸' : '') + String(top + j + 1).padStart(2, '0')); cell(1, LABELS[r.lab || 0]); cell(2, patName(r.p), true); cell(3, String(r.n));
        cell(4, lenTxt(r.len)); cell(5, r.bpm ? String(r.bpm) : '---');
        cell(6, r.mute == null || !r.mute ? '---' : Array.from({ length: 16 }, (_, t) => r.mute >> t & 1 ? '-' : '·').join(''));
      }
      if (st.muteEdit) { inv(0, 132, W, 12); txt('ROW MUTE: TRIG KEYS · YES/NO DONE', 128, 141, 7, 'center', '#000', 700); }
    },
    trigLights: i => { if (st.muteEdit) { const r = cur(); return r && r.mute >> i & 1 ? 't-off' : 't-gm'; } const r = rows()[clamp(S.songRow, 0, rows().length - 1)]; return r && pat(r.p).tr[i] && Object.keys(pat(r.p).tr[i].s).length ? 't-has' : ''; },
    key: (k, down) => {
      if (!down) return k === 'func' ? false : true;
      const n = rows().length;
      if (st.muteEdit) { if (/^t\d+$/.test(k)) { const r = cur(); r.mute = (r.mute || 0) ^ (1 << +k.slice(1)); syncGlobals(); return true; } if (k === 'yes' || k === 'no') { st.muteEdit = false; return true; } return k !== 'func'; }
      if (k === 'up' && S.func) { if (n > 1 && m.i < n) { rows().splice(m.i, 1); m.i = clamp(m.i, 0, rows().length - 1); syncGlobals(); } return true; }
      if (k === 'down' && S.func) { if (n < 99) { const r = cur() || rows()[n - 1]; rows().splice(Math.min(m.i + 1, n), 0, deep(r)); m.i = Math.min(m.i + 1, rows().length - 1); syncGlobals(); } return true; }
      if (k === 'up' || k === 'down') { m.i = clamp(m.i + (k === 'up' ? -1 : 1), 0, n); return true; }
      if (k === 'left' || k === 'right') { st.col = clamp(st.col + (k === 'left' ? -1 : 1), 0, 6); return true; }
      if (k === 'yes') {
        if (m.i >= n) { s.loop = s.loop ? 0 : 1; syncGlobals(); return true; }
        if (st.col === 0) { S.songRow = m.i; engineSend({ t: 'songLoc', r: m.i }); pop('PLAYHEAD → ROW ' + (m.i + 1)); return true; }   // move the playhead
        if (st.col === 5) { openTempo(); return true; }
        if (st.col === 6) { st.muteEdit = true; const r = cur(); if (r.mute == null) r.mute = 0; return true; }
        return true;
      }
      if (k === 'tempo') { openTempo(); return true; }
      if (k === 'no' || (k === 'song' && S.func)) { closeMenu(); return true; }
      if (S.held.has('trk') && /^t\d+$/.test(k)) return false;
      if (/^t\d+$/.test(k)) {   // preview the presets of the pattern on the playhead row
        const r = rows()[clamp(S.songRow, 0, n - 1)], t = +k.slice(1); if (!r) return true; const P = pat(r.p), nn = P.tr[t].tp.note;
        engineSend({ t: 'prev', d: soundJson(P.kit.tr[t]) }); liveOn(-1, nn, 100); setTimeout(() => liveOff(-1, nn), 350); return true;
      }
      return false;
    },
    cpc: op => { if (m.i >= rows().length) return; if (op === 'copy') { S.clip.row = deep(cur()); pop('ROW COPIED'); } else if (op === 'paste' && S.clip.row) { rows()[m.i] = deep(S.clip.row); syncGlobals(); pop('ROW PASTED'); } else if (op === 'clear') { const r = cur(); r.len = 0; r.bpm = 0; r.mute = pat(r.p).pm || null; syncGlobals(); pop('ROW RESET'); } }
  };
  m.knobs = () => [kv('LABEL', 0, LABELS.length - 1, () => cur() ? cur().lab || 0 : 0, () => { }), kv('PTN', 0, 127, () => cur() ? cur().p : 0, () => { }), kv('CNT', 1, 99, () => cur() ? cur().n : 1, () => { }), kv('LEN', 0, 1024, () => cur() ? cur().len : 0, () => { }), kv('BPM', 0, 300, () => cur() ? cur().bpm : 0, () => { }), null, null, null];
  openMenu(m);
}
