// Tetraphon — UI <-> engine bridge shared by the plugin (JUCE) and the browser build (WASM).
// The UI sends small JSON messages. handle() parses them on a non-audio thread into Cmd records that
// are passed through a lock-free single-producer/single-consumer ring; apply() runs them on the
// audio thread. Objects replaced on the audio thread come back through a second ring and are
// deleted by collect() on the UI side, so the audio thread never allocates or frees.
#pragma once
#include "Engine.h"
#include "json.hpp"
#include <atomic>
#include <cstring>
#include <memory>
#include <string>

namespace tp {

template <typename T, int N>
struct Spsc
{
    T buf[N]; std::atomic<int> w { 0 }, r { 0 };
    bool push (const T& v) { const int i = w.load (std::memory_order_relaxed), n = (i + 1) % N; if (n == r.load (std::memory_order_acquire)) return false; buf[i] = v; w.store (n, std::memory_order_release); return true; }
    bool pop (T& v) { const int i = r.load (std::memory_order_relaxed); if (i == w.load (std::memory_order_acquire)) return false; v = buf[i]; r.store ((i + 1) % N, std::memory_order_release); return true; }
};

class Bridge
{
public:
    enum Op : uint8_t { None, Pat, Glob, Param, KitP, Level, Snd, Prev, Play, Stop, StopHard, Pause, Resume, Sel, Chain, Song, SongCue, RowLoop, SongLoc,
                        Fill, Mutes, PageLoop, Bpm, Nudge, Rec, Trk, Note, Ctl, Perf, ReloadKit, AllOff, Midi, MidiOut };
    struct Cmd
    {
        Op op = None; int a = 0, b = 0, c = 0, d = 0, e = -1; float v = 0;
        Pattern* pat = nullptr; Globals* glob = nullptr; Sound* snd = nullptr;
        uint8_t nlk = 0; Lock lk[24]; int chain[64]; uint8_t midi[3];
    };
    struct Garbage { Pattern* pat = nullptr; Globals* glob = nullptr; Sound* snd = nullptr; };

    explicit Bridge (Engine& e) : eng (e) {}
    ~Bridge() { Cmd c; while (q.pop (c)) { delete c.pat; delete c.glob; delete c.snd; } collect(); }

    // UI thread: returns false on malformed input
    bool overflow = false;   // set when handle() failed because the command ring was full
    bool handle (const std::string& msg)
    {
        overflow = false;
        using json = nlohmann::json;
        json j = json::parse (msg, nullptr, false);
        if (j.is_discarded() || ! j.is_object()) return false;
        try
        {
            const std::string t = j.value ("t", std::string());
            Cmd c;
            if (t == "pat")
            {
                std::string err; auto p = eng.parsePattern (j["d"].dump(), &err); if (! p) return false;
                c.op = Pat; c.a = j.value ("i", 0); c.pat = p.release();
            }
            else if (t == "glob") { auto g = eng.parseGlobals (j["d"].dump()); if (! g) return false; c.op = Glob; c.glob = g.release(); }
            else if (t == "p") { c.op = Param; c.a = j.value ("tr", 0); c.b = trackParamIndex (j.value ("k", std::string())); c.v = j.value ("v", 0.0f); if (c.b < 0) return false; }
            else if (t == "kp") { c.op = KitP; c.b = kitParamIndex (j.value ("k", std::string())); c.v = j.value ("v", 0.0f); if (c.b < 0) return false; }
            else if (t == "lvl") { c.op = Level; c.a = j.value ("tr", 0); c.v = j.value ("v", 100.0f); }
            else if (t == "snd" || t == "prev")
            {
                auto* s = new Sound(); if (! parseSound (eng.tables(), j["d"].dump(), *s)) { delete s; return false; }
                c.op = t == "snd" ? Snd : Prev; c.a = j.value ("tr", 0); c.snd = s;
            }
            else if (t == "play") c.op = Play;
            else if (t == "stop") c.op = Stop;
            else if (t == "stopHard") c.op = StopHard;
            else if (t == "pause") c.op = Pause;
            else if (t == "resume") c.op = Resume;
            else if (t == "sel") { c.op = Sel; c.a = j.value ("i", 0); c.b = j.value ("cue", 1); }
            else if (t == "chain") { c.op = Chain; auto& l = j["l"]; c.a = 0; if (l.is_array()) for (auto& x : l) if (c.a < 64) c.chain[c.a++] = x.get<int>(); }
            else if (t == "song") { c.op = Song; c.a = j.value ("i", 0); c.b = j.value ("on", 1); }
            else if (t == "songCue") { c.op = SongCue; c.a = j.value ("r", 0); }
            else if (t == "rowLoop") { c.op = RowLoop; c.a = j.value ("on", 0); }
            else if (t == "songLoc") { c.op = SongLoc; c.a = j.value ("r", 0); }
            else if (t == "fill") { c.op = Fill; c.a = j.value ("on", 0); }
            else if (t == "mutes") { c.op = Mutes; c.a = j.value ("g", 0); c.b = j.value ("p", 0); }
            else if (t == "pageLoop") { c.op = PageLoop; c.a = j.value ("m", 0); }
            else if (t == "bpm") { c.op = Bpm; c.v = j.value ("v", 120.0f); }
            else if (t == "nudge") { c.op = Nudge; c.v = j.value ("f", 1.0f); }
            else if (t == "rec") { c.op = Rec; c.a = j.value ("on", 0); c.b = j.value ("q", 0); }
            else if (t == "trk") { c.op = Trk; c.a = j.value ("i", 0); }
            else if (t == "note")
            {
                c.op = Note; c.a = j.value ("tr", 0); c.b = j.value ("n", 60); c.c = j.value ("v", 100); c.d = j.value ("on", 1) ? 1 : 0; c.v = (float) j.value ("pool", -1); c.e = j.value ("rr", -1);
                if (j.contains ("lk") && j["lk"].is_object())
                    for (auto it = j["lk"].begin(); it != j["lk"].end() && c.nlk < 24; ++it)
                    { const int i = trackParamIndex (it.key()); if (i >= 0 && it.value().is_number()) c.lk[c.nlk++] = Lock { (uint8_t) i, it.value().get<float>() }; }
            }
            else if (t == "ctl") { c.op = Ctl; c.a = j.value ("w", 0); c.v = j.value ("v", 0.0f); }
            else if (t == "perf") { c.op = Perf; c.a = j.value ("on", 0); }
            else if (t == "reloadKit") c.op = ReloadKit;
            else if (t == "allOff") c.op = AllOff;
            else if (t == "mout") { c.op = MidiOut; auto& b = j["b"]; c.a = 0; if (b.is_array()) for (auto& x : b) if (c.a < 3 && x.is_number()) c.midi[c.a++] = (uint8_t) std::max (0, std::min (255, x.get<int>())); if (c.a == 0 || c.midi[0] < 0x80) return false; }
            else if (t == "midi") { c.op = Midi; auto& b = j["b"]; c.a = 0; if (b.is_array()) for (auto& x : b) if (c.a < 3) c.midi[c.a++] = (uint8_t) x.get<int>(); }
            else return false;
            if (! q.push (c)) { delete c.pat; delete c.glob; delete c.snd; overflow = true; return false; }
            return true;
        }
        catch (...) { return false; }
    }

