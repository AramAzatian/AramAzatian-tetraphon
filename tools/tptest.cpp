// Tetraphon — CLI renderer and test suite.
//   tptest test [data/params.json]          run all tests (unit, sequencer, machines, crash/fuzz, realtime, CPU)
//   tptest demo outdir [data/params.json]   render demo WAVs for every machine x filter
//   tptest bench [data/params.json]         CPU load benchmark
#include "../core/Engine.h"
#include "../core/json.hpp"
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <functional>
#include <new>
#include <sstream>
#include <string>
#include <vector>
#if defined(__unix__) || defined(__APPLE__)
 #include <execinfo.h>
 #define TP_HAVE_BT 1
#endif

// ---- heap allocation counter (realtime check) ----
static std::atomic<long> gAllocs {0};
static std::atomic<bool> gCount {false};
void* operator new (std::size_t n) { if (gCount.load (std::memory_order_relaxed)) { gAllocs++; 
#if TP_HAVE_BT
    if (std::getenv ("TP_TRACE")) { gCount = false; void* b[12]; int k = backtrace (b, 12); backtrace_symbols_fd (b, k, 2); gCount = true; }
#endif
    } if (void* p = std::malloc (n ? n : 1)) return p; throw std::bad_alloc(); }
void* operator new[] (std::size_t n) { if (gCount.load (std::memory_order_relaxed)) gAllocs++; if (void* p = std::malloc (n ? n : 1)) return p; throw std::bad_alloc(); }
void operator delete (void* p) noexcept { std::free (p); }
void operator delete[] (void* p) noexcept { std::free (p); }
void operator delete (void* p, std::size_t) noexcept { std::free (p); }
void operator delete[] (void* p, std::size_t) noexcept { std::free (p); }

using namespace tp;
using json = nlohmann::json;

static std::string gParams;
static int gFail = 0, gPass = 0;
#define CHECK(c, ...) do { if (c) ++gPass; else { ++gFail; std::printf ("  FAIL %s:%d  ", __FILE__, __LINE__); std::printf (__VA_ARGS__); std::printf ("\n"); } } while (0)

static std::string readFile (const std::string& p) { std::ifstream f (p, std::ios::binary); std::stringstream s; s << f.rdbuf(); return s.str(); }

static void writeWav (const std::string& path, const std::vector<float>& L, const std::vector<float>& R, int sr)
{
    FILE* f = std::fopen (path.c_str(), "wb"); if (! f) return;
    const uint32_t n = (uint32_t) L.size(), data = n * 4;
    auto w32 = [&] (uint32_t v) { std::fwrite (&v, 4, 1, f); }; auto w16 = [&] (uint16_t v) { std::fwrite (&v, 2, 1, f); };
    std::fwrite ("RIFF", 1, 4, f); w32 (36 + data); std::fwrite ("WAVEfmt ", 1, 8, f); w32 (16); w16 (1); w16 (2); w32 ((uint32_t) sr); w32 ((uint32_t) sr * 4); w16 (4); w16 (16);
    std::fwrite ("data", 1, 4, f); w32 (data);
    for (uint32_t i = 0; i < n; ++i) { int16_t a = (int16_t) std::lround (std::max (-1.f, std::min (1.f, L[i])) * 32767), b = (int16_t) std::lround (std::max (-1.f, std::min (1.f, R[i])) * 32767); w16 ((uint16_t) a); w16 ((uint16_t) b); }
    std::fclose (f);
}

struct Stats { float peak = 0; double rms = 0; bool finite = true; long n = 0; };
struct Run
{
    std::unique_ptr<Engine> e; std::vector<float> L, R; Stats st; std::vector<UiEvent> ev;
    explicit Run (double sr = 48000) : e (std::make_unique<Engine> (sr)) { e->loadTables (gParams); }
    void render (double sec, int block = 256, bool keep = false, std::function<void (int64_t)> cb = nullptr)
    {
        const int sr = (int) e->sampleRate(); const long total = (long) (sec * sr);
        std::vector<float> l ((size_t) block), r ((size_t) block); UiEvent buf[512];
        for (long done = 0; done < total; done += block)
        {
            if (cb) cb (done);
            const int m = (int) std::min<long> (block, total - done);
            e->render (l.data(), r.data(), m);
            for (int i = 0; i < m; ++i)
            {
                if (! std::isfinite (l[i]) || ! std::isfinite (r[i])) st.finite = false;
                st.peak = std::max (st.peak, std::max (std::fabs (l[i]), std::fabs (r[i])));
                st.rms += (double) l[i] * l[i] + (double) r[i] * r[i]; st.n += 2;
            }
            if (keep) { L.insert (L.end(), l.begin(), l.begin() + m); R.insert (R.end(), r.begin(), r.begin() + m); }
            const int k = e->popEvents (buf, 512); ev.insert (ev.end(), buf, buf + k);
        }
    }
    double rms() const { return st.n ? std::sqrt (st.rms / (double) st.n) : 0; }
    int count (UiEvent::Type t, int track = -1) const { int c = 0; for (auto& x : ev) if (x.type == t && (track < 0 || x.a == track)) ++c; return c; }
    bool load (int i, const json& j) { std::string err; auto p = e->parsePattern (j.dump(), &err); if (! p) { std::printf ("  parse error: %s\n", err.c_str()); return false; } e->swapPattern (i, p); return true; }
    bool globals (const json& j) { auto g = e->parseGlobals (j.dump()); if (! g) return false; e->swapGlobals (g); return true; }
};

