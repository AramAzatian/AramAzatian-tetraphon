// Tetraphon — browser build: the same C++ engine compiled to WebAssembly and run inside an AudioWorklet.
#include "../core/Bridge.h"
#include <cstdlib>

using namespace tp;
static Engine* E = nullptr;
static Bridge* B = nullptr;
static float outL[4096], outR[4096], inL[4096], inR[4096];
static std::string evs;

extern "C" {
__attribute__((export_name("tp_alloc"))) void* tp_alloc (int n) { return std::malloc ((size_t) n); }
__attribute__((export_name("tp_free"))) void tp_free (void* p) { std::free (p); }
__attribute__((export_name("tp_init"))) int tp_init (double sr, const char* params, int len)
{
    delete B; delete E;
    E = new Engine (sr); B = new Bridge (*E);
    return E->loadTables (std::string (params, (size_t) len)) ? 1 : 0;
}
__attribute__((export_name("tp_msg"))) int tp_msg (const char* s, int len) { if (! B) return 0; const bool ok = B->handle (std::string (s, (size_t) len)); B->apply(); B->collect(); return ok ? 1 : 0; }
__attribute__((export_name("tp_render"))) void tp_render (int n, int useIn) { if (! E) return; n = n > 4096 ? 4096 : n; E->render (outL, outR, n, useIn ? inL : nullptr, useIn ? inR : nullptr); }
__attribute__((export_name("tp_outL"))) float* tp_outL() { return outL; }
__attribute__((export_name("tp_outR"))) float* tp_outR() { return outR; }
__attribute__((export_name("tp_inL"))) float* tp_inL() { return inL; }
__attribute__((export_name("tp_inR"))) float* tp_inR() { return inR; }
__attribute__((export_name("tp_events"))) const char* tp_events() { evs = B ? B->eventsJson() : "[]"; return evs.c_str(); }
__attribute__((export_name("tp_events_len"))) int tp_events_len() { return (int) evs.size(); }
__attribute__((export_name("tp_midi"))) int tp_midi (unsigned char* out, int max)
{
    if (! E) return 0; MidiOut m[128]; const int n = E->takeMidi (m, max / 4 < 128 ? max / 4 : 128);
    for (int i = 0; i < n; ++i) { out[i * 4] = (unsigned char) m[i].n; out[i * 4 + 1] = m[i].b[0]; out[i * 4 + 2] = m[i].b[1]; out[i * 4 + 3] = m[i].b[2]; }
    return n;
}
__attribute__((export_name("tp_voices"))) int tp_voices() { return E ? E->activeVoiceCount() : 0; }
}
