// Tetraphon — menus and special screens (PRESET/KIT, SETTINGS, VOICE, TEMPO, NOTE EDIT, ARP, SETUP, SONG ...).
'use strict';
const LIB = { presets: [], kits: [], projects: {} };
const TAGS = ['BASS', 'LEAD', 'PAD', 'KEYS', 'PLUCK', 'DRUM', 'KICK', 'SNARE', 'HIHAT', 'PERC', 'FX', 'NOISE', 'BELL', 'ARP', 'CHORD', 'EVOLVE'];
function libLoad() {
  try { const p = JSON.parse(localStorage.getItem('tp.presets') || 'null'); if (p) LIB.presets = p; } catch (e) { }
  try { const k = JSON.parse(localStorage.getItem('tp.kits') || 'null'); if (k) LIB.kits = k; } catch (e) { }
  try { LIB.projects = JSON.parse(localStorage.getItem('tp.projects') || '{}') || {}; } catch (e) { LIB.projects = {}; }
  let stored = null; try { stored = localStorage.getItem('tp.presets'); } catch (e) { }
  if (stored == null && !LIB.presets.length) LIB.presets = factoryPresets();   // first start (an EMPTY RESET keeps it empty)
  while (LIB.presets.length < 2048) LIB.presets.push(null);
  while (LIB.kits.length < 128) LIB.kits.push(null);
}
function libSave(which) {
  try {
    if (!which || which === 'p') localStorage.setItem('tp.presets', JSON.stringify(trimNulls(LIB.presets)));
    if (!which || which === 'k') localStorage.setItem('tp.kits', JSON.stringify(trimNulls(LIB.kits)));
    if (!which || which === 'j') localStorage.setItem('tp.projects', JSON.stringify(LIB.projects));
  } catch (e) { pop('STORAGE FULL'); }
  if (HOST) engineSend({ t: 'lib', d: JSON.stringify({ presets: trimNulls(LIB.presets), kits: trimNulls(LIB.kits), projects: LIB.projects }) });
}
function trimNulls(a) { let n = a.length; while (n > 0 && !a[n - 1]) n--; return a.slice(0, n); }

// ---------------------------------------------------------------- generic menu plumbing
function openMenu(m, push) { if (push && S.menu) S.menuStack.push(S.menu); else if (!push) S.menuStack = []; m.i = m.i || 0; S.menu = m; dirty = true; }
function closeMenu() { if (S.menu && S.menu.onClose) S.menu.onClose(); S.menu = S.menuStack.pop() || null; dirty = true; }
function closeAll() { while (S.menu) closeMenu(); }
function listMenu(title, items, o = {}) {
  const m = Object.assign({ title, items: typeof items === 'function' ? items : () => items, i: 0 }, o);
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
  $('#nameTitle').textContent = title; inp.value = value || ''; box.classList.add('on'); setTimeout(() => { inp.focus(); inp.select(); }, 30);
  const fin = ok => { S.naming = false; S.nameFin = null; box.classList.remove('on'); inp.onkeydown = null; $('#nameOk').onclick = $('#nameNo').onclick = null; if (ok) done(inp.value.toUpperCase().slice(0, 15) || 'UNTITLED'); };
  inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') fin(true); if (e.key === 'Escape') fin(false); };
  $('#nameOk').onclick = () => fin(true); $('#nameNo').onclick = () => fin(false);
  S.nameFin = fin;
}
function confirmBox(q, yes) { openMenu(listMenu(q, [{ l: 'YES', act: () => { closeMenu(); yes(); } }, { l: 'NO', act: () => closeMenu() }]), true); }

