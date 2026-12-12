// Tetraphon — DSP building blocks (original code). Header-only, no allocation after construction.
#pragma once
#include <cmath>
#include <cstdint>
#include <cstring>
#include <algorithm>
#include <vector>

namespace tp {

constexpr float PI = 3.14159265358979f, TAU = 6.28318530717959f;
inline float clampf (float x, float a, float b) { return x < a ? a : (x > b ? b : x); }
inline float lerp (float a, float b, float t) { return a + (b - a) * t; }
inline float dbToGain (float db) { return std::pow (10.0f, db * 0.05f); }
inline float gainToDb (float g) { return 20.0f * std::log10 (std::max (g, 1e-9f)); }
// soft clipper: tanh-like rational, exact 1 at |x|>=3
inline float softclip (float x) { if (x > 3.f) return 1.f; if (x < -3.f) return -1.f; const float x2 = x * x; return x * (27.f + x2) / (27.f + 9.f * x2); }
inline float fasttanh (float x) { return softclip (x); }
inline float noteHz (float note, float tuneHz = 440.f) { return tuneHz * std::exp2 ((note - 69.f) * (1.f / 12.f)); }
inline float flushDenorm (float x) { return std::fabs (x) < 1e-20f ? 0.f : x; }

struct Rng
{
    uint32_t s = 0x9e3779b9u;
    explicit Rng (uint32_t seed = 0x9e3779b9u) : s (seed ? seed : 1u) {}
    inline uint32_t next() { s ^= s << 13; s ^= s >> 17; s ^= s << 5; return s; }
    inline float uni() { return (float) (next() >> 8) * (1.0f / 16777216.0f); }   // [0,1)
    inline float bi() { return uni() * 2.f - 1.f; }                                 // [-1,1)
};

// ---- parameter curves (0..127 hardware-style values to physical units) ----
inline float envTime (float v) { return 0.0008f * std::pow (25000.0f, clampf (v, 0.f, 127.f) / 127.f); }   // 0.8 ms .. 20 s
inline float filtHz (float v) { return 16.0f * std::pow (1250.0f, clampf (v, -40.f, 160.f) / 127.f); }     // 16 Hz .. 20 kHz at 0..127
inline float levelGain (float v) { const float x = std::max (0.f, v) / 100.f; return x * x; }              // 100 = unity

// ---- small real FFT (radix-2), used once to build band-limited wavetables ----
inline void fftInPlace (std::vector<float>& re, std::vector<float>& im, bool inverse)
{
    const size_t n = re.size();
    for (size_t i = 1, j = 0; i < n; ++i)
    {
        size_t bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) { std::swap (re[i], re[j]); std::swap (im[i], im[j]); }
    }
    for (size_t len = 2; len <= n; len <<= 1)
    {
        const double ang = 2.0 * 3.14159265358979323846 / (double) len * (inverse ? 1 : -1);
        const double wr = std::cos (ang), wi = std::sin (ang);
        for (size_t i = 0; i < n; i += len)
        {
            double cr = 1, ci = 0;
            for (size_t j = 0; j < len / 2; ++j)
            {
                const float ur = re[i + j], ui = im[i + j];
                const float vr = (float) (re[i + j + len / 2] * cr - im[i + j + len / 2] * ci);
                const float vi = (float) (re[i + j + len / 2] * ci + im[i + j + len / 2] * cr);
                re[i + j] = ur + vr; im[i + j] = ui + vi;
                re[i + j + len / 2] = ur - vr; im[i + j + len / 2] = ui - vi;
                const double nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
            }
        }
    }
}