static json sound (const char* m, const char* f = "multi", json p = json::object()) { return json { {"m", m}, {"f", f}, {"p", p} }; }
// pattern with one track and trigs on the given steps
static json pat (const json& snd, std::vector<int> steps, json tp = json::object(), int len = 16)
{
    json st = json::array(); for (int s : steps) st.push_back (json::array ({s, 1, 0, json::object(), json::array(), -1}));
    json tr = json::array(); tr.push_back ({ {"len", len}, {"tp", tp}, {"st", st} });
    json kit = { {"tr", json::array ({snd})} };
    return { {"bpm", 120}, {"len", len}, {"kit", kit}, {"tr", tr} };
}

static const char* MACH[] = {"fmtone", "fmdrum", "wavetone", "swarmer"};
static const char* FILT[] = {"multi", "lp4", "legacy", "combm", "combp", "eq"};

// ------------------------------------------------------------------------------------------------
static void testTables()
{
    std::printf ("[tables]\n");
    Tables T; CHECK (T.load (gParams), "params.json loads");
    CHECK (T.lenN == 128, "128 note lengths (got %d)", T.lenN);
    CHECK (T.lenSteps (127) < 0, "last length is INF");
    CHECK (T.cond.size() == 79, "79 trig conditions (got %zu)", T.cond.size());
    CHECK (T.scales.size() == 36, "36 scales (got %zu)", T.scales.size());
    CHECK (T.ratioC.size() > 10 && T.ratioA.size() > 10, "FM ratio tables");
    CHECK (! T.destAudio.empty() && ! T.destMidi.empty(), "LFO destination lists");
    int machines = 0; for (int m = 0; m < NMACH; ++m) { int c = 0; for (int s = 0; s < 32; ++s) c += T.machHas[m][s]; machines += c > 0; }
    CHECK (machines == NMACH, "all %d machines have parameters", NMACH);
}

static void testMachines (const std::string& outDir)
{
    std::printf ("[machines x filters]\n");
    for (const char* m : MACH)
        for (const char* f : FILT)
        {
            Run r; json p = pat (sound (m, f), {0, 4, 8, 12}, { {"note", 48}, {"len", 30} });
            r.load (0, p); r.e->play(); r.render (2.0, 256, ! outDir.empty());
            CHECK (r.st.finite, "%s/%s finite", m, f);
            CHECK (r.rms() > 1e-4, "%s/%s produces sound (rms %.6f)", m, f, r.rms());
            CHECK (r.st.peak < 4.0f, "%s/%s peak sane (%.2f)", m, f, r.st.peak);
            CHECK (r.count (UiEvent::Hit, 0) == 4, "%s/%s 4 hits in 2 s (got %d)", m, f, r.count (UiEvent::Hit, 0));
            if (! outDir.empty()) writeWav (outDir + "/" + m + "_" + f + ".wav", r.L, r.R, 48000);
            std::printf ("  %-9s %-7s rms %.4f peak %.3f\n", m, f, r.rms(), r.st.peak);
        }
}

static void testAlgorithms()
{
    std::printf ("[FM TONE algorithms, FM DRUM, WAVETONE modes, SWARMER]\n");
    for (int a = 0; a < 8; ++a) { Run r; r.load (0, pat (sound ("fmtone", "multi", { {"s0", a}, {"s3", 64}, {"s7", 0} }), {0, 8})); r.e->play(); r.render (1.0); CHECK (r.st.finite && r.rms() > 1e-4, "FM TONE algo %d", a + 1); }
    for (int a = 0; a < 7; ++a) { Run r; r.load (0, pat (sound ("fmdrum", "multi", { {"s0", a} }), {0, 8})); r.e->play(); r.render (1.0); CHECK (r.st.finite && r.rms() > 1e-4, "FM DRUM algo %d", a + 1); }
    for (int md = 0; md < 3; ++md) { Run r; r.load (0, pat (sound ("wavetone", "multi", { {"s16", md} }), {0, 8})); r.e->play(); r.render (1.0); CHECK (r.st.finite && r.rms() > 1e-4, "WAVETONE mode %d", md); }
    for (int md = 0; md < 8; ++md) { Run r; r.load (0, pat (sound ("swarmer", "multi", { {"s1", md * 16}, {"s4", md * 16} }), {0, 8})); r.e->play(); r.render (1.0); CHECK (r.st.finite && r.rms() > 1e-4, "SWARMER variant %d", md); }
}