// ---------------------------------------------------------------- PRESET/KIT (9.2)
function openPresetMenu() {
  openMenu(listMenu('PRESET/KIT', [
    { l: 'LOAD (PRESET)', act: openPresetLoad }, { l: 'SAVE (PRESET)', act: () => openPresetSave(false) }, { l: 'MANAGE (PRESET)', act: openPresetManage },
    { l: 'POOL', act: openPool }, { l: 'LOAD (KIT)', act: openKitLoad }, { l: 'SAVE (KIT)', act: openKitSave }, { l: 'MANAGE (KIT)', act: openKitManage }
  ]));
}
let presetSort = 0, presetTag = null;
function presetList() {
  let L = LIB.presets.map((p, i) => p ? { p, i } : null).filter(Boolean);
  if (presetTag) L = L.filter(x => (x.p.tags || []).includes(presetTag));
  if (presetSort) L.sort((a, b) => a.p.name.localeCompare(b.p.name));
  return L;
}
function previewSound(s, on) { engineSend({ t: 'prev', d: soundJson(s) }); if (on !== false) { liveOn(-1, trackNote(S.trk), 100); setTimeout(() => liveOff(-1, trackNote(S.trk)), 450); } }
function openPresetLoad() {
  const m = listMenu('LOAD PRESET', () => presetList().map(x => ({ l: String(x.i + 1).padStart(4, '0') + ' ' + x.p.name, v: () => (x.p.tags || []).slice(0, 2).join(' '), act: () => { loadPresetToTrack(deep(x.p)); closeAll(); } })), {
    hint: presetTag ? presetTag : (presetSort ? 'ABC' : '123'),
    funcYes: () => { const x = presetList()[m.i]; if (x) previewSound(x.p); },
    left: () => openMenu(listMenu('SORTING', [
      { l: 'ADD TO PRESET POOL', act: () => { const x = presetList()[m.i]; if (x) addToPool(x.p); closeMenu(); } },
      { l: presetSort ? 'SORT 123' : 'SORT ABC', act: () => { presetSort ^= 1; closeMenu(); } },
      { l: 'FILTER', sub: () => listMenu('FILTER', [{ l: '<ALL>', act: () => { presetTag = null; closeMenu(); closeMenu(); } }, ...TAGS.map(t => ({ l: t, v: () => presetTag === t ? '✓' : '', act: () => { presetTag = t; closeMenu(); closeMenu(); } }))]) },
    ]), true),
    keyx: k => { if (k === 't' + S.trk || (S.kb && /^t\d+$/.test(k))) { const x = presetList()[m.i]; if (x) { engineSend({ t: 'prev', d: soundJson(x.p) }); const n = S.kb ? kbNoteFor(+k.slice(1)) ?? 60 : trackNote(S.trk); liveOn(-1, n, 100); setTimeout(() => liveOff(-1, n), 400); } return true; } }
  });
  openMenu(m, !!S.menu);
}
function loadPresetToTrack(p) { const s = fixSound(p); kit().tr[S.trk] = s; sendSound(S.trk); pop('LOADED ' + s.name); }
function addToPool(p) { const i = J.pool.findIndex(x => !x); if (i < 0) return pop('POOL FULL'); J.pool[i] = deep(p); syncGlobals(); pop('ADDED TO POOL ' + (i + 1)); }
function openPresetSave(fromTrig) {
  const src = () => { const s = deep(curSound()); if (fromTrig && S.heldTrigs.length) { const st = curTrack().s[S.heldTrigs[0]]; if (st && st.l) for (const k in st.l) if (s.p[k] != null) s.p[k] = st.l[k]; } return s; };
  const snap = src();
  openMenu(listMenu('SAVE PRESET TO', () => LIB.presets.slice(0, 2048).map((p, i) => ({ l: String(i + 1).padStart(4, '0') + ' ' + (p ? p.name : '----'), dim: !p, act: () => {
    const go = () => nameInput('PRESET NAME', snap.name, nm => { snap.name = nm; openTags(snap, () => { LIB.presets[i] = snap; libSave('p'); curSound().name = nm; save(); closeAll(); pop('PRESET SAVED'); }); });
    if (p) confirmBox('OVERWRITE ' + p.name + '?', go); else go();
  } }))), !!S.menu);
}
function openTags(snd, done) {
  snd.tags = snd.tags || [];
  openMenu(listMenu('TAGS', () => [{ l: '<SAVE>', act: () => { closeMenu(); done(); } }, ...TAGS.map(t => ({ l: t, v: () => snd.tags.includes(t) ? '■' : '□', act: () => { const i = snd.tags.indexOf(t); if (i >= 0) snd.tags.splice(i, 1); else snd.tags.push(t); } }))]), true);
}
function openPresetManage() {
  const m = listMenu('PRESET MANAGER', () => presetList().map(x => ({ l: String(x.i + 1).padStart(4, '0') + ' ' + x.p.name, act: () => previewSound(x.p), sub: () => presetActions(x) })), { funcYes: () => { const x = presetList()[m.i]; if (x) previewSound(x.p); } });
  openMenu(m, !!S.menu);
}
function presetActions(x) {
  return listMenu(x.p.name, [
    { l: 'LOAD TO TRACK', act: () => { loadPresetToTrack(deep(x.p)); closeAll(); } },
    { l: 'ADD TO PRESET POOL', act: () => { addToPool(x.p); closeMenu(); } },
    { l: 'RENAME', act: () => nameInput('RENAME PRESET', x.p.name, nm => { x.p.name = nm; libSave('p'); closeMenu(); }) },
    { l: 'EDIT TAGS', act: () => openTags(x.p, () => libSave('p')) },
    { l: 'DELETE', act: () => confirmBox('DELETE ' + x.p.name + '?', () => { LIB.presets[x.i] = null; libSave('p'); closeMenu(); }) }
  ]);
}
function openPool() {
  openMenu(listMenu('PRESET POOL', () => J.pool.map((p, i) => ({ l: String(i + 1).padStart(3, '0') + ' ' + (p ? p.name : '----'), dim: !p,
    act: () => { if (p) { loadPresetToTrack(deep(p)); closeAll(); } },
    sub: p ? () => listMenu('POOL ' + (i + 1), [{ l: 'LOAD TO TRACK', act: () => { loadPresetToTrack(deep(p)); closeAll(); } }, { l: 'REPLACE WITH TRACK PRESET', act: () => { J.pool[i] = deep(curSound()); syncGlobals(); closeMenu(); } }, { l: 'CLEAR SLOT', act: () => { J.pool[i] = null; syncGlobals(); closeMenu(); } }]) : () => listMenu('POOL ' + (i + 1), [{ l: 'ADD TRACK PRESET', act: () => { J.pool[i] = deep(curSound()); syncGlobals(); closeMenu(); } }]) }))), !!S.menu);
}
function openKitLoad() {
  openMenu(listMenu('LOAD KIT', () => LIB.kits.map((k, i) => k ? ({ l: String(i + 1).padStart(3, '0') + ' ' + k.name, act: () => { const K = deep(k); K.tr.forEach(fixSound); if (S.perf) S.perfKit = K; else pat().kit = K; syncPattern(true); engineSend({ t: 'reloadKit' }); closeAll(); pop('KIT ' + k.name); } }) : null).filter(Boolean)), !!S.menu);
}
function openKitSave() {
  openMenu(listMenu('SAVE KIT TO', () => LIB.kits.map((k, i) => ({ l: String(i + 1).padStart(3, '0') + ' ' + (k ? k.name : '----'), dim: !k, act: () => {
    const go = () => nameInput('KIT NAME', kit().name || 'KIT', nm => { const K = deep(kit()); K.name = nm; kit().name = nm; LIB.kits[i] = K; libSave('k'); save(); closeAll(); pop('KIT SAVED'); });
    if (k) confirmBox('OVERWRITE ' + k.name + '?', go); else go();
  } }))), !!S.menu);
}
function openKitManage() {
  openMenu(listMenu('KIT MANAGER', () => LIB.kits.map((k, i) => k ? ({ l: String(i + 1).padStart(3, '0') + ' ' + k.name, sub: () => listMenu(k.name, [
    { l: 'RENAME', act: () => nameInput('RENAME KIT', k.name, nm => { k.name = nm; libSave('k'); closeMenu(); }) },
    { l: 'DELETE', act: () => confirmBox('DELETE ' + k.name + '?', () => { LIB.kits[i] = null; libSave('k'); closeMenu(); }) }]) }) : null).filter(Boolean)), !!S.menu);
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
      { l: 'LOAD PROJECT', sub: () => listMenu('LOAD PROJECT', () => Object.keys(LIB.projects).sort().map(n => ({ l: n, act: () => confirmBox('LOAD ' + n + '?', () => loadProject(LIB.projects[n])) }))) },
      { l: 'SAVE PROJECT AS', act: () => nameInput('PROJECT NAME', J.name, nm => { saveProjectAs(nm); closeMenu(); }) },
      { l: 'MANAGE PROJECTS', sub: () => listMenu('MANAGE PROJECTS', () => Object.keys(LIB.projects).sort().map(n => ({ l: n, sub: () => listMenu(n, [
        { l: 'LOAD', act: () => loadProject(LIB.projects[n]) },
        { l: 'RENAME', act: () => nameInput('RENAME PROJECT', n, nm => { LIB.projects[nm] = LIB.projects[n]; delete LIB.projects[n]; libSave('j'); closeMenu(); }) },
        { l: 'DELETE', act: () => confirmBox('DELETE ' + n + '?', () => { delete LIB.projects[n]; libSave('j'); closeMenu(); }) }]) }))) },
      { l: 'NEW PROJECT', act: () => confirmBox('START NEW PROJECT?', () => { loadProject(newProject()); }) },
      { l: 'EXPORT TO FILE', act: exportProject }, { l: 'IMPORT FROM FILE', act: importProject },
      { l: 'LOAD DEMO PROJECT', act: () => confirmBox('LOAD DEMO?', () => loadProject(demoProject())) }]) },
    { l: 'SONG', sub: () => listMenu('SONG', [
      { l: 'RENAME', act: () => { const s = ensureSong(J.song); nameInput('SONG NAME', s.name, nm => { s.name = nm; save(); }); } },
      { l: 'CLEAR', act: () => confirmBox('CLEAR SONG ' + (J.song + 1) + '?', () => { J.songs[J.song] = null; syncGlobals(); }) }]) },
    { l: 'PATTERN', sub: () => listMenu('PATTERN', [
      { l: 'RENAME', act: () => nameInput('PATTERN NAME', pat().name, nm => { pat().name = nm; save(); }) },
      { l: 'CLEAR', sub: () => listMenu('CLEAR', [
        { l: 'WHOLE PATTERN', act: () => confirmBox('CLEAR PATTERN?', () => { J.pats[J.cur] = newPattern(); syncPattern(true); }) },
        { l: 'KIT DATA', act: () => confirmBox('CLEAR KIT?', () => { pat().kit = newKit(); syncPattern(true); }) },
        { l: 'SEQUENCE DATA', act: () => confirmBox('CLEAR SEQUENCE?', () => { pat().tr.forEach(t => { t.s = {}; t.euc[0] = 0; }); syncPattern(true); }) }]) },
      { l: 'SAVE TO PROJ', act: () => { tempSave(); closeMenu(); } }, { l: 'RELOAD FROM PROJ', act: () => { tempReload(); closeMenu(); } }]) },
    { l: 'MIDI CONFIG', sub: () => listMenu('MIDI CONFIG', [
      { l: 'SYNC', sub: () => listMenu('SYNC', [boolItem('CLOCK RECEIVE', () => M.crx, v => { M.crx = v; syncGlobals(); }), boolItem('CLOCK SEND', () => M.ctx, v => { M.ctx = v; syncGlobals(); }),
        boolItem('TRANSPORT RECEIVE', () => M.trx, v => { M.trx = v; syncGlobals(); }), boolItem('TRANSPORT SEND', () => M.ttx, v => { M.ttx = v; syncGlobals(); }),
        boolItem('PRG CH RECEIVE', () => M.pcrx, v => { M.pcrx = v; syncGlobals(); }), boolItem('PRG CH SEND', () => M.pctx, v => { M.pctx = v; syncGlobals(); })]) },
      { l: 'PORT CONFIG', sub: () => listMenu('PORT CONFIG', [
        { l: 'TURBO SPEED', v: () => 'N/A', act: () => pop('NOT NEEDED IN SOFTWARE') },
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
      { l: 'STARTUP MENU', sub: () => listMenu('STARTUP MENU', [
        { l: 'TEST MODE', act: () => runTestMode() },
        { l: 'EMPTY RESET', act: () => confirmBox('EMPTY RESET?', () => { LIB.presets = Array(2048).fill(null); LIB.kits = Array(128).fill(null); LIB.projects = {}; libSave('p'); libSave('k'); libSave('j'); loadProject(newProject()); pop('EMPTY RESET DONE'); }) },
        { l: 'FACTORY RESET', act: () => confirmBox('FACTORY RESET?', () => { factoryLibrary(); loadProject(demoProject()); pop('FACTORY RESET DONE'); }) }]) },
      { l: 'ABOUT', act: () => pop('TETRAPHON 0.1 · ' + (HOST ? 'NATIVE' : 'WEB/WASM'), 2500) }]) }
  ]));
}
function openMask(title, get, set, bits, extra) {
  const m = listMenu(title, () => [{ l: 'TRIG KEYS 1-16 TOGGLE TRACKS', v: () => '' }, ...Array.from({ length: 16 }, (_, i) => boolItem('TRACK ' + (i + 1), () => get() >> i & 1, () => set(get() ^ (1 << i)))), ...extra.map((x, j) => boolItem(x, () => get() >> (16 + j) & 1, () => set(get() ^ (1 << (16 + j)))))], {
    keyx: k => { if (/^t\d+$/.test(k)) { set(get() ^ (1 << +k.slice(1))); return true; } }
  });
  m.trigLights = i => (get() >> i & 1) ? 't-key' : 't-dark';
  openMenu(m, true);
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
function factoryLibrary() { LIB.presets = factoryPresets(); while (LIB.presets.length < 2048) LIB.presets.push(null); LIB.kits = Array(128).fill(null); LIB.projects = {}; libSave(); }
// STARTUP MENU TEST MODE (14.1): walks the keys / LEDs and plays every track once
function runTestMode() {
  closeAll(); let i = 0; pop('TEST MODE', 900);
  const step = () => {
    if (i >= 16) { S.testLed = -1; dirty = true; return pop('TEST MODE OK · ' + (window.TP_VOICES != null ? 'ENGINE RUNNING' : 'NO AUDIO'), 2500); }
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
  ], { sub: 'T' + (S.trk + 1), extra: drawVoices }));
}
function drawVoices() {
  const m = S.voiceMask || [0, 0, 0];
  for (let v = 0; v < 16; v++) { const word = v < 6 ? m[0] : v < 12 ? m[1] : m[2], sh = (v < 6 ? v : v < 12 ? v - 6 : v - 12) * 5, t = (word >> sh) & 31, x = 200 + (v % 8) * 7, y = 122 - (v < 8 ? 7 : 0); if (t) { inv(x, y - 5, 5, 5); } else frame(x, y - 5, 5, 5); }
  txt('VOICES', 192, 141, 7, 'right', '#9fe');
}