// ---- mip-mapped band-limited single-cycle wavetable ----
struct WaveTable
{
    static constexpr int N = 2048, LV = 11;          // level l holds harmonics up to 1024 >> l
    float d[LV][N + 1];
    // amp[h], phase[h] for harmonics h = 1..H (index 0 unused)
    void build (const std::vector<float>& amp, const std::vector<float>& ph)
    {
        const int H = (int) amp.size() - 1;
        float peak = 0;
        for (int l = 0; l < LV; ++l)
        {
            const int maxH = std::min (H, std::max (1, 1024 >> l));
            std::vector<float> re (N, 0.f), im (N, 0.f);
            for (int h = 1; h <= maxH && h < N / 2; ++h)
            {
                const float a = amp[(size_t) h], p = h < (int) ph.size() ? ph[(size_t) h] : 0.f;
                // sin(2*pi*h*t + p): spectrum bin h gets -i/2 * e^{ip}
                re[(size_t) h] = 0.5f * a * std::sin (p);  im[(size_t) h] = -0.5f * a * std::cos (p);
                re[(size_t) (N - h)] = re[(size_t) h];      im[(size_t) (N - h)] = -im[(size_t) h];
            }
            fftInPlace (re, im, true);
            for (int i = 0; i < N; ++i) { d[l][i] = re[(size_t) i]; if (l == 0) peak = std::max (peak, std::fabs (re[(size_t) i])); }
        }
        const float g = peak > 1e-6f ? 1.0f / peak : 1.f;
        for (int l = 0; l < LV; ++l) { for (int i = 0; i < N; ++i) d[l][i] *= g; d[l][N] = d[l][0]; }
    }
    static inline int levelFor (float hz, float sr)
    {
        const float maxH = 0.5f * sr / std::max (hz, 1.f);       // highest harmonic allowed
        int l = 0; while (l < LV - 1 && (float) (1024 >> l) > maxH) ++l;
        return l;
    }
    inline float read (double phase, int l) const
    {
        const double x = (phase - std::floor (phase)) * N;
        const int i = (int) x; const float f = (float) (x - i);
        const float* t = d[l];
        return t[i] + (t[i + 1] - t[i]) * f;
    }
};

// ---- envelopes ----
// ADSR with delay; times in seconds; used by filter envelopes and ADSR amp mode
struct Adsr
{
    enum St { Off, Delay, Att, Dec, Sus, Rel } st = Off;
    float v = 0, t = 0;
    void gateOn (bool reset) { if (reset) v = 0; st = Delay; t = 0; }
    void gateOff() { if (st != Off) st = Rel; }
    inline float tick (float dt, float del, float atk, float dec, float sus, float rel)
    {
        switch (st)
        {
            case Off: break;
            case Delay: t += dt; if (t >= del) st = Att; break;
            case Att: v += dt / std::max (atk, 1e-4f); if (v >= 1.f) { v = 1.f; st = Dec; } break;
            case Dec: v = sus + (v - sus) * std::exp (-dt * 4.6f / std::max (dec, 1e-4f)); if (std::fabs (v - sus) < 1e-4f) { v = sus; st = Sus; } break;
            case Sus: v = sus; break;
            case Rel: v *= std::exp (-dt * 4.6f / std::max (rel, 1e-4f)); if (v < 1e-5f) { v = 0; st = Off; } break;
        }
        return v;
    }
};

// Amplitude envelope: AHD (fixed hold or NOTE) or ADSR (manual 11.7)
struct AmpEnv
{
    enum St { Off, Att, Hold, Dec, Sus, Rel, Fast } st = Off;
    float v = 0, t = 0; bool gate = false;
    void on (bool reset) { if (reset) v = 0; st = Att; t = 0; gate = true; }
    void off() { gate = false; }
    void kill() { st = Fast; }
    bool active() const { return st != Off; }
    // mode 0 AHD / 1 ADSR. holdNote: hold lasts until note off. decInf: AHD decay never ends.
    inline float tick (float dt, int mode, float atk, float hold, bool holdNote, float dec, bool decInf, float sus, float rel)
    {
        switch (st)
        {
            case Off: return 0;
            case Fast: v *= std::exp (-dt * 4.6f / 0.004f); if (v < 1e-5f) { v = 0; st = Off; } return v;
            case Att: v += dt / std::max (atk, 3e-4f); if (v >= 1.f) { v = 1.f; st = mode == 0 ? Hold : Dec; t = 0; } break;
            case Hold:
                t += dt;
                if (holdNote ? ! gate : t >= hold) st = Dec;
                break;
            case Dec:
                if (mode == 0) { if (! decInf) { v *= std::exp (-dt * 6.9f / std::max (dec, 1e-4f)); if (v < 1e-5f) { v = 0; st = Off; } } }
                else
                {
                    v = sus + (v - sus) * std::exp (-dt * 4.6f / std::max (dec, 1e-4f));
                    if (! gate) st = Rel;
                }
                break;
            case Sus: v = sus; if (! gate) st = Rel; break;
            case Rel: v *= std::exp (-dt * 4.6f / std::max (rel, 1e-4f)); if (v < 1e-5f) { v = 0; st = Off; } break;
        }
        if (mode == 1 && ! gate && (st == Att || st == Dec || st == Sus)) st = Rel;
        return v;
    }
};