static void testSequencer()
{
    std::printf ("[sequencer]\n");
    // timing: 120 BPM, 16th = 0.125 s; trig on step 0 and 8 -> 2 hits per bar (2 s)
    { Run r; r.load (0, pat (sound ("fmtone"), {0, 8})); r.e->play(); r.render (4.0); CHECK (r.count (UiEvent::Hit) == 4, "2 trigs per bar over 2 bars (got %d)", r.count (UiEvent::Hit)); }
    // probability 0 -> no hits, 100 -> all
    { Run r; r.load (0, pat (sound ("fmtone"), {0, 4, 8, 12}, { {"prob", 0} })); r.e->play(); r.render (2.0); CHECK (r.count (UiEvent::Hit) == 0, "PROB 0%% silences trigs"); }
    // conditions: 1:2 (cond index for A:B = 1:2) plays every second loop
    {
        Tables T; T.load (gParams); int ci = -1; for (size_t i = 0; i < T.cond.size(); ++i) if (T.cond[i].type == Cond::AB && T.cond[i].a == 1 && T.cond[i].b == 2) { ci = (int) i; break; }
        CHECK (ci > 0, "1:2 condition exists");
        Run r; r.load (0, pat (sound ("fmtone"), {0}, { {"cond", ci} })); r.e->play(); r.render (8.0 - 0.01); CHECK (r.count (UiEvent::Hit) == 2, "1:2 plays loops 1 and 3 of 4 (got %d)", r.count (UiEvent::Hit));
        int c1 = -1; for (size_t i = 0; i < T.cond.size(); ++i) if (T.cond[i].type == Cond::First) c1 = (int) i;
        Run r2; r2.load (0, pat (sound ("fmtone"), {0}, { {"cond", c1} })); r2.e->play(); r2.render (8.0 - 0.01); CHECK (r2.count (UiEvent::Hit) == 1, "1ST plays once (got %d)", r2.count (UiEvent::Hit));
        int cf = 0; // FILL trig condition (separate parameter)
        Run r3; r3.load (0, pat (sound ("fmtone"), {0, 8}, { {"fill", 1} })); r3.e->play(); r3.render (2.0); CHECK (r3.count (UiEvent::Hit) == cf, "FILL trigs silent without fill");
        Run r4; r4.load (0, pat (sound ("fmtone"), {0, 8}, { {"fill", 1} })); r4.e->setFill (true); r4.e->play(); r4.render (2.0); CHECK (r4.count (UiEvent::Hit) == 2, "FILL trigs play with fill (got %d)", r4.count (UiEvent::Hit));
        Run r5; r5.load (0, pat (sound ("fmtone"), {0}, { {"fill", 1} })); r5.e->setFill (2); r5.e->play(); r5.render (6.5);
        CHECK (r5.count (UiEvent::Hit) == 1 && r5.count (UiEvent::FillSt) == 2, "[YES]+[PAGE] FILL lasts exactly one pattern cycle (hits %d, fill events %d)", r5.count (UiEvent::Hit), r5.count (UiEvent::FillSt));
    }
    // retrigs: 1/16 rate over 1 step -> ...
    { Run r; r.load (0, pat (sound ("fmtone"), {0}, { {"rtrg", 1}, {"rate", 11}, {"rlen", 30} })); r.e->play(); r.render (2.0); CHECK (r.count (UiEvent::Hit) > 2, "retrigs produce several hits (got %d)", r.count (UiEvent::Hit)); }
    // pattern mute / global mute
    { Run r; r.load (0, pat (sound ("fmtone"), {0, 8})); r.e->setMutes (1, 0); r.e->play(); r.render (2.0); CHECK (r.count (UiEvent::Hit) == 0, "muted track silent"); }
    // swing changes timing but not count
    { Run r; json p = pat (sound ("fmtone"), {0, 1, 2, 3}); p["sw"] = 70; r.load (0, p); r.e->play(); r.render (2.0); CHECK (r.count (UiEvent::Hit) == 4, "swing keeps all trigs"); }
    // micro timing -23 on step 1 does not drop the trig
    { Run r; json p = pat (sound ("fmtone"), {}); p["tr"][0]["st"] = json::array ({ json::array ({1, 1, -23, json::object(), json::array(), -1}), json::array ({15, 1, 23, json::object(), json::array(), -1}) }); r.load (0, p); r.e->play(); r.render (4.0); CHECK (r.count (UiEvent::Hit) == 4, "micro timing extremes keep trigs (got %d)", r.count (UiEvent::Hit)); }
    // parameter lock and lock trig
    { Run r; json p = pat (sound ("fmtone"), {}); p["tr"][0]["st"] = json::array ({ json::array ({0, 1, 0, { {"ffrq", 10} }, json::array(), -1}), json::array ({4, 2, 0, { {"ffrq", 127} }, json::array(), -1}) }); r.load (0, p); r.e->play(); r.render (2.0); CHECK (r.st.finite && r.count (UiEvent::Hit) == 1, "p-locks and lock trigs"); }
    // chord: 3 notes on one trig -> 3 voices
    { Run r; json p = pat (sound ("fmtone"), {}); p["tr"][0]["st"] = json::array ({ json::array ({0, 1, 0, json::object(), json::array ({ {60, 100, 30, 0}, {64, 100, 30, 0}, {67, 100, 30, 0} }), -1}) }); r.load (0, p); r.e->play(); int mx = 0; r.render (0.5, 256, false, [&] (int64_t) { mx = std::max (mx, r.e->activeVoiceCount()); }); CHECK (mx == 3, "chord uses 3 voices (got %d)", mx); }
    // per-track length/speed: track 2 with length 3 against 16 (polymeter)
    {
        Run r; json p = pat (sound ("fmtone"), {0}); p["mode"] = 1; p["tr"].push_back ({ {"len", 3}, {"spd", 4}, {"st", json::array ({ json::array ({0, 1, 0, json::object(), json::array(), -1}) })} }); p["kit"]["tr"].push_back (sound ("fmdrum"));
        r.load (0, p); r.e->play(); r.render (2.0 - 0.01); CHECK (r.count (UiEvent::Hit, 1) == 6, "length-3 track plays 6x in 16 steps (got %d)", r.count (UiEvent::Hit, 1));
    }
    // speed 2X doubles the trig rate
    { Run r; json p = pat (sound ("fmtone"), {0}); p["spd"] = 6; r.load (0, p); r.e->play(); r.render (2.0 - 0.01); CHECK (r.count (UiEvent::Hit) == 2, "2X speed: pattern loops twice per bar (got %d)", r.count (UiEvent::Hit)); }
    // euclid: 5 pulses in 16
    { Run r; json p = pat (sound ("fmtone"), {}); p["tr"][0]["euc"] = json::array ({1, 5, 0, 0, 0, 0, 0}); r.load (0, p); r.e->play(); r.render (2.0 - 0.01); CHECK (r.count (UiEvent::Hit) == 5, "Euclid 5/16 (got %d)", r.count (UiEvent::Hit)); }
    // arpeggiator: held note for 16 steps, arp UP at 1/16 -> many notes
    { Run r; json s = sound ("fmtone"); s["arp"] = { {"m", 2}, {"spd", 5}, {"rng", 2}, {"nl", 6} }; json p = pat (s, {}); p["tr"][0]["st"] = json::array ({ json::array ({0, 1, 0, json::object(), json::array ({ {60, 100, 127, 0}, {64, 100, 127, 0} }), -1}) }); r.load (0, p); r.e->play(); int mx = 0; r.render (2.0, 256, false, [&] (int64_t) { mx = std::max (mx, r.e->activeVoiceCount()); }); CHECK (r.st.finite && r.rms() > 1e-4 && mx >= 1, "arpeggiator plays (voices %d)", mx); }
    // TRIG MODE RETRIGS: a held key repeats at the retrig rate until released
    { Run r; r.load (0, pat (sound ("fmtone"), {})); r.e->liveNote (0, 60, 100, true, nullptr, 0, -1, 11); r.render (1.0); const int held = r.count (UiEvent::Hit); r.e->liveNote (0, 60, 0, false); r.render (1.0); CHECK (held > 3 && r.count (UiEvent::Hit) == held, "live retrig repeats while held, stops on release (%d hits)", held); }
    // pattern chain and cue
    {
        Run r; r.load (0, pat (sound ("fmtone"), {0})); r.load (1, pat (sound ("fmdrum"), {0, 8}));
        int ch[2] = {0, 1}; r.e->setChain (ch, 2); r.e->play(); r.render (4.0 - 0.01);
        CHECK (r.count (UiEvent::Hit) == 3, "chain A(1 hit) -> B(2 hits) (got %d)", r.count (UiEvent::Hit));
        Run r2; r2.load (0, pat (sound ("fmtone"), {0})); r2.load (5, pat (sound ("fmtone"), {0, 4, 8, 12})); r2.e->play();
        bool cued = false; r2.render (4.0 - 0.01, 256, false, [&] (int64_t f) { if (f >= 48000 && ! cued) { cued = true; r2.e->selectPattern (5, true); } });
        CHECK (r2.count (UiEvent::Hit) == 5, "cued pattern switches at pattern end (got %d)", r2.count (UiEvent::Hit));
    }
    // song mode: rows [p0 x2, p1 x1], no loop -> End
    {
        Run r; r.load (0, pat (sound ("fmtone"), {0})); r.load (1, pat (sound ("fmtone"), {0, 8}));
        json g = { {"songs", json::array ({ { {"rows", json::array ({ json::array ({0, 2, 0, 0, -1}), json::array ({1, 1, 0, 0, -1}) })}, {"loop", 0} } })} };
        r.globals (g); r.e->setSong (0, true); r.e->play(); r.render (8.0);
        CHECK (r.count (UiEvent::Hit) == 4, "song rows: 1+1+2 hits (got %d)", r.count (UiEvent::Hit));
        CHECK (r.count (UiEvent::End) == 1, "song end event");
        CHECK (! r.e->isPlaying(), "song stops at end");
    }
    // pause / resume / stop
    { Run r; r.load (0, pat (sound ("fmtone"), {0, 4, 8, 12})); r.e->play(); r.render (0.6); r.e->pause(); r.render (1.0); const int h = r.count (UiEvent::Hit); r.e->resume(); r.render (0.5); CHECK (h == 2 && r.count (UiEvent::Hit) > h, "pause holds, resume continues (%d)", h); r.e->stopHard(); r.render (0.5); CHECK (r.e->activeVoiceCount() == 0, "stop releases voices"); }
    // host sync seek
    { Run r; r.load (0, pat (sound ("fmtone"), {0, 8})); r.e->syncToHost (true, 0.0, 120); r.render (1.0); r.e->syncToHost (true, 0.0, 120); r.render (0.6); CHECK (r.count (UiEvent::Hit) == 2, "host start + seek back to bar start (got %d)", r.count (UiEvent::Hit)); }
}