// ---------------------------------------------------------------- TEMPO (7.5)
function openTempo() {
  openMenu(knobScreen('TEMPO', () => [
    kv('BPM', 30, 300, () => Math.floor(curBpm()), v => setBpm(v + (curBpm() % 1)), v => v),
    kv('FINE', 0, 9, () => Math.round((curBpm() % 1) * 10), v => setBpm(Math.floor(curBpm()) + v / 10), v => '.' + v),
    kv('MODE', 0, 1, () => J.tmode, v => { J.tmode = v; engineSend({ t: 'glob', d: globalsJson(J) }); engineSend({ t: 'bpm', v: curBpm() }); save(); }, v => v ? 'PATTERN' : 'PROJECT'),
    kv('SWING', 50, 80, () => pat().sw, v => { pat().sw = v; syncPattern(); }, v => v + '%'),
    kv('METRO', 0, 1, () => J.metro.on, v => { J.metro.on = v; syncGlobals(); }, yn),
    kv('SIG', 1, 16, () => J.metro.n, v => { J.metro.n = v; syncGlobals(); }, v => v + '/' + J.metro.d),
    kv('PRE', 0, 16, () => J.metro.pre, v => { J.metro.pre = v; syncGlobals(); }, v => v ? v + ' BAR' : 'OFF'),
    kv('VOL', 0, 127, () => J.metro.vol, v => { J.metro.vol = v; syncGlobals(); })
  ], { keyx: k => { if (k === 'up' || k === 'down') { setBpm(curBpm() + (k === 'up' ? .1 : -.1)); return true; } if (k === 'tempo' && S.func) { tapTempo(); return true; } } }));
}

