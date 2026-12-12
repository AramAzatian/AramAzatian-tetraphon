// Tetraphon — project data model as the engine sees it (manual chapter 5 / 9 / 10).
// Everything the audio thread touches is plain data: patterns are parsed on another thread and swapped in whole.
#pragma once
#include "Params.h"
#include <array>
#include <memory>
#include <string>
#include <vector>
#include <cstdint>

namespace tp {

struct ParamDef { float mn = 0, mx = 127, def = 0; };

// Condition (TRIG page COND) decoded from the table in params.json
struct Cond { enum Type : uint8_t { None, Pre, NotPre, Nei, NotNei, First, NotFirst, Last, NotLast, AB, NotAB } type = None; uint8_t a = 0, b = 0; };

struct ModSlot { int16_t p = -1; float d = 0; };            // assigned parameter + depth (SETUP menu modulation)

// SETUP > TRACK menu (9.6.2) — part of the preset
struct Setup
{
    int play = 0;          // 0 POLY, 1 POLY M.LFO, 2 MONO, 3 MONO LEG.
    int prio = 0;          // LAST, LOW, HIGH
    int vcurve = 2;        // OFF, LOG, LIN, EXP, EXP 2
    int oct = 0;           // base octave offset -4..4 (octaves)
    int pbd = 2;           // pitch bend depth (semitones)
    int ptype = 0;         // portamento: TRACK, VOICE, LEGATO ONLY
    int pslope = 0;        // CONSTANT RATE, CONSTANT TIME
    int pamt = 100;        // partial glide 0..100
    int pstyle = 0;        // GLIDE, GLISSANDO
    int pgate = 0;         // OFF, ON
    ModSlot kt[4], vm[4], at[4], pb[4], mw[4], bc[4];
};

// ARPEGGIATOR menu (9.7) — part of the preset
struct Arp { int mode = 0, spd = 8, rng = 1, nlen = 7, len = 16; int8_t ofs[16] = {}; bool mute[16] = {}; };

struct Sound
{
    int mach = M_FMTONE, filt = F_MULTI;
    float p[NP] = {};
    Setup su; Arp arp;
};

// A kit (9 / 9.6.1): 16 presets plus track levels, send FX, mixer and routing settings
struct Kit
{
    Sound tr[16];
    float lvl[16];
    float k[NK];
    uint32_t compRoute = 0x1fffff;   // bits 0..15 tracks, 16 IN L, 17 IN R, 18 delay, 19 reverb, 20 chorus
    uint16_t layer[16] = {};          // track layering: bit j set on track i = trigs on i also play j
    uint16_t choke[16] = {};          // track i chokes the tracks in this mask
    uint16_t ptc = 0xffff;            // tracks affected by pattern transpose
    int ptrans = 0;                   // pattern transpose (semitones)
};

struct Lock { uint8_t p; float v; };
struct NoteEv { int8_t n; uint8_t v; uint8_t len; int8_t t; };   // NOTE EDIT per-note data (len = length table index, t = micro timing)

struct Step
{
    uint8_t type = 0;                 // 0 none, 1 note trig, 2 lock trig
    int8_t micro = 0;                 // -23..23 (1/24 step)
    uint16_t lo = 0, lc = 0;          // parameter locks: Pattern::locks[lo .. lo+lc)
    uint16_t no = 0; uint8_t nc = 0;  // explicit notes: Pattern::notes[no .. no+nc)
    int16_t plock = -1;               // preset lock: pool slot
};

struct Euclid { bool on = false; int pl1 = 0, pl2 = 0, r1 = 0, r2 = 0, tro = 0, op = 0; };

struct PTrack
{
    int len = 16, spd = 4;            // per-track length / speed index (PER TRACK mode)
    float trig[TRIG_LAST + 1] = {};   // TRIG page defaults for this track
    Step st[128];
    Euclid euc; uint8_t eucMask[128] = {};
    int ttrans = 0;                   // track transpose (non-destructive)
    int kbRoot = 0, kbScale = 0;      // keyboard scale for NOTE handling when per track
};

struct VoiceCfg { int steal = 0, reuse = 1; int locked[16] = {}; bool uni[16] = {}; int uniAmt[16] = {}; float uniSpread[16] = {}; };

struct Pattern
{
    float bpm = 120, swing = 50;
    int mode = 0;                     // 0 PER PATTERN, 1 PER TRACK
    int len = 16, spd = 4, chg = 0, rst = 0;   // chg/rst: 0 = OFF/INF
    Kit kit;
    PTrack tr[16];
    VoiceCfg vc;
    uint16_t pmute = 0;
    bool empty = true;
    std::vector<Lock> locks;
    std::vector<NoteEv> notes;
};

struct SongRow { int pat = 0, rep = 1, len = 0; float bpm = 0; uint16_t mute = 0; bool hasMute = false; };
struct Song { std::vector<SongRow> rows; bool loop = true; };

struct Settings
{
    int tmode = 0;                    // 0 PROJECT tempo, 1 PATTERN tempo
    float bpm = 120, mtune = 440;
    uint32_t toMain = 0xfffff;        // 0..15 tracks, 16 delay, 17 reverb, 18 chorus, 19 inputs  (13.6.1)
    uint32_t toFx = 0x7ffff;          // 0..15 tracks, 16 delay, 17 chorus, 18 inputs (13.6.2)
    bool metro = false; int sigN = 4, sigD = 4; float metroVol = 64; int preroll = 0;
    int chan[16]; int autoCh = 14, fxCh = 0, pcInCh = 0, pcOutCh = 0;   // 0 = OFF / AUTO
    bool clockRecv = true, clockSend = false, transRecv = true, transSend = false, pcRecv = true, pcSend = false;
    bool recvNotes = true, recvCC = true;
    int inFrom = 3, outTo = 3;          // PORT CONFIG INPUT FROM / OUTPUT TO: 0 DISABLED, 1 MIDI, 2 USB, 3 MIDI+USB (13.4.2)
    int usbOut = 0, usbL = 0, usbR = 0;   // 0 MAIN, 1 tracks L/R, 2 EXT (inputs), 3 OFF
    bool usbPost = true;
    bool quantLive = false;
    Settings() { for (int i = 0; i < 16; ++i) chan[i] = i + 1; }
};

struct Globals
{
    Settings s;
    uint16_t gmute = 0;
    std::array<Sound, 128> pool;
    std::array<bool, 128> poolUsed {};
    Song songs[16];
};

// Tables read from params.json (shared with the UI)
struct Tables
{
    ParamDef tp[NP]; ParamDef kp[NK];
    ParamDef mach[NMACH][32];         // machine-dependent SYN slots
    bool machHas[NMACH][32] = {};
    ParamDef filt[NFILT][3];          // E (FREQ), F, G
    float lenTab[128] = {}; int lenN = 0;
    float rate[16] = {};
    struct Mult { float m; bool fix; } mult[24];
    std::vector<Cond> cond;
    std::vector<float> ratioC, ratioA, ratioB;
    std::vector<std::vector<int>> scales;
    std::vector<int> destAudio, destMidi;   // LFO DEST index -> track parameter index (-1 none)
    bool ok = false;

    bool load (const std::string& json);
    float lenSteps (float idx) const { const int i = std::max (0, std::min (lenN - 1, (int) idx)); return lenTab[i]; }   // -1 = INF
    void defaultSound (Sound& s, int mach, int filt) const;
    void setMachine (Sound& s, int mach) const;
    void setFilter (Sound& s, int filt) const;
    void defaultKit (Kit& k) const;
    void defaultPattern (Pattern& p) const;
};

// JSON <-> model (implemented with nlohmann::json in Model.cpp; never called on the audio thread)
std::unique_ptr<Pattern> parsePattern (const Tables& T, const std::string& json, std::string* err = nullptr);
bool parseSound (const Tables& T, const std::string& json, Sound& out);
std::unique_ptr<Globals> parseGlobals (const Tables& T, const std::string& json, std::string* err = nullptr);
void euclidMask (PTrack& t);

} // namespace tp