static void testVoices()
{
    std::printf ("[voice allocation]\n");
    // 20 simultaneous notes -> max 16 voices
    { Run r; for (int i = 0; i < 20; ++i) r.e->liveNote (0, 40 + i, 100, true); r.render (0.1); CHECK (r.e->activeVoiceCount() == 16, "max 16 voices (got %d)", r.e->activeVoiceCount()); for (int i = 0; i < 20; ++i) r.e->liveNote (0, 40 + i, 0, false); r.render (6.0); CHECK (r.e->activeVoiceCount() == 0, "all voices released (got %d)", r.e->activeVoiceCount()); }
    // mono: one voice
    { Run r; json s = sound ("fmtone"); s["su"] = { {"play", 2} }; json p = pat (s, {}); r.load (0, p); for (int i = 0; i < 4; ++i) r.e->liveNote (0, 60 + i, 100, true); r.render (0.1); CHECK (r.e->activeVoiceCount() == 1, "MONO uses 1 voice (got %d)", r.e->activeVoiceCount()); }
    // unison 4 voices
    { Run r; json p = pat (sound ("fmtone"), {}); json uni = json::array(); for (int t = 0; t < 16; ++t) uni.push_back (json::array ({t == 0 ? 1 : 0, 4, 64})); p["vc"] = { {"uni", uni} }; r.load (0, p); r.e->liveNote (0, 60, 100, true); r.render (0.1); CHECK (r.e->activeVoiceCount() == 4, "unison x4 (got %d)", r.e->activeVoiceCount()); }
    // locked voices: track 1 has 2 locked voices; 8 notes on track 1 stay within 2
    { Run r; json p = pat (sound ("fmtone"), {}); json lk = json::array(); for (int t = 0; t < 16; ++t) lk.push_back (t == 1 ? 2 : 0); p["vc"] = { {"lock", lk} }; p["kit"]["tr"].push_back (sound ("fmtone")); r.load (0, p); for (int i = 0; i < 8; ++i) r.e->liveNote (1, 50 + i, 100, true); r.render (0.1); CHECK (r.e->activeVoiceCount() == 2, "locked voices limit track (got %d)", r.e->activeVoiceCount()); }
    // preview (track -1)
    { Run r; r.e->liveNote (-1, 60, 100, true); r.render (0.3); CHECK (r.rms() > 1e-4, "preview sound plays"); }
    { auto zc = [] (int oct, int note) { Run r; json s = sound ("fmtone"); s["su"] = { {"oct", oct} }; r.load (0, pat (s, {})); r.e->liveNote (0, note, 100, true); r.render (0.5, 256, true); int c = 0; for (size_t i = 4800; i + 1 < r.L.size(); ++i) if ((r.L[i] < 0) != (r.L[i + 1] < 0)) ++c; return c; };
      const int a = zc (0, 60), b = zc (1, 60), c = zc (0, 72); CHECK (std::abs (b - c) <= c / 20 + 2 && b > a * 3 / 2, "TRACK SETUP OCTAVE applies to live play (zc %d / %d / %d)", a, b, c); }
}