// ---------------------------------------------------------------- NOTE EDIT (10.12 / NOTE EDIT menu)
// NOTE PREVIEW (13.7.10): ALWAYS, PAUSED (only while the sequencer is stopped / paused), NEVER
function notePreview(n, v) {
  const m = J.pers.nprev || 0; if (m === 2 || (m === 1 && S.playing && !S.paused)) return;
  liveOn(S.trk, n, v); setTimeout(() => liveOff(S.trk, n), 250);
}
function openNoteEdit() {
  const st = { step: Math.max(0, S.heldTrigs.length ? S.heldTrigs[0] : S.tpos[S.trk] >= 0 && !S.playing ? S.tpos[S.trk] : S.stepPage * 16), row: 0 };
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
  const m = {
    title: 'NOTE EDIT',
    knobs: () => [
      kv('NOTE', 0, 127, () => cur() ? cur()[0] : 0, v => { row()[0] = v; syncPattern(); notePreview(v, 90); }, noteName),
      kv('VEL', 1, 127, () => cur() ? cur()[1] : 100, v => { row()[1] = v; syncPattern(); }),
      Object.assign(kv('LEN', 0, 127, () => cur() ? cur()[2] : 14, v => { row()[2] = v; syncPattern(); }), { fmt: v => fmt(PD.len, v) }),
      kv('µTIME', -23, 23, () => cur() ? cur()[3] : 0, v => { row()[3] = v; syncPattern(); }, v => (v > 0 ? '+' : '') + v), null, null, null, null],
    draw: () => {
      drawTop(); inv(0, 15, W, 12); txt('NOTE EDIT · STEP ' + (st.step + 1) + ' · T' + (S.trk + 1), 4, 24, 8, 'left', '#000', 700);
      const L = notesOf(st.step, false);
      if (!L.length) txt('NO NOTE TRIG  ·  FUNC+DOWN ADDS A NOTE', 128, 70, 7.5, 'center', '#999');
      L.slice(0, 8).forEach((n, r) => { const y = 31 + r * 13; if (r === st.row) inv(0, y, W, 12); const c = r === st.row ? '#000' : '#fff'; txt(noteName(n[0]), 8, y + 9, 8, 'left', c, 700); txt('VEL ' + n[1], 70, y + 9, 7.5, 'left', c); txt('LEN ' + fmt(PD.len, n[2]), 130, y + 9, 7.5, 'left', c); txt('µ ' + (n[3] > 0 ? '+' : '') + n[3], 250, y + 9, 7.5, 'right', c); });
    },
    key: (k, down) => {
      if (!down) return k === 'func' ? false : true;
      const L = notesOf(st.step, false), n = trackLen();
      if (k === 'left' || k === 'right') {
        const d = k === 'left' ? -1 : 1;
        if (S.func) { for (let j = 1; j <= n; j++) { const i = ((st.step + d * j) % n + n) % n; if (tr().s[i] && tr().s[i].y === 1) { st.step = i; break; } } } else st.step = ((st.step + d) % n + n) % n;
        st.row = 0; return true;
      }
      if (k === 'up') { if (S.func) { if (L.length) { const a = notesOf(st.step, true); a.splice(st.row, 1); if (!a.length) delete tr().s[st.step]; st.row = Math.max(0, st.row - 1); syncPattern(); } } else st.row = Math.max(0, st.row - 1); return true; }
      if (k === 'down') { if (S.func) { const a = notesOf(st.step, true); if (a.length && a.length < 8 && L.length) { const b = a[st.row]; a.splice(st.row + 1, 0, [clamp(b[0] - 3, 0, 127), b[1], b[2], b[3]]); st.row++; } syncPattern(); } else st.row = Math.min(L.length - 1, st.row + 1); return true; }
      if (k === 'no') { closeMenu(); return true; }
      if (k === 'yes') { L.forEach(x => { liveOn(S.trk, x[0], x[1]); setTimeout(() => liveOff(S.trk, x[0]), 300); }); return true; }
      if (/^t\d+$/.test(k) && S.kb) { const nn = kbNoteFor(+k.slice(1)); if (nn != null) { const a = notesOf(st.step, true); if (!a.find(x => x[0] === nn) && a.length < 8) a.push([nn, 100, tr().tp.len, 0]); syncPattern(); notePreview(nn, 100); } return true; }
      if (/^pg_/.test(k)) { closeAll(); return false; }
      return false;
    }
  };
  openMenu(m);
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
      if (S.held.has('trk') && /^t\d+$/.test(k)) return false;
      if (/^t\d+$/.test(k)) { const i = +k.slice(1); if (i < A().len) st.step = i; return true; }
    },
    cpc: op => { const a = A(); if (op === 'copy') S.clip.arp = deep(a); else if (op === 'paste' && S.clip.arp) { curSound().arp = deep(S.clip.arp); sendSound(S.trk); } else if (op === 'clear') { curSound().arp = Object.assign(newArp(), { m: a.m }); sendSound(S.trk); } pop('ARP ' + op.toUpperCase()); }
  });
  Object.defineProperty(m, 'sub', { get: () => 'T' + (S.trk + 1) + ' · STEP ' + (st.step + 1) });
  m.trigLights = (i, bl) => i >= A().len ? 't-dark' : (i === st.step ? 't-sel' : A().mu[i] ? 't-faint' : 't-key');
  openMenu(m);
}

