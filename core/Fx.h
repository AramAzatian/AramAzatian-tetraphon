// Tetraphon — send effects (12.2-12.4) and the master compressor (12.5). Buffers are allocated in init(), never in process().
#pragma once
#include "dsp.h"

namespace tp {

// DELAY (SEND FX page 1): tempo-relative time in 128th notes, ping-pong, width, feedback with HP/LP in the loop
struct DelayFx
{
    DelayLine l, r; float sr = 48000; float curT = -1; Svf hp[2], lp[2]; float fbL = 0, fbR = 0;
    void init (float s) { sr = s; l.init ((int) (s * 10.f)); r.init ((int) (s * 10.f)); curT = -1; }
    void clear() { l.clear(); r.clear(); fbL = fbR = 0; for (auto& f : hp) f.reset(); for (auto& f : lp) f.reset(); }
    // in: interleaved stereo send; out added into wet (interleaved)
    void process (const float* in, float* wet, int n, float bpm, float time, bool pingpong, float width, float fb, float hpf, float lpf)
    {
        const float target = clampf (time / 128.f * 4.f * 60.f / std::max (bpm, 20.f) * sr, 4.f, sr * 9.9f);
        if (curT < 0) curT = target;
        hp[0].set (filtHz (hpf), 0.707f, sr); hp[1] = hp[1]; hp[1].set (filtHz (hpf), 0.707f, sr);
        lp[0].set (filtHz (lpf), 0.707f, sr); lp[1].set (filtHz (lpf), 0.707f, sr);
        const bool hpOn = hpf > 0.5f, lpOn = lpf < 126.5f;
        const float g = fb / 127.f * 1.02f;
        const float w = width / 64.f;                 // -1..1
        for (int i = 0; i < n; ++i)
        {
            curT += (target - curT) * 0.0005f;          // glide on time changes (tape-like)
            const float inL = in[2 * i], inR = in[2 * i + 1];
            float dl = l.tapCubic (curT), dr = r.tapCubic (curT);
            float fl = dl, fr = dr;
            if (hpOn) { hp[0].tick (fl); fl = hp[0].hp; hp[1].tick (fr); fr = hp[1].hp; }
            if (lpOn) { lp[0].tick (fl); fl = lp[0].lp; lp[1].tick (fr); fr = lp[1].lp; }
            fl = softclip (fl * g); fr = softclip (fr * g);
            if (pingpong) { l.push (flushDenorm ((inL + inR) * 0.5f + fr)); r.push (flushDenorm (fl)); }
            else { l.push (flushDenorm (inL + fl)); r.push (flushDenorm (inR + fr)); }
            // stereo placement / width
            float oL, oR;
            if (pingpong) { const float a = std::fabs (w); oL = dl * (0.5f + 0.5f * a) + dr * (0.5f - 0.5f * a); oR = dr * (0.5f + 0.5f * a) + dl * (0.5f - 0.5f * a); if (w < 0) std::swap (oL, oR); }
            else { const float m = (dl + dr) * 0.5f, s = (dl - dr) * 0.5f; const float pan = w; oL = (m + s) * std::min (1.f, 1.f - pan); oR = (m - s) * std::min (1.f, 1.f + pan); }
            wet[2 * i] += oL; wet[2 * i + 1] += oR;
        }
    }
};

// REVERB (SEND FX page 2): 8-line feedback delay network with pre-delay, decay, high-shelf damping and input HP/LP
struct ReverbFx
{
    static constexpr int NL = 8;
    DelayLine line[NL], pre; float sr = 48000; Biquad shelf[NL]; Svf inHp, inLp; float len[NL]; float lfoPh = 0;
    DelayLine ap[4]; float apLen[4];
    void init (float s)
    {
        sr = s; const float base[NL] = {1123, 1301, 1447, 1621, 1789, 1951, 2111, 2309};
        for (int i = 0; i < NL; ++i) { len[i] = base[i] * s / 44100.f; line[i].init ((int) (len[i] * 1.2f) + 64); }
        const float apb[4] = {142, 379, 107, 277};
        for (int i = 0; i < 4; ++i) { apLen[i] = apb[i] * s / 44100.f; ap[i].init ((int) apLen[i] + 8); }
        pre.init ((int) (s * 0.6f));
    }
    void clear() { for (auto& d : line) d.clear(); for (auto& a : ap) a.clear(); pre.clear(); for (auto& b : shelf) b.reset(); inHp.reset(); inLp.reset(); }
    void process (const float* in, float* wet, int n, float preV, float dec, float freq, float gain, float hpf, float lpf)
    {
        const float pd = std::max (1.f, preV / 127.f * 0.5f * sr);
        const float t60 = dec >= 127 ? 1e4f : 0.15f * std::pow (200.f, dec / 127.f);    // 0.15 s .. 30 s, 127 = endless
        const float shelfHz = 400.f * std::pow (40.f, freq / 127.f), shelfDb = -(1.f - gain / 127.f) * 18.f;
        for (int i = 0; i < NL; ++i) shelf[i].highShelf (shelfHz, shelfDb, sr);
        inHp.set (filtHz (hpf), 0.707f, sr); inLp.set (filtHz (lpf), 0.707f, sr);
        float g[NL]; for (int i = 0; i < NL; ++i) g[i] = std::pow (10.f, -3.f * len[i] / sr / t60);
        for (int s = 0; s < n; ++s)
        {
            float x = (in[2 * s] + in[2 * s + 1]) * 0.5f;
            if (hpf > 0.5f) { inHp.tick (x); x = inHp.hp; }
            if (lpf < 126.5f) { inLp.tick (x); x = inLp.lp; }
            pre.push (x); x = pre.tap (pd);
            // input diffusion
            for (int a = 0; a < 4; ++a) { const float d = ap[a].tap (apLen[a]); const float y = -0.6f * x + d; ap[a].push (flushDenorm (x + 0.6f * y)); x = y; }
            lfoPh += 0.7f / sr; if (lfoPh > 1) lfoPh -= 1;
            float o[NL];
            for (int i = 0; i < NL; ++i)
            {
                const float mod = (i & 1 ? 1.f : -1.f) * std::sin (TAU * (lfoPh + (float) i * 0.13f)) * 6.f;
                o[i] = shelf[i].tick (line[i].tap (len[i] + mod)) * g[i];
            }
            // Householder mix
            float sum = 0; for (float v : o) sum += v; sum *= 2.f / NL;
            for (int i = 0; i < NL; ++i) line[i].push (flushDenorm (o[i] - sum + x * 0.35f));
            const float L = o[0] + o[2] + o[4] + o[6], R = o[1] + o[3] + o[5] + o[7];
            wet[2 * s] += L * 0.4f; wet[2 * s + 1] += R * 0.4f;
        }
    }
};

// CHORUS (SEND FX page 3)
struct ChorusFx
{
    DelayLine l, r; float sr = 48000, ph = 0; Svf hpL, hpR;
    void init (float s) { sr = s; l.init ((int) (s * 0.08f)); r.init ((int) (s * 0.08f)); }
    void clear() { l.clear(); r.clear(); hpL.reset(); hpR.reset(); }
    void process (const float* in, float* wet, int n, float depth, float speed, float hpf, float width)
    {
        const float hz = 0.05f * std::pow (160.f, speed / 127.f);
        const float dms = depth / 127.f * 6.f, base = 0.009f * sr;
        hpL.set (filtHz (hpf), 0.707f, sr); hpR.set (filtHz (hpf), 0.707f, sr);
        const float w = width / 127.f;
        for (int i = 0; i < n; ++i)
        {
            float a = in[2 * i], b = in[2 * i + 1];
            if (hpf > 0.5f) { hpL.tick (a); a = hpL.hp; hpR.tick (b); b = hpR.hp; }
            l.push (a); r.push (b);
            ph += hz / sr; if (ph >= 1) ph -= 1;
            const float m1 = std::sin (TAU * ph), m2 = std::sin (TAU * (ph + 0.33f)), m3 = std::sin (TAU * (ph + 0.66f));
            const float d = dms * 0.001f * sr;
            const float oL = (l.tapCubic (base + d * m1) + l.tapCubic (base * 1.3f + d * m3)) * 0.5f;
            const float oR = (r.tapCubic (base + d * m2) + r.tapCubic (base * 1.3f - d * m1)) * 0.5f;
            const float mid = (oL + oR) * 0.5f, side = (oL - oR) * 0.5f * w * 1.4f;
            wet[2 * i] += mid + side; wet[2 * i + 1] += mid - side;
        }
    }
};

// Master compressor (12.5) with sidechain filter and dry/wet
struct Compressor
{
    float sr = 48000, env = 0, gr = 0, rel2 = 0; Svf scf; float lastGrDb = 0;
    void init (float s) { sr = s; env = 0; }
    // L/R processed in place; sc = mono sidechain
    void process (float* L, float* R, const float* sc, int n, float thr, float atkMs, float relS, float makeupDb, float ratio, float scFilt, float mix)
    {
        const float thrDb = -(1.f - thr / 127.f) * 48.f;
        const bool autoRel = relS < 0;
        const float aC = std::exp (-1.f / (std::max (atkMs, 0.01f) * 0.001f * sr));
        const float sf = std::fabs (scFilt) / 64.f;
        if (scFilt < -0.5f) scf.set (filtHz (127.f - sf * 110.f), 0.707f, sr);
        else if (scFilt > 0.5f) scf.set (filtHz (sf * 110.f), 0.707f, sr);
        const float mk = dbToGain (makeupDb), wet = mix / 127.f;
        float maxGr = 0;
        for (int i = 0; i < n; ++i)
        {
            float s = sc[i];
            if (scFilt < -0.5f) { scf.tick (s); s = scf.lp; } else if (scFilt > 0.5f) { scf.tick (s); s = scf.hp; }
            const float lv = std::fabs (s);
            const float rl = autoRel ? (relS < -1.5f ? 0.15f + rel2 * 1.5f : 0.08f + rel2 * 0.8f) : relS;
            const float rC = std::exp (-1.f / (std::max (rl, 0.01f) * sr));
            env = lv > env ? aC * env + (1 - aC) * lv : rC * env + (1 - rC) * lv;
            const float eDb = gainToDb (env);
            const float over = eDb - thrDb;
            const float grDb = over > 0 ? over * (1.f - 1.f / ratio) : 0.f;
            rel2 += (std::min (1.f, grDb / 12.f) - rel2) * 0.0002f;
            maxGr = std::max (maxGr, grDb);
            const float g = dbToGain (-grDb) * mk;
            L[i] = L[i] * (1 - wet) + L[i] * g * wet;
            R[i] = R[i] * (1 - wet) + R[i] * g * wet;
        }
        lastGrDb = maxGr;
    }
};

} // namespace tp