static void testMidi()
{
    std::printf ("[MIDI]\n");
    // MIDI machine track sends note on/off + program change + CC
    // MIDI CLOCK SEND: 24 clocks per quarter note while playing (13.4.1); OUTPUT TO DISABLED silences all MIDI out (13.4.2)
    {
        Run r; r.load (0, pat (sound ("fmtone"), {0})); r.globals ({ {"bpm", 120}, {"midi", { {"ctx", 1}, {"ttx", 1} }} });
        r.e->setBpm (120); r.e->play(); int clocks = 0, starts = 0; MidiOut mo[256];
        r.render (2.0, 256, false, [&] (int64_t) { const int n = r.e->takeMidi (mo, 256); for (int i = 0; i < n; ++i) { clocks += mo[i].b[0] == 0xF8; starts += mo[i].b[0] == 0xFA; } });
        CHECK (clocks >= 94 && clocks <= 97 && starts == 1, "clock send: 96 clocks in 2 s at 120 BPM (got %d, start %d)", clocks, starts);
        Run q; q.load (0, pat (sound ("midi", "multi", { {"s0", 1} }), {0, 4, 8})); q.globals ({ {"midi", { {"out", 0}, {"ctx", 1} }} }); q.e->play();
        int any = 0; q.render (1.0, 256, false, [&] (int64_t) { any += q.e->takeMidi (mo, 256); });
        CHECK (any == 0, "OUTPUT TO DISABLED sends nothing (%d)", any);
        Run u; u.globals ({ {"midi", { {"in", 0} }} }); const uint8_t on[3] = { 0x9D, 60, 100 }; u.e->midiIn (on, 3); u.render (0.2);
        CHECK (u.count (UiEvent::Hit) == 0, "INPUT FROM DISABLED ignores notes");
        Run c; c.globals ({ {"midi", { {"crx", 1} }} }); const uint8_t clk = 0xF8;
        for (int i = 0; i < 96; ++i) { c.e->midiIn (&clk, 1); c.render (48000.0 * 60.0 / (100.0 * 24.0) / 48000.0, 64); }
        CHECK (std::fabs (c.e->bpm() - 100.f) < 1.5f, "clock receive follows 100 BPM (got %.2f)", c.e->bpm());
        { Run p; p.globals ({ {"midi", { {"pctx", 1}, {"pcout", 5} }} }); p.e->selectPattern (3, false); MidiOut m2[8]; const int k = p.e->takeMidi (m2, 8); CHECK (k >= 1 && m2[0].b[0] == 0xC4 && m2[0].b[1] == 3, "PRG CH SEND on pattern change (ch 5, prg 3)"); }
        { Run p; p.globals ({ {"midi", { {"fx", 16} }} }); const uint8_t c0[3] = { 0x9F, 0, 100 }; p.e->midiIn (c0, 3); p.render (0.05); CHECK (p.count (UiEvent::Tap) == 1, "note C0 on FX CONTROL channel taps the tempo"); }
        { Run p; const uint8_t on[3] = { 0x9D, 64, 90 }; p.e->midiIn (on, 3); p.render (0.05); bool ok = false; for (auto& x : p.ev) if (x.type == UiEvent::ExtNote && x.a == 64 && x.b == 90 && x.c == 1) ok = true; CHECK (ok, "auto channel notes are reported to the UI (recording, NOTE EDIT)"); }
        Run s; const uint8_t cc[3] = { 0xB0, 74, 99 }; s.e->sendMidi (cc, 3); const int n = s.e->takeMidi (mo, 8);
        CHECK (n == 1 && mo[0].b[1] == 74 && mo[0].b[2] == 99, "UI MIDI out (knob CC) passes through");
    }
    { Run r; json s = sound ("midi", "multi", { {"s0", 1}, {"s3", 5}, {"mv1", 64}, {"mc1", 74} }); r.load (0, pat (s, {0})); r.e->play(); r.render (1.0); MidiOut mo[64]; int n = r.e->takeMidi (mo, 64);
      int on = 0, off = 0, pc = 0, cc = 0; for (int i = 0; i < n; ++i) { const int ty = mo[i].b[0] & 0xF0; on += ty == 0x90; off += ty == 0x80; pc += ty == 0xC0; cc += ty == 0xB0 && mo[i].b[1] == 74; }
      CHECK (on == 1 && off == 1, "MIDI track note on/off (%d/%d)", on, off); CHECK (pc == 1, "program change sent once"); CHECK (cc >= 1, "CC 74 sent"); }
    // MIDI in on auto channel plays active track
    { Run r; r.load (0, pat (sound ("fmtone"), {})); uint8_t m[3] = {0x90 | 13, 60, 100}; r.e->midiIn (m, 3); r.render (0.2); CHECK (r.e->activeVoiceCount() >= 1, "auto channel note plays"); uint8_t pc[2] = {0xC0 | 13, 3}; r.e->midiIn (pc, 2); r.render (0.01); CHECK (r.count (UiEvent::Pat) > 0, "program change selects a pattern"); }
}