// ---------------------------------------------------------------- QUANTIZE (10.10)
function openQuantize() {
  const orig = deep(pat().tr.map(t => t.s)); let qt = 0, qp = 0;
  const apply = () => pat().tr.forEach((t, ti) => { const q = ti === S.trk ? Math.max(qt, qp) : qp; for (const i in t.s) if (orig[ti][i]) t.s[i].m = Math.round((orig[ti][i].m || 0) * (1 - q / 127)); });
  openMenu(knobScreen('QUANTIZE', () => [null, null, null, null,
    kv('TRACK', 0, 127, () => qt, v => { qt = v; apply(); syncPattern(); }), null, null,
    kv('PATTERN', 0, 127, () => qp, v => { qp = v; apply(); syncPattern(); })], { sub: 'T' + (S.trk + 1) }));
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
  const su = () => curSound().su, arr = () => { const a = su()[key]; while (a.length < 4) a.push(['', 0]); return a; };
  const dests = () => ['', ...Object.keys(curSound().p).filter(k => !(k in PD && PD[k] && PJ.trig.flat().some(p => p && p.k === k)) && defOf(curSound(), k))];
  const lab = k => { if (!k) return '---'; const d = defOf(curSound(), k); return d ? d.l : k; };
  openMenu(knobScreen(title, () => [0, 1, 2, 3].map(i => kv('DST' + (i + 1), 0, dests().length - 1, () => Math.max(0, dests().indexOf(arr()[i][0])), v => { arr()[i][0] = dests()[v]; sendSound(S.trk); }, v => lab(dests()[v]))).concat(
    [0, 1, 2, 3].map(i => kv('DEP' + (i + 1), -128, 127, () => arr()[i][1], v => { arr()[i][1] = v; sendSound(S.trk); }, v => (v > 0 ? '+' : '') + v)))), true);
}
function openSetup() {
  const su = () => curSound().su, K = () => kit();
  openMenu(listMenu('SETUP', [
    { l: 'KIT', sub: () => listMenu('KIT', [
      { l: 'CONTROL ALL CONFIG', act: () => openMask('CONTROL ALL CONFIG', () => K().ctl ?? 0xffff, v => { K().ctl = v; save(); }, 16, []) },
      { l: 'COMPRESSOR ROUTING', act: () => openMask('COMPRESSOR ROUTING', () => K().comp, v => { K().comp = v; syncPattern(); }, 21, ['IN L', 'IN R', 'DEL', 'REV', 'CHO']) },
      { l: 'TRACK LAYERING', act: () => openMask('LAYER T' + (S.trk + 1) + ' → TRACKS', () => K().layer[S.trk], v => { K().layer[S.trk] = v & ~(1 << S.trk); syncPattern(); }, 16, []) },
      { l: 'TRACK CHOKE', act: () => openMask('T' + (S.trk + 1) + ' CHOKES TRACKS', () => K().choke[S.trk], v => { K().choke[S.trk] = v & ~(1 << S.trk); syncPattern(); }, 16, []) },
      { l: 'PATTERN TRANSPOSE CONF', act: () => openMask('PATTERN TRANSPOSE CONF', () => K().ptc, v => { K().ptc = v; syncPattern(); }, 16, []) },
      { l: 'TRACK SWAP', act: openTrackSwap }]) },
    { l: 'TRACK', sub: () => listMenu('TRACK T' + (S.trk + 1), () => [
      optItem('PLAY MODE', ['POLY', 'POLY M.LFO', 'MONO', 'MONO LEG.'], () => su().play, v => { su().play = v; sendSound(S.trk); }),
      optItem('MONO NOTE PRIO', ['LAST', 'LOW', 'HIGH'], () => su().prio, v => { su().prio = v; sendSound(S.trk); }),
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
function openTrackSwap() {
  let first = -1;
  const m = listMenu('TRACK SWAP', [{ l: 'PRESS TWO TRIG KEYS', v: () => first >= 0 ? 'T' + (first + 1) + ' + ?' : '' }], {
    keyx: k => { if (!/^t\d+$/.test(k)) return; const i = +k.slice(1); if (first < 0) first = i; else if (i !== first) { const P = pat(), a = first; [P.tr[a], P.tr[i]] = [P.tr[i], P.tr[a]]; [P.kit.tr[a], P.kit.tr[i]] = [P.kit.tr[i], P.kit.tr[a]]; [P.kit.lvl[a], P.kit.lvl[i]] = [P.kit.lvl[i], P.kit.lvl[a]]; syncPattern(true); pop('TRACKS ' + (a + 1) + ' AND ' + (i + 1) + ' SWAPPED'); first = -1; } return true; }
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
  const p = J.pers;
  openMenu(knobScreen('KEYBOARD SETUP', () => [
    kv('MODE', 0, 5, () => p.kbFold || 0, v => { p.kbFold = v; save(); }, v => ['NORMAL', 'FOLDED', 'CH.ROOT', 'CH.CENT', 'CH.SPRD', 'CH.MEM'][v]),
    kv('ROOT', 0, 11, () => p.kbRoot || 0, v => { p.kbRoot = v; save(); }, v => NOTE_N[v]),
    kv('SCALE', 0, PJ.scales.length - 1, () => p.kbScale || 0, v => { p.kbScale = v; save(); }, v => PJ.scales[v][0].slice(0, 9)),
    kv('SHAPE', 0, 7, () => p.chordShape || 0, v => { p.chordShape = v; save(); }, v => (scaleNotes().length === 12 ? PJ.chords[v % PJ.chords.length][0] : PJ.shapes[v % PJ.shapes.length][0])),
    kv('BASS', 0, 3, () => p.bassOct || 0, v => { p.bassOct = v; save(); }, v => v ? '-' + v : 'OFF'),
    (p.kbFold === 3 || p.kbFold === 4) ? kv('CENTER', 24, 108, () => kbCenter(), v => { p.kbCenter = v; save(); }, noteName) : null, null, null
  ], {
    extra: () => { for (let i = 0; i < 16; i++) { const n = kbNoteFor(i), x = 8 + i * 15, y = 130; if (n == null) { sc.fillStyle = '#333'; sc.fillRect(x, y, 12, 10); } else { inv(x, y, 12, 10); txt(NOTE_N[n % 12], x + 6, y + 8, 6, 'center', '#000', 700); } } },
    keyx: k => {
      if (k === 'up' || k === 'plus' || k === 'down' || k === 'minus') { S.kbOct = clamp(S.kbOct + (k === 'up' || k === 'plus' ? 1 : -1), -5, 4); pop('OCTAVE ' + S.kbOct); return true; }
      if (k === 'yes' && S.func) { openChordLearn(); return true; }                     // CHORD MEMORY LEARN
      if (/^t\d+$/.test(k) && +k.slice(1) < 8) { p.chordShape = +k.slice(1); save(); pop('SHAPE ' + (scaleNotes().length === 12 ? PJ.chords[p.chordShape][0] : PJ.shapes[p.chordShape][0])); return true; }
    }
  }));
}
// CHORD MEMORY LEARN (8.5.2): play a chord on the TRIG keys (or MIDI), YES, pick a slot with a TRIG key, YES
function openChordLearn() {
  const st = { notes: [], stage: 0, slot: 0 };
  const P = () => { const x = pat(); if (!x.chords) x.chords = Array(16).fill(null); return x.chords; };
  const play = ns => ns.forEach(n => { liveOn(S.trk, n, 100); setTimeout(() => liveOff(S.trk, n), 400); });
  openMenu({
    title: 'CHORD MEMORY LEARN',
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
  const m = listMenu('BANK SELECT', () => BANKS.split('').map((b, i) => ({ l: 'BANK ' + b, v: () => i === S.bank ? '◀' : '', act: () => { S.bank = i; closeMenu(); } })), {
    keyx: k => { if (/^t\d+$/.test(k)) { const i = +k.slice(1); if (i < 8) { S.bank = i; closeMenu(); pop('BANK ' + BANKS[i]); } return true; } }
  });
  m.i = S.bank; m.trigLights = i => i < 8 ? (i === S.bank ? 't-sel' : 't-key') : 't-dark';
  openMenu(m);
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
function ensureSong(i) { if (!J.songs[i]) J.songs[i] = { name: 'SONG ' + (i + 1), loop: 1, rows: [{ p: J.cur, n: 1, len: 0, bpm: 0, lab: 0, mute: null }] }; return J.songs[i]; }
function selectSong(i) { J.song = i; ensureSong(i); S.songMode = true; S.songRow = 0; syncGlobals(); setTimeout(() => engineSend({ t: 'song', i, on: 1 }), 40); pop('SONG ' + (i + 1)); }
function openSongEdit() {
  const s = ensureSong(J.song); const st = { col: 1 };
  const rows = () => s.rows;
  const cur = () => rows()[clamp(m.i, 0, rows().length - 1)];
  const m = {
    title: 'SONG EDIT', i: clamp(S.songRow, 0, s.rows.length),
    knob: (k, d, fast) => { if (m.i >= rows().length) { if (k === 0) { s.loop = s.loop ? 0 : 1; syncGlobals(); } return; } const r = cur(); const f = fast ? 10 : 1;
      if (k === 0) r.lab = clamp((r.lab || 0) + d, 0, LABELS.length - 1); if (k === 1) r.p = clamp(r.p + d * (fast ? 16 : 1), 0, 127); if (k === 2) r.n = clamp(r.n + d, 1, 99);
      if (k === 3) r.len = clamp((r.len || 0) + d * (fast ? 16 : 1), 0, 1024); if (k === 4) r.bpm = clamp((r.bpm || 0) + d * f, 0, 300); syncGlobals(); },
    draw: () => {
      inv(0, 0, W, 12); txt('SONG ' + (J.song + 1) + ' · ' + s.name, 4, 9, 8, 'left', '#000', 700); txt(S.playing && S.songMode ? '▶ ' + (S.songRow + 1) : '', 252, 9, 7.5, 'right', '#000', 700);
      const hdr = ['#', 'LABEL', 'PTN', 'CNT', 'LEN', 'BPM', 'MUTE'], xs = [4, 22, 76, 108, 136, 170, 206];
      hdr.forEach((h, i) => txt(h, xs[i], 22, 6.5, 'left', '#9fe', 600));
      const all = [...rows(), null], top = clamp(m.i - 4, 0, Math.max(0, all.length - 8));
      for (let j = 0; j < 9 && top + j < all.length; j++) {
        const r = all[top + j], y = 26 + j * 12.5, sel = top + j === m.i, c = sel ? '#000' : '#fff'; if (sel) inv(0, y, W, 12);
        if (!r) { txt('END: ' + (s.loop ? 'LOOP' : 'STOP'), 22, y + 9, 7.5, 'left', c, 700); continue; }
        const play = S.songMode && S.songRow === top + j;
        txt((play ? '▸' : '') + String(top + j + 1).padStart(2, '0'), 2, y + 9, 7, 'left', c);
        txt(LABELS[r.lab || 0], xs[1], y + 9, 7, 'left', c); txt(patName(r.p), xs[2], y + 9, 7, 'left', c, 700); txt(String(r.n), xs[3], y + 9, 7, 'left', c);
        txt(r.len ? String(r.len) : '---', xs[4], y + 9, 7, 'left', c); txt(r.bpm ? String(r.bpm) : '---', xs[5], y + 9, 7, 'left', c);
        txt(r.mute == null ? '---' : Array.from({ length: 16 }, (_, t) => r.mute >> t & 1 ? '-' : '·').join(''), xs[6], y + 9, 6, 'left', c);
      }
    },
    key: (k, down) => {
      if (!down) return k === 'func' ? false : true;
      const n = rows().length;
      if (k === 'up' && S.func) { if (n > 1 && m.i < n) { rows().splice(m.i, 1); m.i = clamp(m.i, 0, rows().length - 1); syncGlobals(); } return true; }
      if (k === 'down' && S.func) { if (n < 99) { const r = cur() || rows()[n - 1]; rows().splice(Math.min(m.i + 1, n), 0, deep(r)); m.i = Math.min(m.i + 1, rows().length - 1); syncGlobals(); } return true; }
      if (k === 'up' || k === 'down') { m.i = clamp(m.i + (k === 'up' ? -1 : 1), 0, n); return true; }
      if (k === 'left' || k === 'right') { m.knob(1, k === 'left' ? -1 : 1, false); return true; }
      if (k === 'yes') { if (m.i >= n) { s.loop = s.loop ? 0 : 1; } else { const r = cur(); r.mute = r.mute == null ? pat().pm | J.gm : null; } syncGlobals(); return true; }
      if (k === 'no' || (k === 'song' && S.func)) { closeMenu(); return true; }
      if (/^t\d+$/.test(k) && m.i < n) { cur().p = cur().p & ~15 | +k.slice(1); syncGlobals(); return true; }
      return false;
    },
    data: d => { m.i = clamp(m.i - d, 0, rows().length); },
    cpc: op => { if (m.i >= rows().length) return; if (op === 'copy') { S.clip.row = deep(cur()); pop('ROW COPIED'); } else if (op === 'paste' && S.clip.row) { rows()[m.i] = deep(S.clip.row); syncGlobals(); pop('ROW PASTED'); } else if (op === 'clear') { const r = cur(); r.len = 0; r.bpm = 0; r.mute = null; syncGlobals(); pop('ROW RESET'); } }
  };
  m.knobs = () => [kv('LABEL', 0, LABELS.length - 1, () => cur() ? cur().lab || 0 : 0, () => { }), kv('PTN', 0, 127, () => cur() ? cur().p : 0, () => { }), kv('CNT', 1, 99, () => cur() ? cur().n : 1, () => { }), kv('LEN', 0, 1024, () => cur() ? cur().len : 0, () => { }), kv('BPM', 0, 300, () => cur() ? cur().bpm : 0, () => { }), null, null, null];
  openMenu(m);
}