    // audio thread
    void apply()
    {
        Cmd c;
        while (q.pop (c))
        {
            switch (c.op)
            {
                case Pat: { std::unique_ptr<Pattern> p (c.pat); eng.swapPattern (c.a, p); trash (Garbage { p.release(), nullptr, nullptr }); break; }
                case Glob: { std::unique_ptr<Globals> g (c.glob); eng.swapGlobals (g); trash (Garbage { nullptr, g.release(), nullptr }); break; }
                case Param: eng.soundParam (c.a, c.b, c.v); break;
                case KitP: eng.kitParam (c.b, c.v); break;
                case Level: eng.trackLevel (c.a, c.v); break;
                case Snd: eng.setSound (c.a, *c.snd); trash (Garbage { nullptr, nullptr, c.snd }); break;
                case Prev: eng.setPreview (*c.snd); trash (Garbage { nullptr, nullptr, c.snd }); break;
                case Play: eng.play(); break;
                case Stop: eng.stop(); break;
                case StopHard: eng.stopHard(); break;
                case Pause: eng.pause(); break;
                case Resume: eng.resume(); break;
                case Sel: eng.selectPattern (c.a, c.b != 0); break;
                case Chain: eng.setChain (c.chain, c.a); break;
                case Song: eng.setSong (c.a, c.b != 0); break;
                case SongCue: eng.songCue (c.a); break;
                case RowLoop: eng.songRowLoop (c.a != 0); break;
                case SongLoc: eng.songLocate (c.a); break;
                case Fill: eng.setFill (c.a != 0); break;
                case Mutes: eng.setMutes ((uint16_t) c.a, (uint16_t) c.b); break;
                case PageLoop: eng.setPageLoop ((uint8_t) c.a); break;
                case Bpm: eng.setBpm (c.v); break;
                case Nudge: eng.nudge (c.v); break;
                case Rec: eng.setLiveRec (c.a != 0, c.b != 0); break;
                case Trk: eng.setActiveTrack (c.a); break;
                case Note: eng.liveNote (c.a, c.b, c.c, c.d != 0, c.lk, c.nlk, (int) c.v, c.e); break;
                case Ctl: eng.controller (c.a, c.v); break;
                case Perf: eng.setPerformKit (c.a != 0); break;
                case ReloadKit: eng.reloadKit(); break;
                case AllOff: eng.allNotesOff(); break;
                case Midi: eng.midiIn (c.midi, c.a); break;
                case MidiOut: eng.sendMidi (c.midi, c.a); break;
                default: break;
            }
        }
    }

    // UI thread: free what the audio thread replaced
    void collect() { Garbage g; while (gq.pop (g)) { delete g.pat; delete g.glob; delete g.snd; } }

    // UI thread: engine events as a compact JSON array [[type,a,b,c,d,e],...]
    std::string eventsJson (int max = 512)
    {
        UiEvent ev[512]; const int n = eng.popEvents (ev, std::min (max, 512));
        std::string s = "["; char tmp[96];
        for (int i = 0; i < n; ++i) { std::snprintf (tmp, sizeof (tmp), "%s[%d,%d,%d,%d,%d,%d]", i ? "," : "", (int) ev[i].type, ev[i].a, ev[i].b, ev[i].c, ev[i].d, ev[i].e); s += tmp; }
        s += "]"; return s;
    }

private:
    void trash (const Garbage& g) { if (! gq.push (g)) { /* ring full: leak rather than free on the audio thread */ } }
    Engine& eng;
    Spsc<Cmd, 1024> q;
    Spsc<Garbage, 512> gq;
};

} // namespace tp