static void testMixer()
{
    std::printf ("[send FX, compressor, mixer]\n");
    // delay/reverb tails continue after the note
    { Run r; json p = pat (sound ("fmtone", "multi", { {"dels", 127}, {"revs", 127}, {"chrs", 127} }), {0}, { {"len", 0} }); r.load (0, p); r.e->play(); r.render (0.4); r.e->stop(); Run& x = r; x.st = {}; r.render (1.0); CHECK (x.st.finite && x.rms() > 1e-5, "send FX tails ring after stop (rms %.6f)", x.rms()); }
    // track level 0 -> silent dry
    { Run r; json p = pat (sound ("fmtone"), {0, 8}); p["kit"]["lvl"] = json::array ({0}); r.load (0, p); r.e->play(); r.render (1.0); CHECK (r.rms() < 1e-5, "track level 0 silent (rms %.6f)", r.rms()); }
    // compressor reduces gain with low threshold
    { Run a, b; json p = pat (sound ("fmtone"), {0, 2, 4, 6, 8, 10, 12, 14}); json q = p; q["kit"]["k"] = { {"cthr", 0}, {"crat", 7}, {"cmup", 0}, {"ccmx", 127} }; p["kit"]["k"] = { {"cthr", 127}, {"ccmx", 127} };
      a.load (0, p); b.load (0, q); a.e->play(); b.e->play(); a.render (2.0); b.render (2.0); CHECK (b.rms() < a.rms(), "compressor reduces level (%.4f < %.4f)", b.rms(), a.rms()); CHECK (b.e->compGr() < -0.5f || b.rms() < a.rms() * 0.9, "gain reduction %.2f dB", b.e->compGr()); }
    // external input passes through and USB aux output
    { Run r; std::vector<float> in (256, 0.25f), L (256), R (256), aL (256), aR (256); json g = { {"usb", { {"out", 2} }} }; r.globals (g); json pp = pat (sound ("fmtone"), {}); pp["kit"]["k"] = { {"inl", 100} }; r.load (0, pp); r.e->render (L.data(), R.data(), 256, in.data(), in.data(), aL.data(), aR.data()); CHECK (std::fabs (L[200]) > 0.01f, "external input on main out (%.3f)", L[200]); CHECK (std::fabs (aL[200] - 0.25f) < 1e-4, "USB out EXT = inputs"); }
    // metronome
    { Run r; json g = { {"metro", { {"on", 1}, {"vol", 100} }} }; r.globals (g); r.load (0, pat (sound ("fmtone"), {})); r.e->play(); r.render (2.0); CHECK (r.count (UiEvent::Beat) == 4 && r.rms() > 1e-4, "metronome 4 beats per bar (got %d)", r.count (UiEvent::Beat)); }
}

