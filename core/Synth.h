// Tetraphon — SYN machines (FM TONE, FM DRUM, WAVETONE, SWARMER), FLTR machines and the per-voice signal chain
// (manual 4.1: SYN machine -> bit reduction -> overdrive / SRR / base-width (each pre or post) around the FLTR machine -> amp).
#pragma once
#include "dsp.h"
#include "Model.h"

namespace tp {

// Shared band-limited wave tables, built once at start-up.
struct WaveBank
{
    WaveTable prim[4];        // SIN TRI SAW SQR (WAVETONE PRIM table, swarmer waves)
    WaveTable harm[27];       // FM TONE HARM series 0..26 (appendix B.6)
    WaveTable drum[12];       // FM DRUM operator waves (params.json harmWaves)
    WaveTable wth[32];        // WAVETONE HARM table
    WaveTable swarm[8];       // SWARMER waves
    std::vector<float> trans[9];   // FM DRUM transients (index 0 = off)
    static const WaveBank& get();
private:
    WaveBank();
};

struct VoiceCtx;    // engine-provided per-block context

// One synthesis voice (16 exist). All state is inline: no allocation.
struct Voice
{
    // identity
    bool active = false;
    int track = 0, note = 60, mach = 0, filt = 0;
    float vel = 100; uint32_t age = 0; int64_t offAt = -1;   // engine sample time of note-off (-1 = held / none)
    bool gate = false, released = false, stolen = false;
    int poolSlot = -1;                 // preset lock: base sound comes from the pool
    int uniIdx = 0; float uniDetune = 0, uniPan = 0;
    // pitch / portamento
    float pitch = 60, pitchTarget = 60, glideRate = 0, glideFrom = 60; bool gliding = false;
    // locks applied to this voice (from its trig); up to 48
    Lock lk[48]; int nlk = 0;
    float trigVel = 100;
    bool fltTrig = true, lfoTrig = true;
    // modulation inputs captured at note on
    float keyNote = 60;
    // machine state
    double ph[8] = {};                 // oscillator / operator phases (cycles)
    float fb1 = 0, fb2 = 0;           // FM feedback history
    OpEnv envA, envB;
    AhdEnv body, noiseEnv; float sweep = 0; int transPos = 0; Rng rng { 12345 }; float nz = 0, nzHold = 0; double nzPh = 0;
    float drift[2] = {}, driftT[2] = {}; float driftCnt = 0;
    double animPh[3] = {};
    Svf nfHp, nfLp;                    // noise / transient base-width filter
    // filter machine
    Svf svf; Ladder lad; Biquad eq; OnePole combLp; float comb[4096] = {}; int combW = 0;
    Svf bwHp, bwLp;
    Adsr fenv; AmpEnv aenv;
    // fx
    float srrHold = 0, srrCnt = 0; float srrHoldPost = 0, srrCntPost = 0;
    // LFOs
    struct Lfo { double ph = 0; float out = 0, held = 0, rnd = 0, rndPrev = 0, slew = 0, fadeT = 0; bool run = true; int dir = 1; } lfo[3];
    // smoothing
    float gainZ = 0, panLz = 0, panRz = 0, cutZ = -1;
    float lastL = 0, lastR = 0, tailL = 0, tailR = 0;   // declick tail when stolen
    float levelAvg = 0;                 // for voice meter
};

// Per-block inputs the engine supplies to render one voice
struct VoiceCtx
{
    float sr = 48000, dt = 1.f / 48000.f;
    float tune = 440;
    float stepSec = 0.125f;          // duration of one 1/16 step at the current tempo
    float bpm = 120;
    const Sound* snd = nullptr;      // base sound (kit preset or pool preset)
    const float* trackLfo = nullptr; // FREE / M.LFO track-level LFO outputs (3), or null
    float at = 0, mw = 0, bc = 0, pb = 0;    // controllers 0..1 (pb -1..1)
    float lfoOut[3] = {};
};

class Synth
{
public:
    explicit Synth (const Tables& t) : T (t), W (WaveBank::get()) {}
    // starts a voice (machine state, envelopes, LFO trigs)
    void noteOn (Voice& v, const VoiceCtx& c, bool retrigEnv, bool legato);
    void noteOff (Voice& v);
    // renders n (<= 64) samples, adding into L/R (dry) and the three send buses
    void render (Voice& v, const VoiceCtx& c, int n, float* L, float* R, float* sDel, float* sRev, float* sCho);
    // resolved parameter value for the voice (base + locks), before modulation
    float base (const Voice& v, const VoiceCtx& c, int p) const;
    const Tables& T;
private:
    const WaveBank& W;
    void evalParams (Voice& v, const VoiceCtx& c, float* E, float blockSec);
    float machineSample (Voice& v, const float* E, const VoiceCtx& c, float hz, float dt);
};

} // namespace tp
