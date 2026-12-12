# Architecture

```
 web/ (panel UI, owns the project)  ──JSON messages──►  core/Bridge.h  ──SPSC ring──►  core/Engine (audio thread)
        ▲                                                                                 │
        └──────────── UI events [[type,a,b,c,d,e],...] (playhead, hits, recording, voices) ◄┘
```

* **One engine, three hosts.** The same C++ engine runs in the CLI tests (`tools/tptest.cpp`), in the browser
  (WebAssembly in an AudioWorklet, `wasm/tpwasm.cpp`) and in the app / plugins (`juce/Source/PluginProcessor.cpp`).
  All three talk to it through `core/Bridge.h`.
* **Realtime rules.** `Engine::render` never allocates or locks. Patterns, globals and sounds are parsed on the UI
  thread and swapped in by pointer; replaced objects travel back through a second ring and are freed on the UI side.
  `tptest` checks this by counting heap allocations during rendering.
* **UI owns the model.** The project (patterns, kits, songs, settings) lives in the UI as JSON (`web/model.js`).
  The engine receives compact per-pattern and global snapshots plus fast knob messages (`p`, `kp`, `lvl`).
* **Plugin state.** The processor keeps the UI project and a replay cache of the latest stateful engine messages.
  The cache restores the engine after a sample-rate change and when a DAW session opens before the editor.
  The preset / kit / project library is shared by all instances in `Application Support/Tetraphon/library.json`
  (`%APPDATA%\Tetraphon` on Windows).
* **Host integration.** Plugins follow the host transport, tempo, loops and seeks (`Engine::syncToHost`).
  MIDI in goes to the engine (notes, program change, transport, clock) and to the UI (CC / NRPN parameter control).
  MIDI out carries the MIDI machine tracks, clock / transport and the knob CC / NRPN output.
  Buses: stereo main out, optional stereo aux out (USB OUT routing), optional stereo input (INPUT L/R).

## Engine (core/)

| File | Contents |
|---|---|
| `dsp.h` | oscillators, envelopes, filters, delay lines (original code) |
| `Synth.*` | voices: FM TONE (8 algorithms, 4 operators), FM DRUM, WAVETONE, SWARMER; 6 filter types; amp; track FX |
| `Fx.h` | send delay / reverb / chorus, master compressor, master overdrive |
| `Model.*` | pattern / kit / sound / globals data, JSON parsing, `params.json` tables |
| `Engine.*` | sequencer (trigs, locks, conditions, retrigs, micro timing, chords, euclid, arp, chains, songs), voice allocation, mixer, MIDI |
| `Bridge.h` | message parsing, command ring, garbage ring, UI event JSON |

## Tests

| Test | What it covers |
|---|---|
| `tptest test` | 189 checks: tables, every machine x filter, algorithms, sequencer features, voices, MIDI in/out/clock, mixer routing, malformed JSON, 120 random projects, 22.05–192 kHz and block sizes 1–4096, no allocation in render, CPU |
| ASan / UBSan build of `tptest` | memory and undefined-behaviour errors |
| `tools/uitest.mjs` | headless Chrome: audio on, playback, every page and knob on 16 tracks, menus, recording modes, MIDI CC/NRPN, PORT CONFIG and PERSONALIZE behaviour, 1500 random key presses |
| `juce/test/BridgeTest.cpp` | plugin processor with messages captured from the real UI: audio, events, session save / restore, sample-rate rebuilds, host transport and seek, fuzzed messages, aux out and input |