// ------------------------------------------------------------------------------------------------
static void testFuzz()
{
    std::printf ("[crash / fuzz]\n");
    Rng rng; rng.s = 12345;
    // garbage JSON must never crash the parser
    {
        Run r; const char* bad[] = {"", "{", "[]", "null", "{\"tr\":5}", "{\"tr\":[{\"st\":[[1000,1,0,{},[],-1]]}]}", "{\"kit\":{\"tr\":[{\"m\":\"nope\",\"p\":{\"zz\":1e30}}]}}", "{\"len\":-5,\"spd\":99}", "{\"tr\":[{\"st\":[[\"x\"]]}]}", "{\"vc\":{\"uni\":[[1,99,1e9]]}}"};
        int ok = 0; for (auto* s : bad) { std::string err; auto p = r.e->parsePattern (s, &err); if (p) { r.e->swapPattern (0, p); r.e->play(); r.render (0.2); r.e->stop(); } ++ok; }
        CHECK (ok == 10 && r.st.finite, "malformed patterns are rejected or clamped safely");
        auto g = r.e->parseGlobals ("{\"songs\":[{\"rows\":[[999,0,0,0,0]]}],\"pool\":[5]}"); if (g) { r.e->swapGlobals (g); r.e->setSong (0, true); r.e->play(); r.render (0.5); }
        CHECK (r.st.finite, "malformed globals safe");
    }
    // random patterns with random locks on every parameter, every machine and filter
    Tables T; T.load (gParams);
    const auto& names = trackParamNames();
    int runs = 0; bool allFinite = true; float worst = 0;
    for (int it = 0; it < 120; ++it)
    {
        json p = { {"bpm", 30 + rng.uni() * 270}, {"sw", 50 + rng.uni() * 30}, {"len", 2 + (int) (rng.uni() * 126)}, {"spd", (int) (rng.uni() * 7)}, {"mode", rng.uni() < 0.3 ? 1 : 0} };
        json kit = { {"tr", json::array()}, {"k", json::object()} };
        json trs = json::array();
        for (int t = 0; t < 16; ++t)
        {
            json pp = json::object(); for (int k = SOUND_FIRST; k < NP; ++k) if (rng.uni() < 0.5) pp[names[k]] = T.tp[k].mn + rng.uni() * (T.tp[k].mx - T.tp[k].mn);
            json s = sound (MACH[(int) (rng.uni() * 4) % 4], FILT[(int) (rng.uni() * 6) % 6], pp);
            if (rng.uni() < 0.15) s["arp"] = { {"m", 1 + (int) (rng.uni() * 7)}, {"spd", (int) (rng.uni() * 16)}, {"rng", 1 + (int) (rng.uni() * 4)} };
            if (rng.uni() < 0.2) s["su"] = { {"play", (int) (rng.uni() * 4)} };
            kit["tr"].push_back (s);
            json st = json::array();
            for (int i = 0; i < 128; ++i)
                if (rng.uni() < 0.25)
                {
                    json lk = json::object(); for (int k = 0; k < 6; ++k) { const int pi = (int) (rng.uni() * NP) % NP; lk[names[pi]] = T.tp[pi].mn + rng.uni() * (T.tp[pi].mx - T.tp[pi].mn); }
                    json notes = json::array(); if (rng.uni() < 0.2) for (int k = 0; k < 4; ++k) notes.push_back ({(int) (rng.uni() * 128), 1 + (int) (rng.uni() * 126), (int) (rng.uni() * 128), (int) (rng.uni() * 47) - 23});
                    st.push_back (json::array ({i, rng.uni() < 0.85 ? 1 : 2, (int) (rng.uni() * 47) - 23, lk, notes, -1}));
                }
            json tpj = json::object(); for (int k = TRIG_FIRST; k <= TRIG_LAST; ++k) tpj[names[k]] = T.tp[k].mn + rng.uni() * (T.tp[k].mx - T.tp[k].mn);
            tpj["prob"] = 100;
            trs.push_back ({ {"len", 2 + (int) (rng.uni() * 126)}, {"spd", (int) (rng.uni() * 7)}, {"st", st}, {"tp", tpj}, {"euc", json::array ({rng.uni() < 0.1 ? 1 : 0, (int) (rng.uni() * 16), (int) (rng.uni() * 16), 0, 0, 0, (int) (rng.uni() * 4)})} });
        }
        for (int k = 0; k < NK; ++k) kit["k"][kitParamNames()[k]] = T.kp[k].mn + rng.uni() * (T.kp[k].mx - T.kp[k].mn);
        kit["k"]["pvol"] = 60;
        p["kit"] = kit; p["tr"] = trs;
        Run r; r.load (0, p); r.e->play();
        r.render (1.5, 64 + (int) (rng.uni() * 900), false, [&] (int64_t f) { if ((f / 4096) % 7 == 3) r.e->liveNote ((int) (rng.uni() * 16), (int) (rng.uni() * 128), 100, rng.uni() < 0.6); if (rng.uni() < 0.01) r.e->setFill (rng.uni() < 0.5); });
        allFinite &= r.st.finite; worst = std::max (worst, r.st.peak); ++runs;
    }
    CHECK (allFinite, "120 random projects render finite output");
    CHECK (worst < 32.f, "worst-case peak bounded (%.2f)", worst);
    std::printf ("  %d random projects, worst peak %.2f\n", runs, worst);
    // extreme sample rates and block sizes
    for (double sr : {22050.0, 44100.0, 96000.0, 192000.0})
    { Run r (sr); r.load (0, pat (sound ("fmtone", "combp", { {"s3", 127} }), {0, 1, 2, 3, 5, 9}, { {"rtrg", 1}, {"rate", 15} })); r.e->play(); r.render (1.0, 1); r.render (1.0, 4096); CHECK (r.st.finite && r.rms() > 1e-4, "sample rate %.0f, blocks 1 and 4096", sr); }
}