// FM operator envelope (appendix B.5): delay, attack, decay to END level; trigged (ADE) or gated (ASDE)
struct OpEnv
{
    enum St { Off, Delay, Att, Sus, Dec, End } st = Off;
    float v = 0, t = 0; bool gate = false;
    void on (bool reset) { if (reset) v = 0; st = Delay; t = 0; gate = true; }
    void off() { gate = false; }
    inline float tick (float dt, float del, float atk, float dec, float end, bool trigged)
    {
        switch (st)
        {
            case Off: return 0;
            case Delay: t += dt; if (t >= del) st = Att; break;
            case Att: v += dt / std::max (atk, 3e-4f); if (v >= 1.f) { v = 1.f; st = trigged ? Dec : Sus; } break;
            case Sus: v = 1.f; if (trigged || ! gate) st = Dec; break;
            case Dec: v = end + (v - end) * std::exp (-dt * 5.f / std::max (dec, 1e-4f)); if (std::fabs (v - end) < 1e-4f) { v = end; st = End; } break;
            case End: v = end; break;
        }
        return v;
    }
};

// simple attack/hold/decay for noise and drum parts; hold < 0 = until note off; decay < 0 = infinite
struct AhdEnv
{
    enum St { Off, Att, Hold, Dec } st = Off;
    float v = 0, t = 0; bool gate = false;
    void on() { v = 0; st = Att; t = 0; gate = true; }
    void off() { gate = false; }
    inline float tick (float dt, float atk, float hold, float dec)
    {
        switch (st)
        {
            case Off: return 0;
            case Att: v += dt / std::max (atk, 2e-4f); if (v >= 1.f) { v = 1.f; st = Hold; t = 0; } break;
            case Hold: t += dt; if (hold < 0 ? ! gate : t >= hold) st = Dec; break;
            case Dec: if (dec >= 0) { v *= std::exp (-dt * 6.9f / std::max (dec, 1e-4f)); if (v < 1e-5f) { v = 0; st = Off; } } break;
        }
        return v;
    }
};

// ---- filters ----
// TPT state-variable filter (2-pole)
struct Svf
{
    float s1 = 0, s2 = 0, g = 0, k = 1, a1 = 0, a2 = 0, a3 = 0;
    float lp = 0, bp = 0, hp = 0;
    void reset() { s1 = s2 = 0; }
    inline void set (float hz, float q, float sr)
    {
        g = std::tan (PI * clampf (hz, 5.f, sr * 0.49f) / sr);
        k = 1.0f / std::max (q, 0.05f);
        a1 = 1.0f / (1.0f + g * (g + k)); a2 = g * a1; a3 = g * a2;
    }
    inline void tick (float x)
    {
        const float v3 = x - s2, v1 = a1 * s1 + a2 * v3, v2 = s2 + a2 * s1 + a3 * v3;
        s1 = 2.f * v1 - s1; s2 = 2.f * v2 - s2;
        lp = v2; bp = v1; hp = x - k * v1 - v2;
    }
};

