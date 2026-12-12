// Tetraphon — transport to the engine: JUCE host (plugin / app) or AudioWorklet + WebAssembly (browser).
'use strict';
const HOST = !!(window.__JUCE__ && window.__JUCE__.backend);
let ctx = null, node = null, audioOn = false, onEngineEvents = null, onHostMsg = null, pendingMsgs = [], paramsText = '';
let midiAccess = null, midiOuts = [];

function engineSend(o) {
  if (typeof o === 'object' && typeof midiHook === 'function' && !midiHook(o)) return;   // MIDI destinations (midi.js)
  const s = typeof o === 'string' ? o : JSON.stringify(o);
  if (HOST) { window.__JUCE__.backend.emitEvent('tp', s); return; }
  if (node) node.port.postMessage(s); else pendingMsgs.push(s);
}
if (HOST) {
  window.__JUCE__.backend.addEventListener('tphost', d => {
    let o = d; if (typeof d === 'string') { try { o = JSON.parse(d); } catch (e) { return; } }
    if (o.ev && onEngineEvents) onEngineEvents(typeof o.ev === 'string' ? JSON.parse(o.ev) : o.ev);
    if (o.host && onHostMsg) onHostMsg(o.host);
  });
}

const WORKLET = `
// AudioWorkletGlobalScope has no TextEncoder/TextDecoder: minimal UTF-8 helpers
function utf8enc(s) { const o = []; for (let i = 0; i < s.length; i++) { let c = s.charCodeAt(i); if (c >= 0xd800 && c < 0xdc00 && i + 1 < s.length) { c = 0x10000 + ((c - 0xd800) << 10) + (s.charCodeAt(++i) - 0xdc00); } if (c < 128) o.push(c); else if (c < 2048) o.push(192 | c >> 6, 128 | c & 63); else if (c < 65536) o.push(224 | c >> 12, 128 | c >> 6 & 63, 128 | c & 63); else o.push(240 | c >> 18, 128 | c >> 12 & 63, 128 | c >> 6 & 63, 128 | c & 63); } return new Uint8Array(o); }
function utf8dec(b) { let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return s; }
class TPProc extends AudioWorkletProcessor {
  constructor(o) {
    super();
    const X = this.X = new WebAssembly.Instance(o.processorOptions.mod, { env: { emscripten_notify_memory_growth: () => {} } }).exports;
    if (X._initialize) X._initialize();
    
    const ok = this.call('tp_init', o.processorOptions.params, sampleRate);
    this.n = 0; this.useIn = 0;
    this.port.onmessage = e => { const d = e.data; if (d && d.useIn != null) { this.useIn = d.useIn; return; } this.call('tp_msg', d); };
    this.port.postMessage({ ready: ok });
  }
  call(fn, s, a) {
    const X = this.X, b = utf8enc(s), p = X.tp_alloc(b.length + 1);
    new Uint8Array(X.memory.buffer, p, b.length).set(b);
    const r = fn === 'tp_init' ? X.tp_init(a, p, b.length) : X.tp_msg(p, b.length);
    X.tp_free(p); return r;
  }
  process(ins, outs) {
    const X = this.X, o = outs[0], n = o[0].length, buf = X.memory.buffer;
    const inp = ins[0];
    if (this.useIn && inp && inp.length) { new Float32Array(buf, X.tp_inL(), n).set(inp[0]); new Float32Array(buf, X.tp_inR(), n).set(inp[1] || inp[0]); }
    X.tp_render(n, this.useIn && inp && inp.length ? 1 : 0);
    const b2 = X.memory.buffer;
    o[0].set(new Float32Array(b2, X.tp_outL(), n)); if (o[1]) o[1].set(new Float32Array(b2, X.tp_outR(), n));
    if ((this.n += n) >= 512) {
      this.n = 0;
      const p = X.tp_events(), l = X.tp_events_len();
      const ev = l > 2 ? utf8dec(new Uint8Array(X.memory.buffer, p, l)) : null;
      const mp = X.tp_alloc(512), mn = X.tp_midi(mp, 512);
      const midi = mn ? Array.from(new Uint8Array(X.memory.buffer, mp, mn * 4)) : null;
      X.tp_free(mp);
      if (ev || midi) this.port.postMessage({ ev, midi, v: X.tp_voices() });
    }
    return true;
  }
}
registerProcessor('tp-proc', TPProc);`;

async function startAudio() {
  if (HOST || audioOn) return true;
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    const bin = Uint8Array.from(atob(TP_WASM), c => c.charCodeAt(0));
    const mod = await WebAssembly.compile(bin);
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' })));
    node = new AudioWorkletNode(ctx, 'tp-proc', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { mod, params: paramsText } });
    node.onprocessorerror = e => { console.error('engine processor error', e && e.message); window.TP_ENGINE_ERR = true; };
    node.port.onmessage = e => {
      const d = e.data;
      if (d.ready != null) { pendingMsgs.forEach(m => node.port.postMessage(m)); pendingMsgs = []; return; }
      if (d.ev && onEngineEvents) onEngineEvents(JSON.parse(d.ev));
      if (d.midi) sendMidiOut(d.midi);
      if (d.v != null) window.TP_VOICES = d.v;
    };
    const g = ctx.createGain(); g.gain.value = 1; node.connect(g); g.connect(ctx.destination); window.TP_MASTER = g;
    await ctx.resume();
    audioOn = true;
    initMidi();
    return true;
  } catch (e) { console.error(e); return false; }
}
function setMasterVolume(v) { if (window.TP_MASTER) window.TP_MASTER.gain.value = v; if (HOST) engineSend({ t: 'hostvol', v }); }
async function enableInput(on) {
  if (HOST || !node) return;
  if (on && !node.__in) { try { const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); ctx.createMediaStreamSource(st).connect(node); node.__in = st; } catch (e) { return false; } }
  node.port.postMessage({ useIn: on ? 1 : 0 }); return true;
}
// Web MIDI (browser build only; the plugin uses the host's MIDI)
async function initMidi() {
  if (HOST || !navigator.requestMIDIAccess || midiAccess) return;
  try {
    midiAccess = await navigator.requestMIDIAccess();
    const hook = () => {
      midiOuts = [...midiAccess.outputs.values()];
      for (const i of midiAccess.inputs.values()) i.onmidimessage = m => { const b = [...m.data]; if (b[0] >= 0xF8) return; engineSend({ t: 'midi', b }); if (window.onMidiIn) window.onMidiIn(b); };
    };
    hook(); midiAccess.onstatechange = hook;
  } catch (e) { }
}
function sendMidiOut(a) { if (!midiOuts.length) return; for (let i = 0; i < a.length; i += 4) { const n = a[i], msg = a.slice(i + 1, i + 1 + n); midiOuts.forEach(o => { try { o.send(msg); } catch (e) { } }); } }
