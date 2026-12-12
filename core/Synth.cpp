// Tetraphon — SYN / FLTR machines and the voice chain. Original implementation.
#include "Synth.h"
#include <cmath>

namespace tp {

// ------------------------------------------------------------------------------------------------
// wave tables
// ------------------------------------------------------------------------------------------------
static void tbl (WaveTable& t, int H, float (*amp) (int, void*), void* ctx = nullptr, float (*phase) (int, void*) = nullptr)
{
    std::vector<float> a ((size_t) H + 1, 0.f), p ((size_t) H + 1, 0.f);
    for (int h = 1; h <= H; ++h) { a[(size_t) h] = amp (h, ctx); if (phase) p[(size_t) h] = phase (h, ctx); }
    t.build (a, p);
}
struct Spec { float a[65] = {}; };
static float specAmp (int h, void* c) { auto* s = (Spec*) c; return h <= 64 ? s->a[h] : 0.f; }

WaveBank::WaveBank()
{
    // PRIM: sine, triangle, saw, square
    tbl (prim[0], 1, [] (int h, void*) { return h == 1 ? 1.f : 0.f; });
    tbl (prim[1], 1024, [] (int h, void*) { return (h & 1) ? 1.f / (float) (h * h) : 0.f; }, nullptr,
         [] (int h, void*) { return ((h / 2) & 1) ? PI : 0.f; });
    tbl (prim[2], 1024, [] (int h, void*) { return 1.f / (float) h; });
    tbl (prim[3], 1024, [] (int h, void*) { return (h & 1) ? 1.f / (float) h : 0.f; });

    // FM HARM series (appendix B.6): sine -> saw build-up -> saw reduction -> odd/even mix -> square -> square reduction -> bell
    for (int k = 0; k < 27; ++k)
    {
        Spec s;
        if (k == 0) s.a[1] = 1;
        else if (k <= 6) { const int N[] = {0, 2, 3, 4, 6, 8, 16}; for (int h = 1; h <= N[k]; ++h) s.a[h] = 1.f / (float) h; }
        else if (k <= 10) { const float pw[] = {1.25f, 1.6f, 2.1f, 2.8f}; for (int h = 1; h <= 32; ++h) s.a[h] = 1.f / std::pow ((float) h, pw[k - 7]); }
        else if (k <= 14) { const float ev[] = {0.75f, 0.5f, 0.25f, 0.08f}; for (int h = 1; h <= 32; ++h) s.a[h] = (h & 1 ? 1.f : ev[k - 11]) / (float) h; }
        else if (k <= 18) { const int N[] = {3, 7, 15, 31}; for (int h = 1; h <= N[k - 15]; h += 2) s.a[h] = 1.f / (float) h; }
        else if (k <= 22) { const float pw[] = {1.35f, 1.8f, 2.4f, 3.2f}; for (int h = 1; h <= 31; h += 2) s.a[h] = 1.f / std::pow ((float) h, pw[k - 19]); }
        else
        {
            const int sets[4][6] = {{1, 4, 7, 0, 0, 0}, {1, 3, 5, 9, 0, 0}, {1, 2, 5, 8, 11, 0}, {1, 6, 9, 13, 17, 21}};
            const float am[4][6] = {{1, .5f, .3f}, {1, .6f, .5f, .3f}, {1, .3f, .7f, .5f, .3f}, {1, .8f, .6f, .5f, .3f, .2f}};
            for (int i = 0; i < 6; ++i) if (sets[k - 23][i]) s.a[sets[k - 23][i]] = am[k - 23][i];
        }
        tbl (harm[k], 64, specAmp, &s);
    }
    // FM DRUM operator waves: SIN TRI SAW SQR PLS SAW2 SQR2 BELL ORGN HOLW FORM NOIS
    drum[0] = prim[0]; drum[1] = prim[1]; drum[2] = prim[2]; drum[3] = prim[3];
    tbl (drum[4], 1024, [] (int h, void*) { return std::fabs (std::sin (PI * (float) h * 0.25f)) / (float) h; });
    tbl (drum[5], 1024, [] (int h, void*) { return (1.f + ((h & 1) ? 0.f : 1.f)) / (float) h; });
    tbl (drum[6], 1024, [] (int h, void*) { return (h & 1) ? (h == 3 ? 1.f : 1.f / (float) h) : 0.f; });
    drum[7] = harm[25];
    { Spec s; const int d[] = {1, 2, 3, 4, 6, 8}; const float a[] = {1, .8f, .6f, .5f, .35f, .25f}; for (int i = 0; i < 6; ++i) s.a[d[i]] = a[i]; tbl (drum[8], 64, specAmp, &s); }
    { Spec s; for (int h = 1; h <= 31; ++h) s.a[h] = ((h % 4) == 1 ? 1.f : (h % 4) == 3 ? 0.6f : 0.05f) / (float) h; tbl (drum[9], 64, specAmp, &s); }
    { Spec s; for (int h = 1; h <= 40; ++h) s.a[h] = (0.2f + std::exp (-0.5f * std::pow (((float) h - 6.f) / 1.5f, 2.f)) + 0.6f * std::exp (-0.5f * std::pow (((float) h - 14.f) / 2.f, 2.f))) / std::sqrt ((float) h); tbl (drum[10], 64, specAmp, &s); }
    { Spec s; Rng r (777); for (int h = 1; h <= 64; ++h) s.a[h] = (0.3f + r.uni()) / std::sqrt ((float) h);
      std::vector<float> a (65), p (65); for (int h = 1; h <= 64; ++h) { a[(size_t) h] = s.a[h]; p[(size_t) h] = r.uni() * TAU; } drum[11].build (a, p); }

    // WAVETONE HARM table: 32 waves sweeping across harmonic combinations
    for (int i = 0; i < 32; ++i)
    {
        Spec s; const float c = 1.f + (float) i * 0.9f, w = 1.0f + (float) (i % 5) * 0.8f; const bool odd = (i % 3) == 1;
        for (int h = 1; h <= 64; ++h)
        {
            if (odd && ! (h & 1) && h > 1) continue;
            float a = std::exp (-0.5f * std::pow (((float) h - c) / w, 2.f)) + 0.35f / (float) h;
            if ((i % 4) == 3) a *= (h % 3 == 0) ? 0.2f : 1.f;
            s.a[h] = a;
        }
        s.a[1] = std::max (s.a[1], 0.6f);
        tbl (wth[i], 64, specAmp, &s);
    }
    // SWARMER waves: SIN TRI SAW SQR PLS SSAW HSAW FORM
    swarm[0] = prim[0]; swarm[1] = prim[1]; swarm[2] = prim[2]; swarm[3] = prim[3]; swarm[4] = drum[4];
    { std::vector<float> a (1025), p (1025); Rng r (99); for (int h = 1; h <= 1024; ++h) { a[(size_t) h] = 1.f / (float) h * (1.f + 0.3f * std::sin ((float) h * 0.7f)); p[(size_t) h] = r.uni() * 0.6f; } swarm[5].build (a, p); }
    tbl (swarm[6], 1024, [] (int h, void*) { return (h & 1 ? 1.f : 0.5f) / (float) h; });
    swarm[7] = drum[10];

    // FM DRUM transients, generated at 48 kHz (resampled on playback)
    Rng r (4242);
    auto mk = [&] (int idx, int len, auto fn) { trans[idx].resize ((size_t) len); for (int i = 0; i < len; ++i) trans[idx][(size_t) i] = fn (i, (float) i / 48000.f); };
    mk (1, 240, [&] (int i, float) { float hp = r.bi(); return (i < 2 ? 1.f : 0.f) + hp * std::exp (-(float) i / 30.f) * 0.6f; });                         // CLIK
    mk (2, 200, [&] (int, float t) { return std::sin (TAU * 4200.f * t) * std::exp (-t * 1500.f); });                                                   // TICK
    mk (3, 600, [&] (int, float t) { return std::sin (TAU * (420.f * t - 9000.f * t * t)) * std::exp (-t * 300.f); });                                  // POP
    { Svf bp; bp.set (2200.f, 2.f, 48000.f); mk (4, 900, [&] (int, float t) { bp.tick (r.bi()); return bp.bp * 3.f * std::exp (-t * 180.f); }); }      // SNAP
    mk (5, 1000, [&] (int, float t) { const float f = 6000.f * std::exp (-t * 160.f) + 150.f; return std::sin (TAU * f * t) * std::exp (-t * 90.f); }); // ZAP
    mk (6, 1400, [&] (int, float t) { return std::sin (TAU * (90.f * t + 40.f * (1.f - std::exp (-t * 80.f)) / 80.f * 60.f)) * std::exp (-t * 70.f); });  // THMP
    mk (7, 1500, [&] (int, float t) { return r.bi() * std::exp (-t * 90.f) * 0.7f; });                                                                  // HISS
    mk (8, 1500, [&] (int, float t) { return (std::sin (TAU * 1270.f * t) + std::sin (TAU * 1873.f * t) * 0.8f + std::sin (TAU * 3011.f * t) * 0.6f + std::sin (TAU * 4470.f * t) * 0.4f) * 0.4f * std::exp (-t * 60.f); }); // METL
}
const WaveBank& WaveBank::get() { static WaveBank b; return b; }

// ------------------------------------------------------------------------------------------------
// FM TONE algorithms (appendix B.3): operators C=0 A=1 B1=2 B2=3
// ------------------------------------------------------------------------------------------------
struct Algo { uint8_t mods[4]; uint8_t order[4]; int x, y; bool yEnv; int fb; };
static const Algo ALG[8] = {
    // mods[op] = bitmask of modulators          order (evaluated first..last)   X  Y  yEnv fb
    { {0b0010, 0, 0b1000, 0},                    {3, 2, 1, 0},                    0, 2, false, 3 },   // 1: A>C, B2>B1
    { {0b0110, 0, 0b1000, 0},                    {3, 2, 1, 0},                    0, 1, true,  1 },   // 2: A+B1>C, B2>B1, Y=A
    { {0b0010, 0b0100, 0b1000, 0},               {3, 2, 1, 0},                    0, 1, true,  3 },   // 3: B2>B1>A>C
    { {0b1110, 0, 0, 0},                         {3, 2, 1, 0},                    0, 2, true,  3 },   // 4: A+B1+B2>C
    { {0b1000, 0b1000, 0b1000, 0},               {3, 2, 1, 0},                    0, 1, false, 3 },   // 5: B2>C,A,B1  Y=A
    { {0b0010, 0, 0b1010, 0},                    {3, 1, 2, 0},                    0, 2, false, 1 },   // 6: A>C, A+B2>B1
    { {0b0110, 0, 0b1000, 0},                    {3, 2, 1, 0},                    0, 3, true,  3 },   // 7: A+B1>C, B2>B1, Y=B2
    { {0b0010, 0, 0b1000, 0},                    {3, 2, 1, 0},                    0, 1, false, 1 },   // 8: A>C, B2>B1, Y=A (with feedback)
};
// FM DRUM algorithms: C=0 A=1 B=2; noise = B is routed to the noise/transient filter (algorithms 5-7)
struct DAlgo { uint8_t mods[3]; int addOut; bool bToNoise; };
static const DAlgo DALG[7] = {
    { {0b010, 0b100, 0}, -1, false },   // 1: B>A>C
    { {0b110, 0, 0}, -1, false },       // 2: A+B>C
    { {0b010, 0, 0}, 2, false },        // 3: A>C, B out
    { {0b010, 0b100, 0}, 1, false },    // 4: B>A>C, A out
    { {0b010, 0, 0}, -1, true },        // 5: A>C, B > noise filter
    { {0b010, 0b100, 0}, -1, true },    // 6: B>A>C, B > noise filter
    { {0, 0, 0b010}, -1, true },        // 7: C alone, A>B > noise filter
};

static inline float lfoWave (int w, double ph, Voice::Lfo& L)
{
    const float x = (float) (ph - std::floor (ph));
    switch (w)
    {
        case 0: return x < 0.25f ? 4 * x : x < 0.75f ? 2 - 4 * x : 4 * x - 4;      // TRI
        case 1: return std::sin (TAU * x);                                         // SINE
        case 2: return x < 0.5f ? 1.f : -1.f;                                     // SQR
        case 3: return 1.f - 2.f * x;                                             // SAW (falling)
        case 4: return (std::exp (-4.f * x) - 0.0183f) / 0.9817f;                 // EXPO (unipolar)
        case 5: return 1.f - x;                                                   // RAMP (unipolar)
        default: return L.rnd;                                                    // RAND (S&H, slewed by caller)
    }
}

float Synth::base (const Voice& v, const VoiceCtx& c, int p) const
{
    for (int i = v.nlk - 1; i >= 0; --i) if (v.lk[i].p == p) return v.lk[i].v;
    return c.snd->p[p];
}

static inline float rangeOf (const Tables& T, int mach, int p)
{
    if (p >= P_s0 && p <= P_s31) { const auto& d = T.mach[mach][p - P_s0]; return d.mx - d.mn; }
    return T.tp[p].mx - T.tp[p].mn;
}
static inline void clampParam (const Tables& T, int mach, int filt, int p, float& v)
{
    if (p >= P_s0 && p <= P_s31) { const auto& d = T.mach[mach][p - P_s0]; v = clampf (v, d.mn, d.mx); return; }
    if (p == P_ffrq || p == P_fF || p == P_fG) { const auto& d = T.filt[filt][p - P_ffrq]; v = clampf (v, d.mn, d.mx); return; }
    v = clampf (v, T.tp[p].mn, T.tp[p].mx);
}

void Synth::evalParams (Voice& v, const VoiceCtx& c, float* E, float blockSec)
{
    std::memcpy (E + SOUND_FIRST, c.snd->p + SOUND_FIRST, sizeof (float) * (NP - SOUND_FIRST));
    for (int i = 0; i < v.nlk; ++i) if (v.lk[i].p >= SOUND_FIRST) E[v.lk[i].p] = v.lk[i].v;
    const Setup& su = c.snd->su;
    auto applySlots = [&] (const ModSlot* s, float amount) { for (int i = 0; i < 4; ++i) if (s[i].p >= SOUND_FIRST && s[i].d != 0) E[s[i].p] += s[i].d * amount; };
    applySlots (su.vm, v.trigVel / 127.f);
    applySlots (su.kt, (v.keyNote - 60.f) / 8.f);
    applySlots (su.at, c.at); applySlots (su.mw, c.mw); applySlots (su.bc, c.bc); applySlots (su.pb, c.pb);
    // LFOs 1..3 (MOD pages); an LFO may modulate a later LFO's parameters (appendix D)
    const int nl = v.mach == M_MIDI ? 2 : 3;
    for (int l = 0; l < nl; ++l)
    {
        const int b = P_l1spd + l * 8;
        auto& L = v.lfo[l];
        const float spd = E[b], dep = E[b + 7];
        const int mi = (int) clampf (E[b + 1], 0, 23), wave = (int) clampf (E[b + 4], 0, 6), mode = (int) clampf (E[b + 6], 0, 4);
        const float stepS = T.mult[mi].fix ? 0.125f : c.stepSec;
        const float hz = std::fabs (spd) * T.mult[mi].m / 2048.f / stepS;
        float out;
        if (c.trackLfo && (mode == 0 || ! v.lfoTrig)) out = c.trackLfo[l];
        else
        {
            if (L.run)
            {
                L.ph += (spd < 0 ? -1.0 : 1.0) * hz * blockSec;
                const double lim = mode == 3 ? 1.0 : mode == 4 ? 0.5 : 1e30;
                if (std::fabs (L.ph) >= lim) { L.ph = (L.ph < 0 ? -lim : lim) - 1e-6 * (L.ph < 0 ? -1 : 1); L.run = false; }
            }
            const double ph = L.ph + E[b + 5] / 128.0 * (wave == 6 ? 0 : 1);
            // RAND: new value each half cycle; SPH acts as slew
            if (wave == 6)
            {
                const long cyc = (long) std::floor (L.ph * 2.0);
                if (cyc != (long) L.slew) { L.slew = (float) cyc; L.rndPrev = L.rnd; L.rnd = v.rng.bi(); }
            }
            out = mode == 2 ? L.held : lfoWave (wave, ph, L);
        }
        if (wave == 6 && E[b + 5] > 0)
        {   // slew towards the random target
            const float k = std::exp (-blockSec / (0.0005f + E[b + 5] / 127.f * 0.25f));
            L.out = out + (L.out - out) * k; out = L.out;
        }
        // fade in / out (FADE: positive fades out, negative fades in)
        const float fade = E[b + 2];
        if (fade != 0)
        {
            L.fadeT += blockSec;
            const float fl = std::fabs (fade) * c.stepSec;
            const float g = clampf (L.fadeT / std::max (fl, 1e-3f), 0.f, 1.f);
            out *= fade > 0 ? 1.f - g : g;
        }
        L.out = out;
        const int di = (int) clampf (E[b + 3], 0, (float) ((v.mach == M_MIDI ? T.destMidi.size() : T.destAudio.size()) - 1));
        const int dst = v.mach == M_MIDI ? T.destMidi[(size_t) di] : T.destAudio[(size_t) di];
        if (dst >= 0 && dep != 0) E[dst] += out * dep / 64.f * rangeOf (T, v.mach, dst);
    }
    for (int p = SOUND_FIRST; p < NP; ++p) clampParam (T, v.mach, v.filt, p, E[p]);
}

void Synth::noteOn (Voice& v, const VoiceCtx& c, bool retrigEnv, bool legato)
{
    float E[NP]; std::memcpy (E + SOUND_FIRST, c.snd->p + SOUND_FIRST, sizeof (float) * (NP - SOUND_FIRST));
    for (int i = 0; i < v.nlk; ++i) if (v.lk[i].p >= SOUND_FIRST) E[v.lk[i].p] = v.lk[i].v;
    const bool newMach = v.mach != c.snd->mach || v.filt != c.snd->filt;
    v.mach = c.snd->mach; v.filt = c.snd->filt;
    v.gate = true; v.released = false; v.offAt = -1;
    if (newMach) { v.svf.reset(); v.lad.reset(); v.eq.reset(); std::fill (std::begin (v.comb), std::end (v.comb), 0.f); }
    if (legato && ! retrigEnv) return;
    // envelopes
    if (v.fltTrig) v.fenv.gateOn (E[P_frst] > 0.5f || ! v.active);
    else if (! v.active) v.fenv = Adsr{};
    v.aenv.on (E[P_arst] > 0.5f || ! v.active);
    v.active = true;
    // LFOs
    for (int l = 0; l < 3; ++l)
    {
        auto& L = v.lfo[l]; const int b = P_l1spd + l * 8; const int mode = (int) E[b + 6];
        if (v.lfoTrig && mode != 0) { L.ph = 0; L.run = true; L.fadeT = 0; L.rnd = v.rng.bi(); }
        if (mode == 2 && c.trackLfo) L.held = c.trackLfo[l];
        if (! v.lfoTrig || mode == 0) L.fadeT = 0;
    }
    // machine-specific
    switch (v.mach)
    {
        case M_FMTONE:
        {
            const int phrt = (int) E[P_s19];
            if (phrt == 1 || phrt == 2) v.ph[0] = 0;
            if (phrt == 1 || phrt == 3 || phrt == 4) { v.ph[1] = 0; v.ph[3] = 0; if (phrt != 4) v.ph[2] = 0; }
            if (phrt == 1) v.fb1 = v.fb2 = 0;
            v.envA.on (E[P_s18] > 0.5f || v.envA.st == OpEnv::Off);
            v.envB.on (E[P_s22] > 0.5f || v.envB.st == OpEnv::Off);
            break;
        }
        case M_FMDRUM:
        {
            if (E[P_s18] < 90.5f) v.ph[0] = E[P_s18] / 360.0;
            v.ph[1] = v.ph[2] = 0; v.fb1 = v.fb2 = 0;
            v.envA.on (true); v.envB.on (true); v.body.on(); v.noiseEnv.on(); v.sweep = 1.f; v.transPos = 0;
            if (E[P_s20] > 0.5f) v.rng.s = 0x2545F491u;
            break;
        }
        case M_WAVETONE:
        {
            const int rs = (int) E[P_s11];
            if (rs == 1) { v.ph[0] = v.ph[1] = 0; }
            else if (rs == 2) { v.ph[0] = v.rng.uni(); v.ph[1] = v.rng.uni(); }
            v.noiseEnv.on();
            break;
        }
        case M_SWARMER:
            if (! v.active) for (int i = 0; i < 7; ++i) v.ph[i] = v.rng.uni();
            break;
        default: break;
    }
}

void Synth::noteOff (Voice& v)
{
    v.gate = false; v.released = true;
    v.fenv.gateOff(); v.aenv.off(); v.envA.off(); v.envB.off(); v.body.off(); v.noiseEnv.off();
}

// noise source for FM DRUM / WAVETONE: GRAIN density (0 = white noise, 1 = sparse grains)
static inline float grainNoise (Rng& r, float g)
{
    if (g <= 0.001f) return r.bi();
    const float d = 1.f - g * 0.997f;
    return r.uni() < d * d ? r.bi() / std::max (0.08f, d) : 0.f;
}

void Synth::render (Voice& v, const VoiceCtx& c, int n, float* outL, float* outR, float* sDel, float* sRev, float* sCho)
{
    if (! v.active) return;
    float E[NP];
    const float blockSec = (float) n * c.dt;
    evalParams (v, c, E, blockSec);
    const float sr = c.sr, dt = c.dt;

    // ---- pitch / portamento ----
    if (v.gliding)
    {
        const float step = v.glideRate * blockSec;
        if (std::fabs (v.pitchTarget - v.pitch) <= step) { v.pitch = v.pitchTarget; v.gliding = false; }
        else v.pitch += v.pitchTarget > v.pitch ? step : -step;
        if (c.snd->su.pgate && ! v.gate) v.gliding = false;
    }
    float pitch = v.pitch;
    if (c.snd->su.pstyle == 1 && v.gliding) pitch = std::round (pitch);
    pitch += v.uniDetune + c.pb * (float) c.snd->su.pbd;

    // ---- per-block derived values ----
    const int mach = v.mach;
    float mono[64];
    const float hz = noteHz (pitch, c.tune);

    if (mach == M_FMTONE)
    {
        const Algo& A = ALG[(int) clampf (E[P_s0], 0, 7)];
        const auto& T_ = T;
        const float rc = T_.ratioC[(size_t) clampf (E[P_s1], 0, (float) T_.ratioC.size() - 1)] + E[P_s24];
        const float ra = T_.ratioA[(size_t) clampf (E[P_s2], 0, (float) T_.ratioA.size() - 1)] + E[P_s25];
        const int nb = (int) T_.ratioB.size(), bi = (int) clampf (E[P_s3], 0, (float) (nb * nb - 1));
        const float rb1 = T_.ratioB[(size_t) (bi / nb)] + E[P_s26], rb2 = T_.ratioB[(size_t) (bi % nb)] + E[P_s27];
        const float d = E[P_s5] / 127.f, cents = d < 0.5f ? d * 16.f : 8.f + (d - 0.5f) * 184.f;
        const float dA = std::exp2 (cents / 1200.f), dB2 = std::exp2 (-cents / 1200.f);
        const double inc[4] = { hz * std::max (0.f, rc) / sr, hz * std::max (0.f, ra) * dA / sr, hz * std::max (0.f, rb1) / sr, hz * std::max (0.f, rb2) * dB2 / sr };
        const float h = E[P_s4]; const float hc = h < 0 ? -h : 0, hab = h > 0 ? h : 0;
        const int hc0 = (int) hc, hab0 = (int) hab; const float hcf = hc - (float) hc0, habf = hab - (float) hab0;
        const WaveTable* tc0 = &W.harm[std::min (26, hc0)]; const WaveTable* tc1 = &W.harm[std::min (26, hc0 + 1)];
        const WaveTable* ta0 = &W.harm[std::min (26, hab0)]; const WaveTable* ta1 = &W.harm[std::min (26, hab0 + 1)];
        const WaveTable* sine = &W.harm[0];
        const float fbAmt = E[P_s6] / 127.f * 0.32f;
        const float wy = (E[P_s7] + 64.f) / 127.f, wx = 1.f - wy;
        const float la = E[P_s11] / 127.f, lb = E[P_s15] / 127.f * 127.f;
        const float lb1 = clampf (lb / 85.f, 0, 1), lb2 = clampf ((lb - 43.f) / 84.f, 0, 1);
        const float kn = std::max (0.f, v.keyNote - 48.f) / 12.f;
        const float kA = std::exp2 (-kn * E[P_s28] / 127.f * 1.5f), kB1 = std::exp2 (-kn * E[P_s29] / 127.f * 1.5f), kB2 = std::exp2 (-kn * E[P_s30] / 127.f * 1.5f);
        const float DMAX = 1.7f;   // max modulation index (cycles)
        const float mA = la * la * DMAX * kA, mB1 = lb1 * lb1 * DMAX * kB1, mB2 = lb2 * lb2 * DMAX * kB2;
        int lev[4]; for (int o = 0; o < 4; ++o) lev[o] = WaveTable::levelFor ((float) (inc[o] * sr) * (o == 0 ? 1.f : 2.5f), sr);
        const float aDel = E[P_s16] > 0 ? envTime (E[P_s16]) : 0, bDel = E[P_s20] > 0 ? envTime (E[P_s20]) : 0;
        const float aAtk = envTime (E[P_s8]), aDec = envTime (E[P_s9]), aEnd = E[P_s10] / 127.f, bAtk = envTime (E[P_s12]), bDec = envTime (E[P_s13]), bEnd = E[P_s14] / 127.f;
        const bool aTrg = E[P_s17] > 0.5f, bTrg = E[P_s21] > 0.5f;
        for (int i = 0; i < n; ++i)
        {
            const float ea = v.envA.tick (dt, aDel, aAtk, aDec, aEnd, aTrg), eb = v.envB.tick (dt, bDel, bAtk, bDec, bEnd, bTrg);
            float o[4] = {0, 0, 0, 0}, m[4];
            m[0] = 0; m[1] = mA * ea; m[2] = mB1 * eb; m[3] = mB2 * eb;
            for (int k = 0; k < 4; ++k)
            {
                const int op = A.order[k];
                double pm = 0;
                for (int s = 1; s < 4; ++s) if (A.mods[op] & (1 << s)) pm += o[s] * m[s];
                if (op == A.fb) pm += (v.fb1 + v.fb2) * 0.5f * fbAmt * 2.f;
                const double ph = v.ph[op] + pm;
                float val;
                if (op == 0) val = hc0 > 0 || hcf > 0 ? lerp (tc0->read (ph, lev[0]), tc1->read (ph, lev[0]), hcf) : sine->read (ph, lev[0]);
                else if (op == 1 || op == 2) val = hab0 > 0 || habf > 0 ? lerp (ta0->read (ph, lev[op]), ta1->read (ph, lev[op]), habf) : sine->read (ph, lev[op]);
                else val = sine->read (ph, lev[op]);
                o[op] = val;
                if (op == A.fb) { v.fb2 = v.fb1; v.fb1 = val; }
            }
            for (int op = 0; op < 4; ++op) { v.ph[op] += inc[op]; if (v.ph[op] > 1e6) v.ph[op] -= std::floor (v.ph[op]); }
            const float yv = A.yEnv ? o[A.y] * (A.y == 1 ? ea * la : A.y >= 2 ? eb * (A.y == 2 ? lb1 : lb2) : 1.f) * 1.6f : o[A.y];
            mono[i] = (o[A.x] * wx + yv * wy) * 0.85f;
        }
    }
    else if (mach == M_FMDRUM)
    {
        const DAlgo& A = DALG[(int) clampf (E[P_s3], 0, 6)];
        const float sweepT = envTime (E[P_s1]) * 0.25f + 0.0005f, sdep = E[P_s2] / 127.f * 60.f;
        const WaveTable* wc = &W.drum[(int) clampf (E[P_s4], 0, 11)]; const WaveTable* wab = &W.drum[(int) clampf (E[P_s5], 0, 11)];
        const float rA = T.ratioA[(size_t) clampf (E[P_s8], 0, (float) T.ratioA.size() - 1)], rB = T.ratioA[(size_t) clampf (E[P_s12], 0, (float) T.ratioA.size() - 1)];
        const float decA = envTime (E[P_s9]) * 0.6f, endA = E[P_s10] / 127.f, mA = std::pow (E[P_s11] / 127.f, 2.f) * 1.7f;
        const float decB = envTime (E[P_s13]) * 0.6f, endB = E[P_s14] / 127.f, mB = std::pow (E[P_s15] / 127.f, 2.f) * 1.7f;
        const float fbAmt = E[P_s6] / 127.f * 0.6f, fold = E[P_s7] / 127.f;
        const float bHold = envTime (E[P_s16]) * (E[P_s16] > 0 ? 0.5f : 0.f), bDec = E[P_s17] >= 127 ? -1.f : envTime (E[P_s17]) * 0.5f, bLev = E[P_s19] / 127.f;
        const bool nrm = E[P_s21] > 0.5f;
        const float nHold = envTime (E[P_s24]) * (E[P_s24] > 0 ? 0.5f : 0.f), nDec = E[P_s25] >= 127 ? -1.f : envTime (E[P_s25]) * 0.5f;
        const int tr = (int) clampf (E[P_s26], 0, 8); const float tLev = E[P_s27] / 127.f;
        const float gran = E[P_s30] / 127.f, nLev = E[P_s31] / 127.f;
        const float b0 = E[P_s28], w0 = E[P_s29];
        v.nfHp.set (filtHz (b0), 0.707f, sr); v.nfLp.set (filtHz (std::min (127.f, b0 + w0)), 0.707f, sr);
        const bool hpOn = b0 > 0.5f, lpOn = b0 + w0 < 126.5f;
        const float tStep = 48000.f / sr;
        const auto& tb = W.trans[tr];
        for (int i = 0; i < n; ++i)
        {
            v.sweep *= std::exp (-dt / sweepT);
            const float p = pitch + E[P_s0] + sdep * v.sweep;
            const float f = noteHz (p, c.tune);
            const double inc[3] = { f / sr, f * rA / sr, f * rB / sr };
            const int lv = WaveTable::levelFor (f * 3.f, sr);
            const float ea = v.envA.tick (dt, 0, 0.0003f, decA, endA, true), eb = v.envB.tick (dt, 0, 0.0003f, decB, endB, true);
            float o[3]; const float m[3] = { 0, mA * ea, mB * eb };
            for (int op : {2, 1, 0})
            {
                double pm = 0;
                for (int s = 1; s < 3; ++s) if (A.mods[op] & (1 << s)) pm += o[s] * m[s];
                if (op == 2) pm += (v.fb1 + v.fb2) * 0.5f * fbAmt;
                o[op] = (op == 0 ? wc : wab)->read (v.ph[op] + pm, lv);
                if (op == 2) { v.fb2 = v.fb1; v.fb1 = o[2]; }
            }
            for (int k = 0; k < 3; ++k) v.ph[k] += inc[k];
            float bodyS = o[0];
            if (A.addOut == 1) bodyS = (bodyS + o[1] * ea) * 0.7f; else if (A.addOut == 2) bodyS = (bodyS + o[2] * eb) * 0.7f;
            if (fold > 0) { float x = bodyS * (1.f + fold * 6.f); x = std::sin (x * PI * 0.5f); bodyS = x; }
            const float be = v.body.tick (dt, 0.0002f, bHold, bDec);
            float s = bodyS * be * bLev;
            // noise + transient through the base-width noise filter
            const float ne = v.noiseEnv.tick (dt, 0.0002f, nHold, nDec);
            float nz = grainNoise (v.rng, gran);
            if (nrm) nz *= o[0];
            float np = nz * ne * nLev;
            if (tr > 0 && v.transPos < (int) tb.size() * 16)
            {
                const float fp = (float) v.transPos / 16.f * tStep; const int ti = (int) fp;
                if (ti < (int) tb.size() - 1) np += lerp (tb[(size_t) ti], tb[(size_t) ti + 1], fp - (float) ti) * tLev * 1.5f;
                v.transPos += 16;
            }
            if (A.bToNoise) np += o[2] * eb * 0.8f;
            if (hpOn) { v.nfHp.tick (np); np = v.nfHp.hp; }
            if (lpOn) { v.nfLp.tick (np); np = v.nfLp.lp; }
            mono[i] = (s + np) * 0.9f;
        }
        if (v.body.st == AhdEnv::Off && v.noiseEnv.st == AhdEnv::Off && (tr == 0 || v.transPos >= (int) tb.size() * 16)) v.aenv.kill();
    }
    else if (mach == M_WAVETONE)
    {
        // drift: slow random pitch wander
        const float drif = E[P_s14] / 127.f;
        v.driftCnt -= blockSec;
        if (v.driftCnt <= 0) { v.driftCnt = 0.15f + v.rng.uni() * 0.35f; v.driftT[0] = v.rng.bi() * 0.25f; v.driftT[1] = v.rng.bi() * 0.25f; }
        for (int k = 0; k < 2; ++k) v.drift[k] += (v.driftT[k] - v.drift[k]) * std::min (1.f, blockSec * 3.f);
        const int mod = (int) clampf (E[P_s10], 0, 3);
        const float f1 = std::max (0.f, noteHz (pitch + E[P_s0] + v.drift[0] * drif, c.tune) + E[P_s8] / 8.f);
        const float f2 = std::max (0.f, (mod == 2 ? noteHz (60.f + E[P_s4], c.tune) : noteHz (pitch + E[P_s4] + v.drift[1] * drif, c.tune)) + E[P_s12] / 8.f);
        auto tsel = [&] (int tblParam, int wavParam, const WaveTable*& a, const WaveTable*& b, float& fr)
        {
            const bool harmT = E[tblParam] > 0.5f; const int nW = harmT ? 32 : 4;
            const float pos = E[wavParam] / 127.f * (float) (nW - 1); int i0 = (int) pos; if (i0 >= nW - 1) i0 = nW - 2; fr = pos - (float) i0;
            a = harmT ? &W.wth[i0] : &W.prim[i0]; b = harmT ? &W.wth[i0 + 1] : &W.prim[i0 + 1];
        };
        const WaveTable *a1, *b1, *a2, *b2; float fr1, fr2;
        tsel (P_s9, P_s1, a1, b1, fr1); tsel (P_s13, P_s5, a2, b2, fr2);
        const float m1 = 0.5f - 0.49f * E[P_s2] / 127.f, m2 = 0.5f - 0.49f * E[P_s6] / 127.f;
        const int lv1 = WaveTable::levelFor (f1 * 0.5f / m1, sr), lv2 = WaveTable::levelFor (f2 * 0.5f / m2, sr);
        const float l1 = E[P_s3] / 127.f, l2 = E[P_s7] / 127.f;
        const double i1 = f1 / sr, i2 = f2 / sr;
        auto warp = [] (double ph, float m) { const double x = ph - std::floor (ph); return x < m ? 0.5 * x / m : 0.5 + 0.5 * (x - m) / (1.0 - m); };
        // noise section (page 3)
        const float nAtk = envTime (E[P_s16]) * (E[P_s16] > 0 ? 1.f : 0.f), nHold = E[P_s17] >= 127 ? -1.f : envTime (E[P_s17]) * (E[P_s17] > 0 ? 1.f : 0.f), nDec = E[P_s18] >= 127 ? -1.f : envTime (E[P_s18]);
        const float nLev = E[P_s19] / 127.f; const int ntype = (int) clampf (E[P_s22], 0, 2); const float chr = E[P_s23] / 127.f;
        const float b0 = E[P_s20], w0 = E[P_s21];
        v.nfHp.set (filtHz (b0), 0.707f, sr); v.nfLp.set (filtHz (std::min (127.f, b0 + w0)), 0.707f, sr);
        const bool hpOn = b0 > 0.5f, lpOn = b0 + w0 < 126.5f;
        const double shInc = ntype == 1 ? noteHz (pitch, c.tune) * std::exp2 (chr * 6.f - 3.f) / sr : 50.0 * std::exp2 (chr * 9.f) / sr;
        for (int i = 0; i < n; ++i)
        {
            const double p2 = v.ph[1];
            float o2 = lerp (a2->read (warp (p2, m2), lv2), b2->read (warp (p2, m2), lv2), fr2);
            v.ph[1] += i2;
            if (mod == 3 && std::floor (v.ph[1]) != std::floor (p2)) v.ph[0] = (v.ph[1] - std::floor (v.ph[1])) * (i1 / std::max (i2, 1e-9));
            float o1 = lerp (a1->read (warp (v.ph[0], m1), lv1), b1->read (warp (v.ph[0], m1), lv1), fr1);
            v.ph[0] += i1;
            if (mod == 1 || mod == 2) o1 *= o2;
            float s = o1 * l1 + o2 * l2;
            if (nLev > 0)
            {
                const float ne = v.noiseEnv.tick (dt, nAtk, nHold, nDec);
                float nz;
                if (ntype == 0) nz = grainNoise (v.rng, chr);
                else { v.nzPh += shInc; if (v.nzPh >= 1) { v.nzPh -= std::floor (v.nzPh); v.nzHold = v.rng.bi(); } nz = v.nzHold; }
                if (hpOn) { v.nfHp.tick (nz); nz = v.nfHp.hp; }
                if (lpOn) { v.nfLp.tick (nz); nz = v.nfLp.lp; }
                s += nz * ne * nLev;
            }
            mono[i] = s * 0.7f;
        }
    }
    else if (mach == M_SWARMER)
    {
        const float det = E[P_s2] / 127.f * 45.f;    // cents
        const float mix = E[P_s3] / 127.f, anim = E[P_s6] / 127.f, nmod = E[P_s7] / 127.f;
        const int moct = (int) clampf (E[P_s4], 0, 2);
        const WaveTable* ws = &W.swarm[(int) clampf (E[P_s1], 0, 7)]; const WaveTable* wm = &W.swarm[(int) clampf (E[P_s5], 0, 7)];
        const float fBase = noteHz (pitch + E[P_s0], c.tune);
        const float fMain = fBase * std::exp2 (-(float) moct);
        static const float spread[6] = {-1.f, -0.62f, -0.27f, 0.29f, 0.61f, 1.f};
        static const float animRate[3] = {0.37f, 0.61f, 0.89f};
        double inc[7]; inc[0] = fMain / sr;
        for (int p = 0; p < 3; ++p) v.animPh[p] += blockSec * animRate[p] * (0.5f + anim * 3.f);
        for (int k = 0; k < 6; ++k)
        {
            const float a = std::sin ((float) v.animPh[k / 2] * TAU) * anim * 18.f * ((k & 1) ? 1.f : -1.f);
            inc[k + 1] = fBase * std::exp2 ((spread[k] * det + a) / 1200.f) / sr;
        }
        const int lvM = WaveTable::levelFor (fMain, sr), lvS = WaveTable::levelFor (fBase * 1.05f, sr);
        const float gM = 1.f - 0.6f * mix, gS = mix * 0.42f;
        for (int i = 0; i < n; ++i)
        {
            float s = wm->read (v.ph[0], lvM) * gM; v.ph[0] += inc[0];
            v.nz += (v.rng.bi() - v.nz) * 0.02f;
            const double nm = 1.0 + nmod * 0.08 * v.nz;
            float sw = 0;
            for (int k = 1; k < 7; ++k) { sw += ws->read (v.ph[k], lvS); v.ph[k] += inc[k] * nm; }
            s += sw * gS;
            mono[i] = s * 0.75f;
        }
    }
    else { std::fill (mono, mono + n, 0.f); }

    // ---- voice chain: bit reduction, pre/post overdrive / SRR / base-width around the FLTR machine ----
    const float br = E[P_br];
    const float bits = 16.f - br / 127.f * 15.f, q = std::exp2 (bits - 1.f);
    const float drive = 1.f + E[P_over] / 127.f * 24.f, odNorm = 1.f / fasttanh (drive * 0.6f) * 0.6f;
    const float srrStep = 1.f + E[P_srr] / 127.f * E[P_srr] / 127.f * 60.f;
    const bool odPost = E[P_odrt] > 0.5f, srrPost = E[P_srrt] > 0.5f, bwPost = E[P_fbwrt] > 0.5f;
    const float bwB = E[P_fbase], bwW = E[P_fwid];
    const bool bwHpOn = bwB > 0.5f, bwLpOn = bwB + bwW < 126.5f;
    if (bwHpOn) v.bwHp.set (filtHz (bwB), 0.707f, sr);
    if (bwLpOn) v.bwLp.set (filtHz (std::min (127.f, bwB + bwW)), 0.707f, sr);
    // filter envelope + cutoff
    const float fDel = E[P_fdel] > 0 ? envTime (E[P_fdel]) : 0, fA = envTime (E[P_fatk]), fD = envTime (E[P_fdec]), fS = E[P_fsus] / 127.f, fR = envTime (E[P_frel]);
    const float envDepth = E[P_fenv] / 64.f * 127.f;
    const float kt = E[P_fkey] / 127.f * (v.keyNote - 60.f) * (127.f / 124.f);
    const int filt = v.filt;
    // amp envelope
    const int amode = (int) E[P_amode];
    const float aA = envTime (E[P_aatk]) * (E[P_aatk] > 0 ? 1.f : 0.4f), aH = envTime (E[P_ahold]) * (E[P_ahold] > 0 ? 1.f : 0.f), aD = envTime (E[P_adec]), aS = E[P_asus] / 127.f, aR = envTime (E[P_arel]);
    const bool holdNote = E[P_ahold] >= 127, decInf = E[P_adec] >= 127;
    const int vc = c.snd->su.vcurve; const float vn = v.trigVel / 127.f;
    const float velG = vc == 0 ? 1.f : vc == 1 ? std::sqrt (vn) : vc == 2 ? vn : vc == 3 ? vn * vn : 0.3f + 0.7f * vn * vn;
    const float vol = levelGain (E[P_avol]) * velG * 0.5f;
    const float pan = clampf (E[P_apan] / 64.f + v.uniPan, -1.f, 1.f);
    const float pl = std::cos ((pan + 1.f) * PI * 0.25f), pr = std::sin ((pan + 1.f) * PI * 0.25f);
    const float sD = E[P_dels] / 127.f, sR = E[P_revs] / 127.f, sC = E[P_chrs] / 127.f;
    const float gTarget = vol;

    auto od = [&] (float x) { return E[P_over] > 0 ? fasttanh (x * drive * 0.6f) * odNorm : x; };
    for (int i0 = 0; i0 < n; i0 += 16)
    {
        const int m = std::min (16, n - i0);
        // cutoff for this sub-block
        const float env = v.fenv.v;
        const float cu = E[P_ffrq] + envDepth * env + kt;
        switch (filt)
        {
            case F_MULTI: v.svf.set (filtHz (cu), 0.5f + 24.f * std::pow (E[P_fF] / 127.f, 2.f), sr); break;
            case F_LP4: v.lad.set (filtHz (cu), E[P_fF] / 127.f, sr); break;
            case F_LEGACY: v.svf.set (filtHz (cu), 0.6f + 14.f * std::pow (E[P_fF] / 127.f, 2.2f), sr); break;
            case F_COMBM: case F_COMBP: v.combLp.set (filtHz (E[P_fG]), sr); break;
            case F_EQ: v.eq.peak (filtHz (cu), 0.3f * std::exp2 (E[P_fG] / 127.f * 6.f), E[P_fF] / 64.f * 18.f, sr); break;
        }
        const float tmix = E[P_fG] / 127.f;
        const float combDelay = clampf (sr / clampf (filtHz (cu) * 0.4f, 20.f, sr * 0.25f), 2.f, 4000.f);
        const float combFb = E[P_fF] / 127.f * 0.97f * (filt == F_COMBM ? -1.f : 1.f);
        for (int i = i0; i < i0 + m; ++i)
        {
            float x = mono[i];
            if (br > 0) x = std::round (x * q) / q;
            // PRE stages
            if (! odPost) x = od (x);
            if (! srrPost && E[P_srr] > 0) { if ((v.srrCnt -= 1.f) <= 0) { v.srrCnt += srrStep; v.srrHold = x; } x = v.srrHold; }
            if (! bwPost) { if (bwHpOn) { v.bwHp.tick (x); x = v.bwHp.hp; } if (bwLpOn) { v.bwLp.tick (x); x = v.bwLp.lp; } }
            // FLTR machine
            switch (filt)
            {
                case F_MULTI:
                {
                    v.svf.tick (x);
                    x = tmix < 0.5f ? lerp (v.svf.lp, v.svf.bp, tmix * 2.f) : lerp (v.svf.bp, v.svf.hp, tmix * 2.f - 1.f);
                    break;
                }
                case F_LP4: x = v.lad.tick (x); break;
                case F_LEGACY: v.svf.tick (fasttanh (x * 1.2f) / 1.2f); x = E[P_fG] > 0.5f ? v.svf.hp : v.svf.lp; break;
                case F_COMBM: case F_COMBP:
                {
                    const float r = (float) v.combW - combDelay; int ri = (int) std::floor (r); const float fr = r - (float) ri;
                    const float d0 = v.comb[ri & 4095], d1 = v.comb[(ri + 1) & 4095];
                    const float y = x + v.combLp.lp (d0 + (d1 - d0) * fr) * combFb;
                    v.comb[v.combW & 4095] = flushDenorm (fasttanh (y * 0.5f) * 2.f); v.combW = (v.combW + 1) & 4095;
                    x = y * 0.6f;
                    break;
                }
                case F_EQ: x = v.eq.tick (x); break;
            }
            // POST stages
            if (odPost) x = od (x);
            if (srrPost && E[P_srr] > 0) { if ((v.srrCntPost -= 1.f) <= 0) { v.srrCntPost += srrStep; v.srrHoldPost = x; } x = v.srrHoldPost; }
            if (bwPost) { if (bwHpOn) { v.bwHp.tick (x); x = v.bwHp.hp; } if (bwLpOn) { v.bwLp.tick (x); x = v.bwLp.lp; } }
            // envelopes
            v.fenv.tick (dt, fDel, fA, fD, fS, fR);
            const float ae = v.aenv.tick (dt, amode, aA, aH, holdNote, aD, decInf, aS, aR);
            v.gainZ += (gTarget - v.gainZ) * 0.004f;
            const float y = x * ae * v.gainZ;
            const float yl = y * pl, yr = y * pr;
            // declick tail of a stolen voice
            v.tailL *= 0.995f; v.tailR *= 0.995f;
            outL[i] += yl + v.tailL; outR[i] += yr + v.tailR;
            v.lastL = yl; v.lastR = yr;
            if (sD > 0) { sDel[2 * i] += yl * sD; sDel[2 * i + 1] += yr * sD; }
            if (sR > 0) { sRev[2 * i] += yl * sR; sRev[2 * i + 1] += yr * sR; }
            if (sC > 0) { sCho[2 * i] += yl * sC; sCho[2 * i + 1] += yr * sC; }
        }
    }
    v.levelAvg = v.aenv.v;
    if (! v.aenv.active()) { v.active = false; v.gate = false; }
}

} // namespace tp