// 4-pole ladder low-pass (zero-delay feedback, tanh at the input), 24 dB/oct
struct Ladder
{
    float s[4] = {0, 0, 0, 0}, G = 0, g = 0, res = 0;
    void reset() { for (auto& x : s) x = 0; }
    inline void set (float hz, float r, float sr)
    {
        g = std::tan (PI * clampf (hz, 5.f, sr * 0.45f) / sr);
        G = g / (1.f + g); res = r;
    }
    inline float tick (float x)
    {
        const float G2 = G * G, G4 = G2 * G2;
        const float S = s[0] * G2 * G / (1.f + g) + s[1] * G2 / (1.f + g) + s[2] * G / (1.f + g) + s[3] / (1.f + g);
        const float k = res * 4.0f;
        float u = (x - k * S) / (1.f + k * G4);
        u = fasttanh (u);
        float y = u;
        for (int i = 0; i < 4; ++i) { const float v = (y - s[i]) * G; const float o = v + s[i]; s[i] = o + v; y = o; }
        return y * (1.f + res * 1.5f);
    }
};

// one-pole low/high pass
struct OnePole
{
    float z = 0, a = 0;
    inline void set (float hz, float sr) { a = 1.f - std::exp (-TAU * clampf (hz, 1.f, sr * 0.49f) / sr); }
    inline float lp (float x) { z += a * (x - z); return z; }
    inline float hp (float x) { z += a * (x - z); return x - z; }
};

// RBJ biquad (peaking EQ / shelving)
struct Biquad
{
    float b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0, z1 = 0, z2 = 0;
    void reset() { z1 = z2 = 0; }
    void peak (float hz, float q, float db, float sr)
    {
        const float A = std::pow (10.f, db / 40.f), w = TAU * clampf (hz, 10.f, sr * 0.48f) / sr, al = std::sin (w) / (2.f * std::max (q, 0.05f)), c = std::cos (w);
        const float a0 = 1 + al / A;
        b0 = (1 + al * A) / a0; b1 = -2 * c / a0; b2 = (1 - al * A) / a0; a1 = -2 * c / a0; a2 = (1 - al / A) / a0;
    }
    void highShelf (float hz, float db, float sr)
    {
        const float A = std::pow (10.f, db / 40.f), w = TAU * clampf (hz, 10.f, sr * 0.48f) / sr, c = std::cos (w), s = std::sin (w);
        const float al = s / 2.f * std::sqrt (2.f), sq = 2.f * std::sqrt (A) * al;
        const float a0 = (A + 1) - (A - 1) * c + sq;
        b0 = A * ((A + 1) + (A - 1) * c + sq) / a0; b1 = -2 * A * ((A - 1) + (A + 1) * c) / a0; b2 = A * ((A + 1) + (A - 1) * c - sq) / a0;
        a1 = 2 * ((A - 1) - (A + 1) * c) / a0; a2 = ((A + 1) - (A - 1) * c - sq) / a0;
    }
    inline float tick (float x) { const float y = b0 * x + z1; z1 = b1 * x - a1 * y + z2; z2 = b2 * x - a2 * y; return y; }
};

// fractional delay line with fixed capacity
struct DelayLine
{
    std::vector<float> b; int w = 0, mask = 0;
    void init (int minLen) { int n = 1; while (n < minLen + 4) n <<= 1; b.assign ((size_t) n, 0.f); mask = n - 1; w = 0; }
    void clear() { std::fill (b.begin(), b.end(), 0.f); }
    inline void push (float x) { b[(size_t) w] = x; w = (w + 1) & mask; }
    inline float tap (float d) const   // d samples back (>= 1)
    {
        const float r = (float) w - std::max (1.f, d);
        int i = (int) std::floor (r); const float f = r - (float) i;
        const float a = b[(size_t) (i & mask)], c = b[(size_t) ((i + 1) & mask)];
        return a + (c - a) * f;
    }
    inline float tapCubic (float d) const
    {
        const float r = (float) w - std::max (2.f, d);
        int i = (int) std::floor (r); const float f = r - (float) i;
        const float y0 = b[(size_t) ((i - 1) & mask)], y1 = b[(size_t) (i & mask)], y2 = b[(size_t) ((i + 1) & mask)], y3 = b[(size_t) ((i + 2) & mask)];
        const float c1 = 0.5f * (y2 - y0), c2 = y0 - 2.5f * y1 + 2.f * y2 - 0.5f * y3, c3 = 0.5f * (y3 - y0) + 1.5f * (y1 - y2);
        return ((c3 * f + c2) * f + c1) * f + y1;
    }
};

} // namespace tp