static void testRealtime()
{
    std::printf ("[realtime: no heap allocation in render]\n");
    Run r; json p = pat (sound ("fmtone"), {0, 2, 4, 6, 8, 10, 12, 14}, { {"rtrg", 1}, {"rate", 8} });
    for (int t = 1; t < 16; ++t) { p["kit"]["tr"].push_back (sound (MACH[t % 4], FILT[t % 6], { {"dels", 60}, {"revs", 60} })); p["tr"].push_back ({ {"st", json::array ({ json::array ({t % 16, 1, 0, { {"ffrq", 30} }, json::array(), -1}) })} }); }
    r.load (0, p); r.e->play(); r.render (0.5);
    static float l[512], rr[512]; static UiEvent ev[512]; static MidiOut mo[256];
    auto raw = [&] (double sec) { for (long i = 0; i < (long) (sec * 48000 / 512); ++i) { r.e->render (l, rr, 512); r.e->popEvents (ev, 512); r.e->takeMidi (mo, 256); } };
    gAllocs = 0; gCount = true;
    raw (4.0); r.e->liveNote (3, 60, 100, true); raw (0.2); r.e->liveNote (3, 60, 0, false);
    int ch[3] = {0, 1, 0}; r.e->setChain (ch, 3); raw (2.0); r.e->selectPattern (1, true); raw (2.0);
    uint8_t m[3] = {0x90 | 13, 64, 90}; r.e->midiIn (m, 3); raw (0.2); r.e->pause(); raw (0.1); r.e->resume(); raw (0.3);
    r.e->stop(); raw (0.2); r.e->stopHard(); raw (0.2);
    gCount = false;
    CHECK (gAllocs.load() == 0, "no allocations on the audio thread (got %ld)", gAllocs.load());
}

static double bench (bool print)
{
    // worst case: 16 voices all busy (16 tracks, every step, long notes), all send FX, compressor
    Run r; json p = { {"bpm", 140}, {"len", 16} }; json kit = { {"tr", json::array()}, {"k", { {"dmix", 100}, {"rmix", 100}, {"cmix", 100} }} }; json trs = json::array();
    for (int t = 0; t < 16; ++t)
    {
        kit["tr"].push_back (sound (MACH[t % 4], FILT[(t / 4 + t) % 6], { {"dels", 80}, {"revs", 80}, {"chrs", 80}, {"over", 40}, {"br", 20} }));
        json st = json::array(); for (int i = 0; i < 16; ++i) st.push_back (json::array ({i, 1, 0, json::object(), json::array(), -1}));
        trs.push_back ({ {"st", st}, {"tp", { {"len", 60}, {"note", 36 + t * 3} }} });
    }
    p["kit"] = kit; p["tr"] = trs; r.load (0, p); r.e->play();
    r.render (0.5);
    auto t0 = std::chrono::steady_clock::now(); r.render (10.0, 256); auto t1 = std::chrono::steady_clock::now();
    const double cpu = std::chrono::duration<double> (t1 - t0).count() / 10.0 * 100.0;
    if (print) std::printf ("  16 voices + all FX: %.1f %% of one core (realtime factor %.1fx), voices %d, peak %.2f\n", cpu, 100.0 / cpu, r.e->activeVoiceCount(), r.st.peak);
    return cpu;
}

int main (int argc, char** argv)
{
    const std::string cmd = argc > 1 ? argv[1] : "test";
    std::string ppath = "data/params.json";
    if (cmd == "demo" && argc > 3) ppath = argv[3]; else if (cmd != "demo" && argc > 2) ppath = argv[2];
    gParams = readFile (ppath);
    if (gParams.empty()) { std::printf ("cannot read %s\n", ppath.c_str()); return 2; }
    if (cmd == "demo") { testMachines (argc > 2 ? argv[2] : "."); return gFail ? 1 : 0; }
    if (cmd == "bench") { bench (true); return 0; }
    if (cmd == "hits")
    {
        Run r; r.load (0, pat (sound ("fmtone"), {0, 8})); r.e->play();
        UiEvent b[256]; float l[64], rr[64];
        for (int i = 0; i < 4 * 48000 / 64; ++i) { r.e->render (l, rr, 64); int k = r.e->popEvents (b, 256); for (int j = 0; j < k; ++j) if (b[j].type != UiEvent::Voices && b[j].type != UiEvent::Master) std::printf ("%lld ev %d a%d b%d\n", (long long) r.e->framePosition(), b[j].type, b[j].a, b[j].b); }
        return 0;
    }
    testTables(); testMachines (""); testAlgorithms(); testSequencer(); testVoices(); testMidi(); testMixer(); testFuzz(); testRealtime();
    std::printf ("[CPU]\n"); const double cpu = bench (true); CHECK (cpu < 50.0, "16 voices under 50%% of a core (%.1f%%)", cpu);
    std::printf ("\n%d passed, %d failed\n", gPass, gFail);
    return gFail ? 1 : 0;
}
