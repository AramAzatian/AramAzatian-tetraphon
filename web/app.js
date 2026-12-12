// Tetraphon — start-up, render loop, overview grid and manual.
'use strict';
function bindPanel() {
  document.querySelectorAll('.k').forEach(el => {
    const k = el.dataset.k;
    el.addEventListener('pointerdown', e => { e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add('dn'); if (!audioOn && !HOST) startAudio().then(ok => { if (ok) { syncAll(); $('#audioHint').classList.remove('on'); } }); keyDown(k); });
    const up = e => { if (!el.classList.contains('dn')) return; el.classList.remove('dn'); keyUp(k); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('contextmenu', e => e.preventDefault());
  });
  bindKnobs();
  window.addEventListener('keydown', e => onKey(e, true)); window.addEventListener('keyup', e => onKey(e, false));
  window.addEventListener('blur', () => { [...S.held].forEach(k => keyUp(k)); document.querySelectorAll('.k.dn').forEach(e => e.classList.remove('dn')); });
  $('#manBtn').addEventListener('click', () => $('#mpop').classList.add('on'));
  $('#gridBtn').addEventListener('click', openGrid);
  bindLogo();
  document.querySelectorAll('.gpop').forEach(p => p.addEventListener('click', e => { if (e.target === p) p.classList.remove('on'); }));
  $('#skClose').onclick = () => $('#skinPop').classList.remove('on');
  $('#splash').addEventListener('pointerdown', hideSplash);
  $('#mClose').onclick = () => $('#mpop').classList.remove('on'); $('#gClose').onclick = () => $('#gpop').classList.remove('on');
  $('#audioHint').addEventListener('click', () => startAudio().then(ok => { if (ok) { syncAll(); $('#audioHint').classList.remove('on'); } }));
}
function applySkin() {
  const d = $('#dev'); d.classList.remove('sk-dgrey', 'sk-grey', 'sk-white', 'led1', 'led2', 'nobl');
  const s = ['', 'sk-dgrey', 'sk-grey', 'sk-white'][J.pers.skin || 0]; if (s) d.classList.add(s);
  const li = J.pers.led ?? 2; if (li < 2) d.classList.add('led' + (li + 1));
  if (!(J.pers.backlight ?? 1)) d.classList.add('nobl');
}

// ---------------------------------------------------------------- logo: double tap = manual, long press = skin chooser
const SKINS = [['BLACK', '#141416'], ['DARK GREY', '#2e3034'], ['GREY', '#a3a5a8'], ['WHITE', '#ebebe7']];
function openSkins() {
  $('#skins').innerHTML = SKINS.map((s, i) => `<button data-i="${i}" class="${(J.pers.skin || 0) === i ? 'sel' : ''}"><i style="background:${s[1]}"></i>${s[0]}</button>`).join('');
  $('#skins').querySelectorAll('button').forEach(b => b.onclick = () => { J.pers.skin = +b.dataset.i; applySkin(); save(); openSkins(); pop('SKIN ' + SKINS[J.pers.skin][0]); });
  $('#skinPop').classList.add('on');
}
function openManual() { $('#mpop').classList.add('on'); $('#mpop .mtext').scrollTop = 0; }
function bindLogo() {
  const el = document.querySelector('.logo'); if (!el) return;
  let timer = 0, long = false, lastTap = 0, x0 = 0, y0 = 0;
  el.addEventListener('pointerdown', e => {
    e.preventDefault(); long = false; x0 = e.clientX; y0 = e.clientY; el.classList.add('press');
    timer = setTimeout(() => { long = true; el.classList.remove('press'); openSkins(); }, 600);
  });
  el.addEventListener('pointermove', e => { if (Math.hypot(e.clientX - x0, e.clientY - y0) > 12) { clearTimeout(timer); el.classList.remove('press'); } });
  const end = () => { clearTimeout(timer); el.classList.remove('press'); };
  el.addEventListener('pointerup', () => {
    end(); if (long) return;
    const t = performance.now();
    if (t - lastTap < 380) { lastTap = 0; openManual(); } else lastTap = t;
  });
  el.addEventListener('pointercancel', end); el.addEventListener('pointerleave', end);
  el.addEventListener('contextmenu', e => e.preventDefault());
  el.addEventListener('dblclick', e => e.preventDefault());
}
function hideSplash() { const s = $('#splash'); if (s && !s.classList.contains('off')) { s.classList.add('off'); setTimeout(() => s.remove(), 700); } }

// ---------------------------------------------------------------- overview grid (mouse editing aid)
function openGrid() { renderGrid(); $('#gpop').classList.add('on'); }
function renderGrid() {
  const P = pat(), g = $('#grid'); let h = '';
  const maxLen = Math.max(...P.tr.map((t, i) => trackLen(i)));
  h += `<div class="grow hdr"><span class="gname">${patName(J.cur)} ${P.name || ''}</span>`;
  for (let s = 0; s < maxLen; s++) h += `<i class="gh${s % 16 === 0 ? ' bar' : s % 4 === 0 ? ' beat' : ''}">${s % 4 === 0 ? s + 1 : ''}</i>`;
  h += '</div>';
  for (let t = 0; t < 16; t++) {
    const tr = P.tr[t], L = trackLen(t), mk = tr.euc[0] ? euclidMask(tr) : null, muted = ((J.gm | P.pm) >> t) & 1;
    h += `<div class="grow${t === S.trk ? ' sel' : ''}${muted ? ' mut' : ''}"><span class="gname" data-t="${t}">${t + 1} ${(kit().tr[t].name || '').slice(0, 12)}</span>`;
    for (let s = 0; s < maxLen; s++) {
      const st = tr.s[s], on = mk ? mk[s] : st && st.y === 1, lk = st && st.y === 2, pl = st && st.l && Object.keys(st.l).length;
      h += `<i class="gc${s >= L ? ' off' : ''}${on ? ' on' : ''}${lk ? ' lk' : ''}${pl ? ' pl' : ''}${S.playing && S.tpos[t] === s ? ' ph' : ''}${s % 16 === 0 ? ' bar' : s % 4 === 0 ? ' beat' : ''}" data-t="${t}" data-s="${s}"></i>`;
    }
    h += '</div>';
  }
  g.innerHTML = h;
  g.querySelectorAll('.gc').forEach(c => c.onclick = e => { const t = +c.dataset.t, s = +c.dataset.s; if (s >= trackLen(t)) return; const tr = P.tr[t]; if (tr.s[s]) delete tr.s[s]; else tr.s[s] = { y: e.shiftKey ? 2 : 1, l: {} }; P.empty = false; syncPattern(); renderGrid(); });
  g.querySelectorAll('.gname[data-t]').forEach(c => c.onclick = () => { selectTrack(+c.dataset.t); renderGrid(); });
}

// ---------------------------------------------------------------- loop
let lastDraw = 0, lastGrid = 0;
function loop(t) {
  requestAnimationFrame(loop);
  if (t - lastDraw < 30) return; lastDraw = t;
  { const idle = performance.now() - S.lastInput; if (S.saver !== 'off' && idle > 60 * 60000) { S.saver = 'off'; dirty = true; } else if (!S.saver && idle > 5 * 60000) { S.saver = 'dim'; dirty = true; } }   // screen saver: dim 5 min, off 60 min
  drawScreen(); updateLights(); updateKnobs();
  if ($('#gpop').classList.contains('on') && S.playing && t - lastGrid > 120) { lastGrid = t; renderGrid(); }
}

async function boot() {
  setTimeout(hideSplash, 1700);   // boot screen
  buildPanel(); fit(); new ResizeObserver(fit).observe($('#stage')); window.addEventListener('resize', fit);
  try { paramsText = await (await fetch('params.json')).text(); initParams(JSON.parse(paramsText)); }
  catch (e) { document.body.insertAdjacentHTML('beforeend', '<p style="color:#f66;padding:20px">params.json could not be loaded. Serve this folder over HTTP.</p>'); return; }
  libLoad();
  let saved = null; try { saved = localStorage.getItem('tp.project'); } catch (e) { }
  J = saved ? fixProject(JSON.parse(saved)) : demoProject();
  fixProject(J);
  applySkin(); bindPanel();
  onEngineEvents = onEvents;
  onHostMsg = h => {
    if (h.state && !h.applied) { try { J = fixProject(JSON.parse(h.state)); applySkin(); syncAll(); } catch (e) { } }
    if (h.lib) { try { const o = JSON.parse(h.lib); if (o.presets) { LIB.presets = o.presets; while (LIB.presets.length < 2048) LIB.presets.push(null); } if (o.kits) { LIB.kits = o.kits; while (LIB.kits.length < 128) LIB.kits.push(null); } if (o.projects) LIB.projects = o.projects; if (o.pprot) LIB.pprot = o.pprot; } catch (e) { } }
    if (h.transport != null) { S.playing = !!h.transport; }
    if (h.midi && window.onMidiIn) h.midi.forEach(b => window.onMidiIn(b));
    if (h.file != null && window.__hostFileCb) { const cb = window.__hostFileCb; window.__hostFileCb = null; cb(h.file); }
  };
  if (HOST) { engineSend({ t: 'hello' }); syncAll(); } else setTimeout(() => $('#audioHint').classList.add('on'), 1800);
  requestAnimationFrame(loop);
  window.TP = { S, get J() { return J; }, keyDown, keyUp, encoderTurn, dataTurn, engineSend, pat, kit, curSound, openGrid };
}
boot();
