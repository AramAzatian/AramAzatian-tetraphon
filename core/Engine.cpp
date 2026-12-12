// Tetraphon — engine implementation. Original code.
#include "Engine.h"
#include <cmath>
#include <algorithm>

namespace tp {

static const float SPEED[7] = {0.125f, 0.25f, 0.5f, 0.75f, 1.f, 1.5f, 2.f};   // 1/8X .. 2X (10.11)

Engine::Engine (double s) : sr (s)
{
    delay.init ((float) sr); reverb.init ((float) sr); chorus.init ((float) sr); comp.init ((float) sr);
    G = std::make_unique<Globals>();
    std::memset (recNoteStep, -1, sizeof (recNoteStep));
}
Engine::~Engine() = default;

bool Engine::loadTables (const std::string& js)
{
    if (! T.load (js)) { warnings.push_back ("params.json could not be parsed"); return false; }
    synth = std::make_unique<Synth> (T);
    for (auto& p : pats) { p = std::make_unique<Pattern>(); T.defaultPattern (*p); }
    for (auto& s : G->pool) T.defaultSound (s, M_FMTONE, F_MULTI);
    kit = pats[0]->kit;
    T.defaultSound (preview, M_FMTONE, F_MULTI);
    curBpm = G->s.bpm;
    WaveBank::get();
    return true;
}

// ------------------------------------------------------------------------------------------------
// model updates (audio thread)
// ------------------------------------------------------------------------------------------------
void Engine::swapPattern (int i, std::unique_ptr<Pattern>& p)
{
    if (i < 0 || i >= 128 || ! p) return;
    std::swap (pats[i], p);
    if (i == cur && ! performKit) kit = pats[i]->kit;
    if (i == cur && G->s.tmode == 1 && ! hostDriven && ! (songOn && song >= 0)) curBpm = pats[i]->bpm;
}
void Engine::swapGlobals (std::unique_ptr<Globals>& g)
{
    if (! g) return;
    std::swap (G, g);
    gmute = G->gmute;
    if (G->s.tmode == 0 && ! hostDriven) curBpm = G->s.bpm;
}
void Engine::soundParam (int t, int p, float v) { if (t >= 0 && t < 16 && p >= 0 && p < NP) kit.tr[t].p[p] = v; }
void Engine::kitParam (int k, float v) { if (k >= 0 && k < NK) kit.k[k] = v; }
void Engine::trackLevel (int t, float v) { if (t >= 0 && t < 16) kit.lvl[t] = v; }
void Engine::setSound (int t, const Sound& s) { if (t >= 0 && t < 16) kit.tr[t] = s; }
void Engine::setBpm (float b) { curBpm = std::max (30.f, std::min (300.f, b)); }

// ------------------------------------------------------------------------------------------------
// events
// ------------------------------------------------------------------------------------------------
void Engine::emit (UiEvent::Type ty, int a, int b, int c, int d, int e)
{
    const int w = evW.load (std::memory_order_relaxed), nw = (w + 1) % EVN;
    if (nw == evR.load (std::memory_order_acquire)) return;          // full: drop
    evq[w] = UiEvent { ty, a, b, c, d, e };
    evW.store (nw, std::memory_order_release);
}
int Engine::popEvents (UiEvent* out, int max)
{
    int n = 0, r = evR.load (std::memory_order_relaxed);
    const int w = evW.load (std::memory_order_acquire);
    while (r != w && n < max) { out[n++] = evq[r]; r = (r + 1) % EVN; }
    evR.store (r, std::memory_order_release);
    return n;
}
void Engine::midiSend (int64_t f, uint8_t a, uint8_t b, uint8_t c, int n)
{
    if (moN >= MON || G->s.outTo == 0) return;          // OUTPUT TO: DISABLED
    MidiOut& m = moq[moN++]; m.frame = f; m.b[0] = a; m.b[1] = b; m.b[2] = c; m.n = n;
}
int Engine::takeMidi (MidiOut* out, int max)
{
    const int n = std::min (max, moN);
    for (int i = 0; i < n; ++i) out[i] = moq[i];
    for (int i = n; i < moN; ++i) moq[i - n] = moq[i];
    moN -= n; return n;
}
int Engine::activeVoiceCount() const { int n = 0; for (auto& v : voices) n += v.active ? 1 : 0; return n; }

// ------------------------------------------------------------------------------------------------
// transport
// ------------------------------------------------------------------------------------------------
double Engine::stepSamples (int spd) const
{
    const float b = std::max (20.f, curBpm * nudgeF);
    return sr * 60.0 / b / 4.0 / SPEED[std::max (0, std::min (6, spd))];
}

void Engine::restartTracks (int64_t at)
{
    const Pattern& P = *pats[cur];
    for (int t = 0; t < 16; ++t)
    {
        auto& s = ts[t];
        s.nextT = (double) at; s.step = 0; s.count = 0; s.loops = 0; s.lastCond = false; s.condEval = false;
    }
    mNextT = (double) at; mStep = 0;
    mCycleLen = P.mode == 1 ? (P.chg > 0 ? P.chg : P.len) : P.len;
}

void Engine::play()
{
    if (playing && ! paused) return;
    playing = true; paused = false; qn = 0; patLoop = 0; metroBeat = -1; metroPos = 0;
    if (songOn && song >= 0 && ! G->songs[song].rows.empty())
    {
        auto& rows = G->songs[song].rows;
        songRow = std::max (0, std::min ((int) rows.size() - 1, songRow)); songRep = 0;
        switchPattern (rows[(size_t) songRow].pat);
        emit (UiEvent::Row, song, songRow, 0);
    }
    restartTracks (now);
    clockNext = (double) now;
    if (G->s.transSend) midiSend (now, 0xFA, 0, 0, 1);
    emit (UiEvent::Play, 1);
}
void Engine::pause() { if (playing && ! paused) { paused = true; for (auto& v : voices) if (v.active && v.gate) synth->noteOff (v); qn = 0; if (G->s.transSend) midiSend (now, 0xFC, 0, 0, 1); emit (UiEvent::Play, 2); } }
void Engine::resume()
{
    if (! paused) { play(); return; }
    paused = false;
    // continue from where we paused: shift all pending step times to now
    double dmin = 1e300; for (auto& s : ts) dmin = std::min (dmin, s.nextT); dmin = std::min (dmin, mNextT);
    const double sh = (double) now - dmin;
    for (auto& s : ts) s.nextT += sh; mNextT += sh;
    if (G->s.transSend) midiSend (now, 0xFB, 0, 0, 1);
    emit (UiEvent::Play, 1);
}
void Engine::stop()
{
    const bool was = playing;
    playing = false; paused = false; qn = 0; if (fillArm) { fillArm = 0; fill = false; }
    for (auto& v : voices) if (v.active && v.gate) synth->noteOff (v);
    for (int t = 0; t < 16; ++t) { ts[t].nheld = 0; ts[t].arpRun = false; ts[t].uiStep = -1;
        for (int k = 0; k < ts[t].nMidiNotes; ++k) midiSend (now, (uint8_t) (0x80 | ts[t].midiCh), (uint8_t) ts[t].midiNote[k], 0);
        ts[t].nMidiNotes = 0; }
    if (was && G->s.transSend) midiSend (now, 0xFC, 0, 0, 1);
    if (songOn && song >= 0) { /* playhead stays on the row (10.13.3) */ }
    emit (UiEvent::Play, 0);
}
void Engine::stopHard()
{
    stop();
    for (auto& v : voices) if (v.active) v.aenv.kill();
    fxFadeCount = (int) (sr * 0.15);
    if (songOn) { songRow = 0; songRep = 0; emit (UiEvent::Row, song, 0, 0); }
}

void Engine::selectPattern (int i, bool cue)
{
    if (i < 0 || i >= 128) return;
    songOn = false; chainN = 0;
    if (playing && cue) { queued = i; emit (UiEvent::Pat, cur, queued, -1); return; }
    queued = -1;
    switchPattern (i);
    if (playing) restartTracks (now);
}
void Engine::setChain (const int* p, int n)
{
    chainN = std::max (0, std::min (64, n));
    for (int i = 0; i < chainN; ++i) chain[i] = std::max (0, std::min (127, p[i]));
    chainPos = 0; songOn = false;
    if (chainN > 0)
    {
        if (! playing) switchPattern (chain[0]);
        else queued = -1;
    }
}
void Engine::setSong (int s, bool on)
{
    songOn = on && s >= 0 && s < 16; song = on ? s : -1; chainN = 0; queued = -1;
    if (songOn) { songRow = 0; songRep = 0; songNext = -1; if (! G->songs[s].rows.empty() && ! playing) switchPattern (G->songs[s].rows[0].pat); emit (UiEvent::Row, song, 0, 0); }
}
void Engine::songLocate (int row)
{
    if (! songOn || song < 0) return;
    auto& rows = G->songs[song].rows; if (rows.empty()) return;
    songRow = std::max (0, std::min ((int) rows.size() - 1, row)); songRep = 0;
    if (! playing) switchPattern (rows[(size_t) songRow].pat); else songNext = songRow;
    emit (UiEvent::Row, song, songRow, 0);
}

void Engine::switchPattern (int i)
{
    cur = i; queued = -1; patLoop = 0;
    if (G->s.pcSend) midiSend (now, (uint8_t) (0xC0 | ((G->s.pcOutCh ? G->s.pcOutCh : G->s.autoCh) - 1)), (uint8_t) i, 0, 2);   // PRG CH SEND (13.4.1)
    if (! performKit) kit = pats[i]->kit;
    const SongRow* row = (songOn && song >= 0 && songRow < (int) G->songs[song].rows.size()) ? &G->songs[song].rows[(size_t) songRow] : nullptr;
    if (! hostDriven)
    {
        if (row && row->bpm > 0) curBpm = row->bpm;
        else if (G->s.tmode == 1) curBpm = pats[i]->bpm;
    }
    rowMuteOn = row && row->hasMute; rowMute = row ? row->mute : 0;
    pmute = pats[i]->pmute;
    emit (UiEvent::Pat, cur, -1, chainN ? chainPos : -1);
}

bool Engine::willChange() const
{
    if (queued >= 0 || chainN > 1) return true;
    if (songOn && song >= 0)
    {
        auto& rows = G->songs[song].rows; if (rows.empty()) return false;
        if (rowLoop) return false;
        const auto& r = rows[(size_t) songRow];
        return songRep + 1 >= r.rep;
    }
    return false;
}

// called at the end of a master cycle: returns the next pattern (or -1 to keep looping)
int Engine::nextChainOrSong (bool advance)
{
    if (queued >= 0) { const int q2 = queued; if (advance) queued = -1; return q2; }
    if (chainN > 0)
    {
        const int np = (chainPos + 1) % chainN;
        if (advance) chainPos = np;
        return chain[np];
    }
    if (songOn && song >= 0)
    {
        auto& rows = G->songs[song].rows; if (rows.empty()) return -1;
        if (songNext >= 0 && advance) { songRow = std::min (songNext, (int) rows.size() - 1); songNext = -1; songRep = 0; emit (UiEvent::Row, song, songRow, 0); return rows[(size_t) songRow].pat; }
        if (rowLoop) return rows[(size_t) songRow].pat;
        if (advance)
        {
            if (++songRep < rows[(size_t) songRow].rep) { emit (UiEvent::Row, song, songRow, songRep); return rows[(size_t) songRow].pat; }
            songRep = 0;
            if (++songRow >= (int) rows.size())
            {
                if (! G->songs[song].loop) { songRow = 0; emit (UiEvent::End); return -2; }
                songRow = 0;
            }
            emit (UiEvent::Row, song, songRow, 0);
            return rows[(size_t) songRow].pat;
        }
        return rows[(size_t) songRow].pat;
    }
    return -1;
}

// called at the start of each master step, before the tracks of the same instant: handles pattern end,
// chains, song rows and RESET; mStep is the index of the step that is about to play
void Engine::advanceMaster()
{
    const Pattern& P = *pats[cur];
    long endLen = P.mode == 1 ? (P.chg > 0 ? P.chg : P.len) : P.len;
    if (songOn && song >= 0 && songRow < (int) G->songs[song].rows.size() && G->songs[song].rows[(size_t) songRow].len > 0) endLen = G->songs[song].rows[(size_t) songRow].len;
    if (mStep >= endLen)
    {
        const bool switching = queued >= 0 || chainN > 0 || songOn;
        if (switching)
        {
            const int nx = nextChainOrSong (true);
            if (nx == -2) { stop(); return; }
            if (nx >= 0) { switchPattern (nx); restartTracks ((int64_t) mNextT); fillCycle(); return; }
        }
        mStep = 0; ++patLoop;
        if (P.mode == 0) for (auto& s : ts) { s.step = 0; s.loops++; }
        fillCycle();
    }
    // PER TRACK mode: RESET restarts all tracks every rst steps
    if (P.mode == 1 && P.rst > 0 && mStep > 0 && mStep % P.rst == 0) for (auto& s : ts) { s.step = 0; s.loops++; }
}

// FILL for one cycle: armed by [YES]+[PAGE], becomes active when the pattern loops and ends at the next loop
void Engine::fillCycle()
{
    if (fillArm == 1) { fill = true; fillArm = 2; emit (UiEvent::FillSt, 1); }
    else if (fillArm == 2) { fill = false; fillArm = 0; emit (UiEvent::FillSt, 0); }
}

void Engine::locate (double steps)
{
    const Pattern& P = *pats[cur];
    const long len = P.len;
    const double pos = std::fmod (std::max (0.0, steps), (double) len);
    const double nx = std::ceil (pos - 1e-6);              // next step boundary at or after pos
    const double sp = stepSamples (P.spd);
    mNextT = (double) now + (nx - pos) * sp; mStep = (long) nx;
    metroPos = nx;
    for (int t = 0; t < 16; ++t)
    {
        const auto& tr = P.tr[t];
        const int tl = P.mode == 1 ? tr.len : P.len; const int spd = P.mode == 1 ? tr.spd : P.spd;
        const double tpos = std::max (0.0, steps) * SPEED[spd] / SPEED[P.spd];
        const double tnx = std::ceil (tpos - 1e-6);
        ts[t].step = (int) ((long) tnx % tl);
        ts[t].count = (long) tnx; ts[t].loops = (int) ((long) tnx / tl);
        ts[t].nextT = (double) now + (tnx - tpos) * stepSamples (spd);
    }
}

void Engine::syncToHost (bool hp, double ppq, double hb)
{
    hostDriven = true;
    if (hb > 0) curBpm = (float) hb;
    if (hp && ! hostWasPlaying) { playing = true; paused = false; qn = 0; patLoop = 0; locate (ppq * 4.0); emit (UiEvent::Play, 1); }
    else if (! hp && hostWasPlaying) stop();
    else if (hp)
    {
        // follow host seeks / loops: compare the expected master position with ours
        const Pattern& P = *pats[cur];
        const double exp = std::fmod (ppq * 4.0, (double) P.len);
        const double sp = stepSamples (P.spd);
        double ours = (double) (mStep - 1) + 1.0 - (mNextT - (double) now) / sp;
        ours = std::fmod (ours + P.len, (double) P.len);
        double d = std::fabs (exp - ours); d = std::min (d, P.len - d);
        if (d > 0.6) { qn = 0; locate (ppq * 4.0); }
    }
    hostWasPlaying = hp;
}

// ------------------------------------------------------------------------------------------------
// trig evaluation
// ------------------------------------------------------------------------------------------------
float Engine::trigVal (const Pattern& P, int t, const Step& s, int p) const
{
    for (int i = 0; i < s.lc; ++i) if (P.locks[(size_t) (s.lo + i)].p == p) return P.locks[(size_t) (s.lo + i)].v;
    return P.tr[t].trig[p];
}

bool Engine::evalCond (int t, const Pattern& P, const Step& s, float fillV, float condV, float probV)
{
    (void) P; (void) s;
    auto& st = ts[t];
    // FILL (separate trig condition)
    const int fv = (int) fillV;
    if (fv == 1 && ! fill) return false;
    if (fv == 2 && fill) return false;
    const int ci = (int) condV;
    bool ok = true; bool evaluated = false;
    if (ci > 0 && ci < (int) T.cond.size())
    {
        const Cond& c = T.cond[(size_t) ci];
        auto nb = [&] () { const int n = t > 0 ? t - 1 : 15; return std::pair<bool, bool> (ts[n].condEval, ts[n].lastCond); };
        switch (c.type)
        {
            case Cond::Pre: ok = st.lastCond; break;
            case Cond::NotPre: ok = ! st.lastCond; break;
            case Cond::Nei: { auto [e, v] = nb(); ok = e && v; break; }
            case Cond::NotNei: { auto [e, v] = nb(); ok = ! (e && v); break; }
            case Cond::First: ok = patLoop == 0; evaluated = true; break;
            case Cond::NotFirst: ok = patLoop != 0; evaluated = true; break;
            case Cond::Last: ok = willChange(); evaluated = true; break;
            case Cond::NotLast: ok = ! willChange(); evaluated = true; break;
            case Cond::AB: { const int lp = st.loops % std::max (1, (int) c.b); ok = lp == c.a - 1; evaluated = true; break; }
            case Cond::NotAB: { const int lp = st.loops % std::max (1, (int) c.b); ok = lp != c.a - 1; evaluated = true; break; }
            default: break;
        }
    }
    if (ok && probV < 100.f)
    {
        Rng& r = voices[0].rng;
        ok = r.uni() * 100.f < probV; evaluated = true;
    }
    if (evaluated) { st.lastCond = ok; st.condEval = true; }
    return ok;
}

void Engine::push (const Ev& e)
{
    if (qn >= QN) return;
    int i = qn++;
    while (i > 0 && q[i - 1].t > e.t) { q[i] = q[i - 1]; --i; }
    q[i] = e;
}

void Engine::scheduleTrackStep (int t, const Pattern& P, int si, int64_t nominal, double stepSmp)
{
    const Step& s = P.tr[t].st[si];
    const bool euc = P.tr[t].euc.on;
    const bool isNote = euc ? P.tr[t].eucMask[si] != 0 : s.type == 1;
    const bool isLock = ! euc && s.type == 2;
    if (! isNote && ! isLock) return;
    const bool muted = ((gmute | pmute) >> t & 1) || (rowMuteOn && (rowMute >> t & 1));
    // swing: every second step is delayed (7.5.1, 51-80 %)
    double swing = 0; const float sw = P.swing;
    if ((si & 1) && sw > 50.f) swing = (2.0 * sw / 100.0 - 1.0) * stepSmp;
    const double base = (double) nominal + swing + (double) s.micro / 24.0 * stepSmp;
    const bool cond = evalCond (t, P, s, trigVal (P, t, s, P_fill), trigVal (P, t, s, P_cond), trigVal (P, t, s, P_prob));
    if (! cond || muted) return;
    Ev e; e.track = (int8_t) t; e.plock = s.plock;
    // sound locks (trig page values are resolved here)
    for (int i = 0; i < s.lc && e.nlk < 40; ++i) { const Lock& L = P.locks[(size_t) (s.lo + i)]; if (L.p >= SOUND_FIRST) e.lk[e.nlk++] = L; }
    if (trigVal (P, t, s, P_lfot) > 0.5f) e.flags |= F_LFOT;
    if (trigVal (P, t, s, P_fltt) > 0.5f) e.flags |= F_FLTT;
    if (trigVal (P, t, s, P_port) > 0.5f) e.flags |= F_PORT;
    if (isLock) { e.type = E_LOCK; e.t = (int64_t) base; push (e); return; }
    const Sound& snd = soundFor (t, s.plock);
    int trans = P.tr[t].ttrans + snd.su.oct * 12;
    if (kit.ptc >> t & 1) trans += kit.ptrans;
    const float vel = trigVal (P, t, s, P_vel), lenI = trigVal (P, t, s, P_len);
    const bool rtrg = trigVal (P, t, s, P_rtrg) > 0.5f && snd.mach != M_MIDI;
    auto one = [&] (int note, int v, float li, double at)
    {
        const float ls = T.lenSteps (li);
        Ev n = e; n.type = E_NOTE; n.t = (int64_t) at; n.note = (int8_t) std::max (0, std::min (127, note + trans)); n.vel = (uint8_t) std::max (1, std::min (127, v));
        n.lenSmp = ls < 0 ? -1.f : (float) (ls * stepSmp);
        if (! rtrg) { push (n); return; }
        // retrigs (11.3): RATE, LEN of the velocity curve, VFAD
        const float rate = T.rate[(int) std::max (0.f, std::min (15.f, trigVal (P, t, s, P_rate)))];
        const double rs = rate * 16.0 * stepSmp;
        const float rl = T.lenSteps (trigVal (P, t, s, P_rlen));
        const double span = rl < 0 ? (double) P.tr[t].len * stepSmp : rl * stepSmp;
        const float vf = trigVal (P, t, s, P_vfad);
        int k = 0;
        for (double x = 0; x < span - 1 && k < 48; x += rs, ++k)
        {
            const float fr = (float) (x / std::max (1.0, span));
            const float m = vf < 0 ? 1.f + vf / 64.f * fr : 1.f - vf / 64.f * (1.f - fr);
            Ev r = n; r.t = (int64_t) (at + x); r.vel = (uint8_t) std::max (1, std::min (127, (int) std::lround (v * m)));
            r.lenSmp = (float) std::min ((double) (n.lenSmp < 0 ? rs : n.lenSmp), rs * 0.95);
            push (r);
        }
    };
    if (s.nc > 0)
        for (int i = 0; i < s.nc; ++i) { const NoteEv& ne = P.notes[(size_t) (s.no + i)]; one (ne.n, ne.v, ne.len, base + (double) ne.t / 24.0 * stepSmp); }
    else one ((int) trigVal (P, t, s, P_note), (int) vel, lenI, base);
}

void Engine::schedule (int64_t horizon)
{
    if (! playing || paused) return;
    const Pattern* P = pats[cur].get();
    // look ahead one step so negative micro timing can land early
    for (int guard = 0; guard < 64; ++guard)
    {
        // master clock decides pattern changes; process it before tracks at the same time
        const double msp = stepSamples (P->spd);
        double tmin = mNextT; int who = -1;
        for (int t = 0; t < 16; ++t) if (ts[t].nextT < tmin) { tmin = ts[t].nextT; who = t; }
        const double lookahead = msp;     // >= 23/24 step
        if (tmin - lookahead > (double) horizon) break;
        if (who < 0)
        {
            // master step: pattern bookkeeping, then metronome (follows the beat, not the pattern length)
            advanceMaster();
            if (! playing) return;
            P = pats[cur].get();
            if (G->s.metro)
            {
                const double beatLen = 16.0 / std::max (1, G->s.sigD);          // in 16ths at 1X: quarter = 4
                const double pos16 = metroPos;
                if (std::fmod (pos16 + 1e-6, beatLen) < 1e-3 + 1e-6)
                { const int beat = (int) std::floor (pos16 / beatLen + 1e-6) % std::max (1, G->s.sigN); Ev e; e.type = 250; e.t = (int64_t) mNextT; e.note = (int8_t) beat; push (e); }
            }
            metroPos += 1.0 / SPEED[P->spd];
            emit (UiEvent::Master, (int) mStep, (int) mCycleLen, 0, 0, (int) ((int64_t) mNextT - now));
            mNextT += stepSamples (P->spd);
            ++mStep;
            continue;
        }
        auto& st = ts[who];
        const int tl = P->mode == 1 ? P->tr[who].len : P->len;
        const int spd = P->mode == 1 ? P->tr[who].spd : P->spd;
        const double sp = stepSamples (spd);
        int si = st.step;
        if (si >= tl) si = 0;
        // page loop (PAGE + TRIG 9-16): only selected pages play
        if (pageLoop && P->mode == 0)
        {
            for (int g = 0; g < 8 && ! (pageLoop >> (si / 16) & 1); ++g) { si = ((si / 16 + 1) * 16) % tl; }
        }
        scheduleTrackStep (who, *P, si, (int64_t) st.nextT, sp);
        // UI: step position (only when it changes)
        Ev pe; pe.type = 251; pe.t = (int64_t) st.nextT; pe.track = (int8_t) who; pe.note = 0; pe.lenSmp = (float) si; push (pe);
        st.nextT += sp; st.count++;
        st.step = si + 1;
        if (st.step >= tl) { st.step = 0; if (P->mode == 1) st.loops++; }
    }
}

// ------------------------------------------------------------------------------------------------
// voices
// ------------------------------------------------------------------------------------------------
const Sound& Engine::soundFor (int track, int plock) const
{
    if (track < 0) return preview;
    if (plock >= 0 && plock < 128 && G->poolUsed[(size_t) plock]) return G->pool[(size_t) plock];
    return kit.tr[track];
}

int Engine::allocVoice (int track, int note, bool allowReuse)
{
    const Pattern& P = *pats[cur];
    const int tr = std::max (0, track);
    const int locked = track >= 0 ? P.vc.locked[tr] : 0;
    // candidate set: voices locked to this track, or the unlocked pool
    bool cand[NV];
    {
        int owner[NV]; for (int v = 0; v < NV; ++v) owner[v] = -1;
        int vi = 0;
        for (int t = 0; t < 16; ++t) for (int k = 0; k < P.vc.locked[t] && vi < NV; ++k) owner[vi++] = t;
        for (int v = 0; v < NV; ++v) cand[v] = locked > 0 ? owner[v] == tr : owner[v] < 0;
        bool any = false; for (bool c : cand) any |= c;
        if (! any) for (auto& c : cand) c = true;
    }
    // REUSE: same note on the same track takes its own voice
    if (P.vc.reuse && allowReuse)
        for (int v = 0; v < NV; ++v) if (cand[v] && voices[v].active && voices[v].track == track && voices[v].note == note) return v;
    for (int v = 0; v < NV; ++v) if (cand[v] && ! voices[v].active) return v;
    // steal: released voices first, then by rule (CYCLE, TRACK, LO, HI)
    int best = -1; float bestScore = -1e30f;
    for (int v = 0; v < NV; ++v)
    {
        if (! cand[v]) continue;
        const Voice& V = voices[v];
        float sc = V.released ? 1e6f : 0.f;
        switch (P.vc.steal)
        {
            case 0: sc += (float) (ageCounter - V.age); break;                       // oldest first
            case 1: sc += (float) V.track * 1000.f + (float) (ageCounter - V.age) * 1e-3f; break;   // highest track number first
            case 2: sc += (float) (127 - V.note) * 100.f; break;                      // lowest note first
            case 3: sc += (float) V.note * 100.f; break;                              // highest note first
        }
        if (P.vc.steal == 1 && ! V.released && V.track < track) sc -= 1e7f;          // never steal from a higher-priority track
        if (sc > bestScore) { bestScore = sc; best = v; }
    }
    if (best >= 0 && bestScore < -1e6f) return -1;
    return best;
}

void Engine::startVoice (int vi, int track, int note, int vel, const Lock* lk, int nlk, int plock, uint8_t flags, uint32_t serial, bool legato)
{
    Voice& v = voices[vi];
    const Sound& snd = soundFor (track, plock);
    if (v.active && ! legato && v.track != track) { v.tailL += v.lastL; v.tailR += v.lastR; }    // stolen: declick
    else if (v.active && ! legato) { v.tailL += v.lastL; v.tailR += v.lastR; }
    const bool wasActive = v.active;
    v.track = track; v.poolSlot = plock;
    v.nlk = 0; for (int i = 0; i < nlk && i < 48; ++i) v.lk[v.nlk++] = lk[i];
    v.trigVel = (float) vel; v.keyNote = (float) note;
    v.fltTrig = (flags & F_FLTT) != 0; v.lfoTrig = (flags & F_LFOT) != 0;
    v.age = ++ageCounter; voiceSerial[vi] = serial;
    // portamento (TRIG PAGE 2 + SETUP > PORTAMENTO)
    const Pattern& P = *pats[cur];
    float ptim = track >= 0 ? P.tr[track].trig[P_ptim] : 0.f;
    for (int i = 0; i < nlk; ++i) if (lk[i].p == P_ptim) ptim = lk[i].v;
    const bool port = (flags & F_PORT) != 0;
    const float target = (float) note;
    float from = target;
    if (port && track >= 0)
    {
        const int ty = snd.su.ptype;
        if (ty == 1 && wasActive) from = v.pitch;
        else if (ty == 0 && ts[track].lastPitch >= 0) from = ts[track].lastPitch;
        else if (ty == 2 && ts[track].nkeys > 1 && ts[track].lastPitch >= 0) from = ts[track].lastPitch;
        from = target + (from - target) * (float) snd.su.pamt / 100.f;
    }
    v.note = note; v.pitchTarget = target;
    if (port && std::fabs (from - target) > 0.001f)
    {
        const float tsec = envTime (ptim) * 0.5f;
        v.pitch = from; v.gliding = true;
        v.glideRate = snd.su.pslope == 0 ? 12.f / std::max (tsec, 1e-3f) : std::fabs (target - from) / std::max (tsec, 1e-3f);
    }
    else { v.pitch = target; v.gliding = false; }
    if (track >= 0) ts[track].lastPitch = target;
    VoiceCtx c; c.sr = (float) sr; c.dt = 1.f / (float) sr; c.snd = &snd; c.trackLfo = track >= 0 ? ts[track].lfoOut : nullptr;
    synth->noteOn (v, c, ! legato, legato);
}

void Engine::triggerNote (int track, int note, int vel, double lenSmp, const Lock* lk, int nlk, int plock, uint8_t flags, uint32_t serial, bool layered)
{
    const Pattern& P = *pats[cur];
    const Sound& snd = soundFor (track, plock);
    if (track >= 0)
    {
        // choke (9.6.1 TRACK LAYERING)
        if (kit.choke[track]) for (auto& v : voices) if (v.active && v.track >= 0 && (kit.choke[track] >> v.track & 1)) v.aenv.kill();
        emit (UiEvent::Hit, track, note, vel);
        if (liveRec && ! layered) {}
    }
    if (snd.mach == M_MIDI && track >= 0)
    {
        auto& st = ts[track];
        const int ch = (int) snd.p[P_s0];
        midiTrackOut (track, snd, lk, nlk, now, true);
        if (ch >= 1 && ch <= 16)
        {
            st.midiCh = ch - 1;
            midiSend (now, (uint8_t) (0x90 | (ch - 1)), (uint8_t) note, (uint8_t) vel);
            Ev off; off.type = E_MIDIOFF; off.track = (int8_t) track; off.note = (int8_t) note; off.vel = (uint8_t) (ch - 1);
            off.t = now + (int64_t) (lenSmp < 0 ? sr * 30 : std::max (1.0, lenSmp)); push (off);
        }
        return;
    }
    // unison (10.7)
    const bool uni = track >= 0 && P.vc.uni[track];
    const int uAmt = uni ? std::max (2, std::min (8, P.vc.uniAmt[track] > 0 ? P.vc.uniAmt[track] : 2)) : 1;
    const float spread = uni ? P.vc.uniSpread[track] / 127.f : 0.f;
    const int play = snd.su.play;
    const bool mono = track >= 0 && (play == 2 || play == 3);
    for (int u = 0; u < uAmt; ++u)
    {
        int vi = -1; bool legato = false;
        if (mono)
        {
            // MONO / MONO LEG.: the track keeps one voice (per unison layer)
            for (int k = 0; k < NV; ++k) if (voices[k].active && voices[k].track == track && voices[k].uniIdx == u && ! voices[k].released) { vi = k; break; }
            if (vi >= 0 && play == 3 && voices[vi].gate) legato = true;
            if (vi < 0) vi = allocVoice (track, note, u == 0);
        }
        else vi = allocVoice (track, note, u == 0);
        if (vi < 0) continue;
        Voice& v = voices[vi];
        v.uniIdx = u;
        const float pos = uAmt > 1 ? (float) u / (float) (uAmt - 1) * 2.f - 1.f : 0.f;
        v.uniDetune = pos * spread * 0.35f; v.uniPan = pos * spread;
        startVoice (vi, track, note, vel, lk, nlk, plock, flags, serial, legato);
        voiceTrack[vi] = track;
        v.offAt = lenSmp < 0 ? -1 : now + (int64_t) std::max (1.0, lenSmp);
    }
    // track layering: same note on the layered tracks (no cascading)
    if (track >= 0 && ! layered && kit.layer[track])
        for (int t2 = 0; t2 < 16; ++t2) if (t2 != track && (kit.layer[track] >> t2 & 1)) triggerNote (t2, note, vel, lenSmp, nullptr, 0, -1, (uint8_t) (flags | F_LAYER), serial, true);
}

void Engine::noteOffSerial (int track, uint32_t serial)
{
    for (int v = 0; v < NV; ++v) if (voices[v].active && voices[v].gate && voiceSerial[v] == serial && (track < 0 || voices[v].track == track || true)) { synth->noteOff (voices[v]); voices[v].offAt = -1; }
}

void Engine::dispatch (const Ev& e)
{
    switch (e.type)
    {
        case E_NOTE:
        {
            const Sound& snd = soundFor (e.track, e.plock);
            if (snd.arp.mode > 0 && snd.mach != M_MIDI && ! (e.flags & F_NOARP))
            {
                // arpeggiator: the note is held for its length and fed to the arp clock
                auto& st = ts[e.track];
                if (st.nheld < 16) { st.held[st.nheld++] = { e.note, e.vel, e.lenSmp < 0 ? INT64_MAX : now + (int64_t) e.lenSmp, 0 }; }
                if (! st.arpRun) { st.arpRun = true; st.arpNext = (double) now; st.arpStep = 0; st.arpOct = 0; st.arpIdx = 0; }
                emit (UiEvent::Hit, e.track, e.note, e.vel);
                return;
            }
            const uint32_t s = serialCounter++;
            triggerNote (e.track, e.note, e.vel, e.lenSmp, e.lk, e.nlk, e.plock, e.flags, s, false);
            break;
        }
        case E_LOCK:
            // lock trig: parameter locks for the voices of the track that are still sounding
            for (auto& v : voices)
                if (v.active && v.track == e.track)
                {
                    v.nlk = 0; for (int i = 0; i < e.nlk && i < 48; ++i) v.lk[v.nlk++] = e.lk[i];
                    if (e.flags & F_FLTT) v.fenv.gateOn (true);
                    if (e.flags & F_LFOT) for (auto& L : v.lfo) { L.ph = 0; L.run = true; L.fadeT = 0; }
                }
            if (soundFor (e.track, -1).mach == M_MIDI) midiTrackOut (e.track, soundFor (e.track, -1), e.lk, e.nlk, now, true);
            break;
        case E_MIDIOFF: midiSend (now, (uint8_t) (0x80 | e.vel), (uint8_t) e.note, 0); break;
        case 250:   // metronome click
            clickEnv = G->s.metroVol / 127.f; clickHz = e.note == 0 ? 2000.f : 1200.f; clickPh = 0;
            emit (UiEvent::Beat, e.note);
            break;
        case 251:
            if (ts[e.track].uiStep != (int) e.lenSmp) { ts[e.track].uiStep = (int) e.lenSmp; emit (UiEvent::Step, e.track, (int) e.lenSmp); }
            break;
        default: break;
    }
}

// arpeggiator clock (9.7)
void Engine::arpTick (int t, int64_t until)
{
    auto& st = ts[t];
    if (! st.arpRun) return;
    const Sound& snd = kit.tr[t];
    const Arp& A = snd.arp;
    const Pattern& P = *pats[cur];
    const double sp = stepSamples (P.mode == 1 ? P.tr[t].spd : P.spd);
    // drop expired held notes
    int w = 0; for (int i = 0; i < st.nheld; ++i) if (st.held[i].off > now) st.held[w++] = st.held[i]; st.nheld = w;
    if (st.nheld == 0 || A.mode == 0) { st.arpRun = false; return; }
    const double rs = T.rate[std::max (0, std::min (15, A.spd))] * 16.0 * sp;
    while (st.arpNext < (double) until)
    {
        if (st.arpNext >= (double) now)
        {
            // build the note order
            int ord[16]; int n = st.nheld;
            for (int i = 0; i < n; ++i) ord[i] = i;
            if (A.mode == 2 || A.mode == 3 || A.mode == 4) std::sort (ord, ord + n, [&] (int a, int b) { return st.held[a].note < st.held[b].note; });
            int seqLen = n; int idx = st.arpIdx;
            if (A.mode == 4 && n > 1) seqLen = 2 * n - 2;
            int k = idx % std::max (1, seqLen);
            int pick = A.mode == 3 ? ord[n - 1 - k] : (A.mode == 4 && k >= n) ? ord[2 * n - 2 - k] : ord[k % n];
            const int s = st.arpStep % std::max (1, A.len);
            if (! A.mute[s])
            {
                const int note = st.held[pick].note + A.ofs[s] + 12 * st.arpOct;
                const float ls = T.lenSteps ((float) A.nlen);
                const uint32_t ser = serialCounter++;
                const int64_t save = now; now = (int64_t) st.arpNext;
                triggerNote (t, std::max (0, std::min (127, note)), st.held[pick].vel, ls < 0 ? -1.0 : ls * sp, nullptr, 0, -1, F_LFOT | F_FLTT, ser, false);
                now = save;
            }
            st.arpStep++;
            if (++st.arpIdx >= seqLen) { st.arpIdx = 0; st.arpOct = (st.arpOct + 1) % std::max (1, A.rng); }
        }
        st.arpNext += rs;
    }
}

void Engine::liveRetrigTick (int t, int64_t until)
{
    auto& st = ts[t];
    const double rs = std::max (16.0, T.rate[st.lrRate] * 16.0 * stepSamples (pats[cur]->spd));
    while (st.lrNote >= 0 && st.lrNext < (double) until)
    {
        const int64_t save = now; now = std::max (now, (int64_t) st.lrNext);
        const uint32_t s = 0x80000000u | (uint32_t) ((t + 1) << 8) | (uint32_t) st.lrNote;
        noteOffSerial (t, s);
        triggerNote (t, st.lrNote, st.lrVel, rs * 0.9, nullptr, 0, st.lrPool, F_LFOT | F_FLTT, s, false);
        now = save;
        st.lrNext += rs;
    }
}

// MIDI track output (A.2.5): CC values, bank/program, pitch bend, aftertouch, mod wheel, breath
void Engine::midiTrackOut (int t, const Sound& s, const Lock* lk, int nlk, int64_t frame, bool onTrig)
{
    auto& st = ts[t];
    const int ch = (int) s.p[P_s0];
    if (ch < 1 || ch > 16) return;
    const uint8_t c = (uint8_t) (ch - 1);
    auto val = [&] (int p) { for (int i = 0; i < nlk; ++i) if (lk[i].p == p) return lk[i].v; return s.p[p]; };
    auto sendIf = [&] (int slot, int v, auto fn) { if (v < 0) return; if (st.midiLast[slot] != v) { st.midiLast[slot] = v; fn (v); } };
    if (onTrig)
    {
        const int bank = (int) val (P_s1), sbank = (int) val (P_s2), prog = (int) val (P_s3);
        sendIf (0, bank, [&] (int v) { midiSend (frame, (uint8_t) (0xB0 | c), 0, (uint8_t) v); });
        sendIf (1, sbank, [&] (int v) { midiSend (frame, (uint8_t) (0xB0 | c), 32, (uint8_t) v); });
        sendIf (2, prog, [&] (int v) { midiSend (frame, (uint8_t) (0xC0 | c), (uint8_t) v, 0, 2); });
    }
    const int pb = (int) val (P_s4);
    if (pb > -65) sendIf (3, pb + 64, [&] (int v) { const int b14 = std::max (0, std::min (16383, v * 128)); midiSend (frame, (uint8_t) (0xE0 | c), (uint8_t) (b14 & 127), (uint8_t) (b14 >> 7)); });
    sendIf (4, (int) val (P_s5), [&] (int v) { midiSend (frame, (uint8_t) (0xD0 | c), (uint8_t) v, 0, 2); });
    sendIf (5, (int) val (P_s6), [&] (int v) { midiSend (frame, (uint8_t) (0xB0 | c), 1, (uint8_t) v); });
    sendIf (6, (int) val (P_s7), [&] (int v) { midiSend (frame, (uint8_t) (0xB0 | c), 2, (uint8_t) v); });
    for (int i = 0; i < 16; ++i)
    {
        const int v = (int) val (P_mv1 + i), cc = (int) val (P_mc1 + i);
        if (v >= 0 && cc >= 0 && cc < 128) sendIf (8 + i, v, [&] (int x) { midiSend (frame, (uint8_t) (0xB0 | c), (uint8_t) cc, (uint8_t) x); });
    }
}

// ------------------------------------------------------------------------------------------------
// live play / MIDI in
// ------------------------------------------------------------------------------------------------
void Engine::liveNote (int track, int note, int vel, bool on, const Lock* lk, int nlk, int pool, int retrigRate)
{
    note = std::max (0, std::min (127, note));
    if (track >= 0 && track < 16)
    {   // TRIG MODE RETRIGS: a held key repeats at the selected rate
        auto& st = ts[track];
        if (on && retrigRate >= 0) { st.lrNote = note; st.lrVel = vel; st.lrRate = std::min (15, retrigRate); st.lrPool = pool; st.lrNext = (double) now + T.rate[st.lrRate] * 16.0 * stepSamples (pats[cur]->spd); }
        else if (! on && st.lrNote == note) st.lrNote = -1;
    }
    if (track >= 0 && track < 16)
    {
        auto& st = ts[track];
        if (on) { if (st.nkeys < 16) st.heldKeys[st.nkeys++] = note; }
        else { int w = 0; for (int i = 0; i < st.nkeys; ++i) if (st.heldKeys[i] != note) st.heldKeys[w++] = st.heldKeys[i]; st.nkeys = w; }
        // LIVE RECORDING: report the exact step / micro timing back to the UI (10.4)
        if (liveRec && playing && ! paused)
        {
            const Pattern& P = *pats[cur];
            const int tl = P.mode == 1 ? P.tr[track].len : P.len; const int spd = P.mode == 1 ? P.tr[track].spd : P.spd;
            const double sp = stepSamples (spd);
            double pos = (double) ts[track].step - (ts[track].nextT - (double) now) / sp;   // fractional step index
            pos = std::fmod (pos + tl, (double) tl);
            int stp = (int) std::floor (pos + 0.5); int micro = (int) std::lround ((pos - stp) * 24.0);
            if (recQuant) micro = 0;
            stp = (stp % tl + tl) % tl;
            if (on) { recNoteStep[track][note] = stp; emit (UiEvent::Rec, track, stp, micro, note, vel); }
            else if (recNoteStep[track][note] >= 0)
            {
                double lenSteps = pos - recNoteStep[track][note]; if (lenSteps <= 0) lenSteps += tl;
                emit (UiEvent::RecOff, track, recNoteStep[track][note], (int) std::lround (lenSteps * 16.0), note);
                recNoteStep[track][note] = -1;
            }
        }
    }
    const Sound& snd = soundFor (track, pool);
    const int pn = std::max (0, std::min (127, note + snd.su.oct * 12));   // TRACK SETUP OCTAVE (9.6.2) also for live play
    if (track >= 0 && snd.arp.mode > 0 && snd.mach != M_MIDI)
    {
        auto& st = ts[track];
        if (on) { if (st.nheld < 16) st.held[st.nheld++] = { pn, vel, INT64_MAX, 0 }; if (! st.arpRun) { st.arpRun = true; st.arpNext = (double) now; st.arpStep = st.arpIdx = st.arpOct = 0; } }
        else { int w = 0; for (int i = 0; i < st.nheld; ++i) if (st.held[i].note != pn) st.held[w++] = st.held[i]; st.nheld = w; }
        return;
    }
    if (on)
    {
        const uint32_t s = 0x80000000u | (uint32_t) ((track + 1) << 8) | (uint32_t) note;
        noteOffSerial (track, s);
        Lock L[48]; int n = 0; for (int i = 0; i < nlk && n < 48; ++i) if (lk[i].p >= SOUND_FIRST) L[n++] = lk[i];
        uint8_t flags = F_LFOT | F_FLTT;
        if (track >= 0) { const Pattern& P = *pats[cur]; if (P.tr[track].trig[P_port] > 0.5f) flags |= F_PORT; for (int i = 0; i < nlk; ++i) if (lk[i].p == P_port && lk[i].v > 0.5f) flags |= F_PORT; }
        triggerNote (track, pn, vel, -1.0, L, n, pool, flags, s, false);
    }
    else
    {
        const uint32_t s = 0x80000000u | (uint32_t) ((track + 1) << 8) | (uint32_t) note;
        if (track >= 0 && soundFor (track, pool).mach == M_MIDI)
        {
            const int ch = (int) soundFor (track, pool).p[P_s0];
            if (ch >= 1 && ch <= 16) midiSend (now, (uint8_t) (0x80 | (ch - 1)), (uint8_t) note, 0);
            return;
        }
        // mono with other keys held: return to the priority note
        if (track >= 0 && (snd.su.play >= 2) && ts[track].nkeys > 0)
        {
            int nn = ts[track].heldKeys[ts[track].nkeys - 1];
            if (snd.su.prio == 1) for (int i = 0; i < ts[track].nkeys; ++i) nn = std::min (nn, ts[track].heldKeys[i]);
            if (snd.su.prio == 2) for (int i = 0; i < ts[track].nkeys; ++i) nn = std::max (nn, ts[track].heldKeys[i]);
            for (int v = 0; v < NV; ++v)
                if (voices[v].active && voices[v].track == track && voiceSerial[v] == s)
                {
                    voiceSerial[v] = 0x80000000u | (uint32_t) ((track + 1) << 8) | (uint32_t) nn;
                    const int pnn = std::max (0, std::min (127, nn + snd.su.oct * 12));
                    voices[v].note = pnn; voices[v].pitchTarget = (float) pnn;
                    if (snd.su.play == 3) { voices[v].glideRate = 12.f / 0.03f; voices[v].gliding = true; } else voices[v].pitch = (float) pnn;
                }
            return;
        }
        noteOffSerial (track, s);
    }
}

void Engine::allNotesOff() { for (auto& v : voices) if (v.active) synth->noteOff (v); for (auto& s : ts) { s.nheld = 0; s.nkeys = 0; s.arpRun = false; s.lrNote = -1; } }
void Engine::controller (int which, float v) { if (which >= 0 && which < 4) ctl[which] = v; }

void Engine::midiIn (const uint8_t* b, int n)
{
    if (n < 1 || G->s.inFrom == 0) return;              // INPUT FROM: DISABLED
    const uint8_t st = b[0];
    // MIDI clock in (24 PPQN): follows the tempo of the sending device; plugins follow the host instead
    if (st == 0xF8)
    {
        if (! G->s.clockRecv || hostDriven) return;
        if (lastClockIn >= 0)
        {
            const double d = (double) (now - lastClockIn);
            if (d > 0) { clockInAvg = clockInN == 0 ? d : clockInAvg * 0.9 + d * 0.1; if (++clockInN >= 24) { const double b = sr * 60.0 / (clockInAvg * 24.0); if (b >= 30 && b <= 300 && std::abs (b - curBpm) > 0.05) curBpm = (float) b; } }
        }
        lastClockIn = now; return;
    }
    // realtime: clock is followed through syncToHost in plugins; transport messages
    if (st == 0xFA && G->s.transRecv) { play(); return; }
    if (st == 0xFB && G->s.transRecv) { resume(); return; }
    if (st == 0xFC && G->s.transRecv) { stop(); return; }
    if (st < 0x80 || st >= 0xF0 || n < 2) return;
    const int ch = (st & 15) + 1, ty = st & 0xF0;
    const int d1 = b[1], d2 = n > 2 ? b[2] : 0;
    // program change selects a pattern (8.4, 13.4.1)
    if (ty == 0xC0)
    {
        if (G->s.pcRecv && (G->s.pcInCh == 0 ? ch == G->s.autoCh : ch == G->s.pcInCh)) { selectPattern (d1, playing); emit (UiEvent::Pat, cur, queued, -1); }
        return;
    }
    if (ty == 0xE0) { controller (3, (float) ((d2 << 7 | d1) - 8192) / 8192.f); return; }
    if (ty == 0xD0) { controller (0, (float) d1 / 127.f); return; }
    if (ty == 0xB0) { if (d1 == 1) controller (1, (float) d2 / 127.f); else if (d1 == 2) controller (2, (float) d2 / 127.f); return; }
    // tap tempo: note C0 on the FX CONTROL channel (7.5.1)
    if (ty == 0x90 && d2 > 0 && d1 == 0 && G->s.fxCh > 0 && ch == G->s.fxCh) { emit (UiEvent::Tap, 0); return; }
    if ((ty == 0x90 || ty == 0x80) && G->s.recvNotes)
    {
        const bool on = ty == 0x90 && d2 > 0;
        // notes on the auto channel are also reported to the UI: grid / step recording, NOTE EDIT, CHORD MEMORY LEARN
        if (ch == G->s.autoCh) emit (UiEvent::ExtNote, d1, d2, on ? 1 : 0);
        if (ch == G->s.autoCh)
        {
            // auto channel: notes 0-15 trig tracks 1-16, notes 16-84 play the active track chromatically (8.4)
            if (d1 < 16) { if (on) { const Pattern& P = *pats[cur]; liveNote (d1, (int) P.tr[d1].trig[P_note], d2, true); } else { const Pattern& P = *pats[cur]; liveNote (d1, (int) P.tr[d1].trig[P_note], 0, false); } }
            else liveNote (activeTrack, d1, d2, on);
            return;
        }
        for (int t = 0; t < 16; ++t) if (G->s.chan[t] == ch) { liveNote (t, d1, d2, on); }
    }
}

// ------------------------------------------------------------------------------------------------
// track-level LFOs (FREE mode, POLY M.LFO, MIDI tracks)
// ------------------------------------------------------------------------------------------------
void Engine::updateTrackLfos (float blockSec)
{
    const float stepSec = (float) (stepSamples (4) / sr);
    for (int t = 0; t < 16; ++t)
    {
        const Sound& s = kit.tr[t];
        auto& st = ts[t];
        float mods[NP]; bool modded = false;
        for (int l = 0; l < 3; ++l)
        {
            const int b = P_l1spd + l * 8;
            float spd = s.p[b], dep = s.p[b + 7];
            const int mi = (int) clampf (s.p[b + 1], 0, 23), wave = (int) clampf (s.p[b + 4], 0, 6);
            const float stepS = T.mult[mi].fix ? 0.125f : stepSec;
            const double hz = std::fabs (spd) * T.mult[mi].m / 2048.f / stepS;
            const double prev = st.lfoPh[l];
            st.lfoPh[l] += (spd < 0 ? -1.0 : 1.0) * hz * blockSec;
            if (std::floor (st.lfoPh[l] * 2) != std::floor (prev * 2)) st.lfoRnd[l] = voices[1].rng.bi();
            const double ph = st.lfoPh[l] + s.p[b + 5] / 128.0;
            const float x = (float) (ph - std::floor (ph));
            float o;
            switch (wave)
            {
                case 0: o = x < 0.25f ? 4 * x : x < 0.75f ? 2 - 4 * x : 4 * x - 4; break;
                case 1: o = std::sin (TAU * x); break;
                case 2: o = x < 0.5f ? 1.f : -1.f; break;
                case 3: o = 1.f - 2.f * x; break;
                case 4: o = (std::exp (-4.f * x) - 0.0183f) / 0.9817f; break;
                case 5: o = 1.f - x; break;
                default: o = st.lfoRnd[l]; break;
            }
            st.lfoOut[l] = o;
            // MIDI tracks: LFO modulates the MIDI parameters (appendix D, MIDI tracks)
            if (s.mach == M_MIDI && l < 2 && dep != 0)
            {
                if (! modded) { std::memcpy (mods, s.p, sizeof (mods)); modded = true; }
                const int di = (int) clampf (s.p[b + 3], 0, (float) T.destMidi.size() - 1);
                const int dst = T.destMidi[(size_t) di];
                if (dst >= 0) { const float r = T.tp[dst].mx - T.tp[dst].mn; mods[dst] = clampf (mods[dst] + o * dep / 64.f * r, T.tp[dst].mn, T.tp[dst].mx); }
            }
        }
        if (modded && playing) midiTrackOut (t, s, nullptr, 0, now, false), (void) mods;
        if (modded)
        {
            Sound tmp = s; std::memcpy (tmp.p, mods, sizeof (mods));
            midiTrackOut (t, tmp, nullptr, 0, now, false);
        }
    }
}

// ------------------------------------------------------------------------------------------------
// render
// ------------------------------------------------------------------------------------------------
void Engine::render (float* L, float* R, int n, const float* inL, const float* inR, float* auxL, float* auxR)
{
    if (! synth) { std::fill (L, L + n, 0.f); std::fill (R, R + n, 0.f); return; }
    int off = 0;
    while (off < n)
    {
        int m = std::min (BLK, n - off);
        // schedule sequencer events up to the end of this block
        schedule (now + m);
        // split at the next event so trigs land sample-accurately
        while (qn > 0 && q[0].t <= now) { const Ev e = q[0]; for (int i = 1; i < qn; ++i) q[i - 1] = q[i]; --qn; dispatch (e); }
        if (qn > 0 && q[0].t < now + m) m = (int) std::max<int64_t> (1, q[0].t - now);
        // note-offs from lengths
        for (int v = 0; v < NV; ++v) if (voices[v].active && voices[v].offAt >= 0 && voices[v].offAt <= now) { synth->noteOff (voices[v]); voices[v].offAt = -1; }
        for (int t = 0; t < 16; ++t) { if (ts[t].arpRun) arpTick (t, now + m); if (ts[t].lrNote >= 0) liveRetrigTick (t, now + m); }
        updateTrackLfos ((float) m / (float) sr);
        mixBlock (off, m, inL ? inL + off : nullptr, inR ? inR + off : nullptr, L + off, R + off, auxL ? auxL + off : nullptr, auxR ? auxR + off : nullptr);
        // MIDI clock out, 24 per quarter note while the sequencer runs (13.4.1 CLOCK SEND)
        if (G->s.clockSend && playing && ! paused)
        {
            const double per = sr * 60.0 / (std::max (1.0f, bpm()) * 24.0);
            if (clockNext < (double) now - per) clockNext = (double) now;
            while (clockNext < (double) (now + m)) { midiSend ((int64_t) clockNext, 0xF8, 0, 0, 1); clockNext += per; }
        }
        now += m; off += m;
    }
    if (++voiceEvCount >= 8)
    {
        voiceEvCount = 0;
        int a = 0, b = 0;
        for (int v = 0; v < NV; ++v) if (voices[v].active) { const int code = (voices[v].track + 1) & 31; if (v < 6) a |= code << (v * 5); else if (v < 12) b |= code << ((v - 6) * 5); }
        int c = 0; for (int v = 12; v < NV; ++v) if (voices[v].active) c |= ((voices[v].track + 1) & 31) << ((v - 12) * 5);
        emit (UiEvent::Voices, a, b, c, (int) (comp.lastGrDb * 10.f));
    }
}

void Engine::mixBlock (int, int n, const float* inL, const float* inR, float* L, float* R, float* auxL, float* auxR)
{
    for (int t = 0; t < 16; ++t) { std::fill (trackBuf[t][0], trackBuf[t][0] + n, 0.f); std::fill (trackBuf[t][1], trackBuf[t][1] + n, 0.f); }
    std::fill (sDel, sDel + 2 * n, 0.f); std::fill (sRev, sRev + 2 * n, 0.f); std::fill (sCho, sCho + 2 * n, 0.f);
    const Settings& S = G->s;
    const float stepSec = (float) (stepSamples (4) / sr);
    static float nullSend[2 * BLK];
    for (int vi = 0; vi < NV; ++vi)
    {
        Voice& v = voices[vi];
        if (! v.active) continue;
        const int t = std::max (0, v.track);
        VoiceCtx c; c.sr = (float) sr; c.dt = 1.f / (float) sr; c.tune = S.mtune; c.stepSec = stepSec; c.bpm = curBpm;
        c.snd = &soundFor (v.track, v.poolSlot);
        const bool mlfo = c.snd->su.play == 1;
        c.trackLfo = v.track >= 0 ? ts[t].lfoOut : nullptr;
        if (mlfo) v.lfoTrig = false;
        c.at = ctl[0]; c.mw = ctl[1]; c.bc = ctl[2]; c.pb = ctl[3];
        const bool fxOk = v.track < 0 || (S.toFx >> t & 1);
        std::fill (nullSend, nullSend + 2 * n, 0.f);
        synth->render (v, c, n, trackBuf[t][0], trackBuf[t][1], fxOk ? sDel : nullSend, fxOk ? sRev : nullSend, fxOk ? sCho : nullSend);
    }
    // track levels apply to dry and send signal (sends were written pre-level: scale by the mean level of sending tracks)
    float lv[16]; for (int t = 0; t < 16; ++t) lv[t] = levelGain (kit.lvl[t]);
    const float* K = kit.k;
    // external input mixer (12.9)
    float exL[BLK], exR[BLK];
    for (int i = 0; i < n; ++i)
    {
        const float a = inL ? inL[i] : 0.f, b = inR ? inR[i] : (inL ? inL[i] : 0.f);
        if (K[K_dual] > 0.5f)
        {
            const float gl = levelGain (K[K_inlL]), gr = levelGain (K[K_inlR]);
            const float pl = (K[K_inpanL] / 64.f + 1.f) * PI * 0.25f, pr = (K[K_inpanR] / 64.f + 1.f) * PI * 0.25f;
            exL[i] = a * gl * std::cos (pl) + b * gr * std::cos (pr); exR[i] = a * gl * std::sin (pl) + b * gr * std::sin (pr);
            if (S.toFx >> 18 & 1)
            {
                sDel[2 * i] += a * gl * K[K_indelL] / 127.f; sDel[2 * i + 1] += b * gr * K[K_indelR] / 127.f;
                sRev[2 * i] += a * gl * K[K_inrevL] / 127.f; sRev[2 * i + 1] += b * gr * K[K_inrevR] / 127.f;
                sCho[2 * i] += a * gl * K[K_inchoL] / 127.f; sCho[2 * i + 1] += b * gr * K[K_inchoR] / 127.f;
            }
        }
        else
        {
            const float g = levelGain (K[K_inl]); const float bal = K[K_inbal] / 64.f;
            exL[i] = a * g * std::min (1.f, 1.f - bal); exR[i] = b * g * std::min (1.f, 1.f + bal);
            if (S.toFx >> 18 & 1)
            {
                sDel[2 * i] += exL[i] * K[K_indel] / 127.f; sDel[2 * i + 1] += exR[i] * K[K_indel] / 127.f;
                sRev[2 * i] += exL[i] * K[K_inrev] / 127.f; sRev[2 * i + 1] += exR[i] * K[K_inrev] / 127.f;
                sCho[2 * i] += exL[i] * K[K_incho] / 127.f; sCho[2 * i + 1] += exR[i] * K[K_incho] / 127.f;
            }
        }
    }
    // send FX chain: chorus -> (delay, reverb), delay -> reverb
    std::fill (wDel, wDel + 2 * n, 0.f); std::fill (wRev, wRev + 2 * n, 0.f); std::fill (wCho, wCho + 2 * n, 0.f);
    // apply an average track level to the sends: voices of different tracks were summed, so approximate with per-voice scaling
    chorus.process (sCho, wCho, n, K[K_cdep], K[K_cspd], K[K_chpf], K[K_cwid]);
    const bool choToFx = S.toFx >> 17 & 1, dlyToFx = S.toFx >> 16 & 1;
    for (int i = 0; i < 2 * n; ++i) { dlyIn[i] = sDel[i] + (choToFx ? wCho[i] * K[K_cdel] / 127.f : 0.f); }
    delay.process (dlyIn, wDel, n, curBpm * nudgeF, K[K_dtim], K[K_dpp] > 0.5f, K[K_dwid], K[K_dfb], K[K_dhpf], K[K_dlpf]);
    for (int i = 0; i < 2 * n; ++i) revIn[i] = sRev[i] + (choToFx ? wCho[i] * K[K_crev] / 127.f : 0.f) + (dlyToFx ? wDel[i] * K[K_drev] / 127.f : 0.f);
    reverb.process (revIn, wRev, n, K[K_rpre], K[K_rdec], K[K_rfrq], K[K_rgan], K[K_rhpf], K[K_rlpf]);
    if (fxFadeCount > 0) { for (int i = 0; i < n; ++i) { fxFade *= 0.9995f; } fxFadeCount -= n; if (fxFadeCount <= 0) { delay.clear(); reverb.clear(); chorus.clear(); fxFade = 1.f; } }
    const float gD = levelGain (K[K_dmix]) * fxFade, gR = levelGain (K[K_rmix]) * fxFade, gC = levelGain (K[K_cmix]) * fxFade;
    // mix: compressor bus and dry bus (9.6.1 COMPRESSOR ROUTING), TO MAIN routing (13.6.1)
    const uint32_t cr = kit.compRoute;
    float dryL[BLK], dryR[BLK];
    for (int i = 0; i < n; ++i) { compL[i] = compR[i] = dryL[i] = dryR[i] = 0.f; scBuf[i] = 0.f; }
    const int scs = (int) K[K_cscs];
    for (int t = 0; t < 16; ++t)
    {
        const bool toMain = S.toMain >> t & 1, toComp = cr >> t & 1;
        for (int i = 0; i < n; ++i)
        {
            const float a = trackBuf[t][0][i] * lv[t], b = trackBuf[t][1][i] * lv[t];
            if (scs == 2 + t) scBuf[i] += (a + b) * 0.5f;
            if (scs == 0 && toComp) scBuf[i] += (a + b) * 0.5f;
            if (scs == 1 && ! toComp) scBuf[i] += (a + b) * 0.5f;
            if (! toMain) continue;
            if (toComp) { compL[i] += a; compR[i] += b; } else { dryL[i] += a; dryR[i] += b; }
        }
    }
    auto addSrc = [&] (const float* w, float g, int mainBit, int compBit, bool interleaved)
    {
        const bool toMain = S.toMain >> mainBit & 1, toComp = cr >> compBit & 1;
        for (int i = 0; i < n; ++i)
        {
            const float a = (interleaved ? w[2 * i] : w[i]) * g, b = (interleaved ? w[2 * i + 1] : w[i]) * g;
            if (scs == 0 && toComp) scBuf[i] += (a + b) * 0.5f;
            if (scs == 1 && ! toComp) scBuf[i] += (a + b) * 0.5f;
            if (! toMain) continue;
            if (toComp) { compL[i] += a; compR[i] += b; } else { dryL[i] += a; dryR[i] += b; }
        }
    };
    addSrc (wDel, gD, 16, 18, true); addSrc (wRev, gR, 17, 19, true); addSrc (wCho, gC, 18, 20, true);
    // inputs
    for (int i = 0; i < n; ++i)
    {
        if (scs == 18) scBuf[i] += (inL ? inL[i] : 0.f) * 0.5f + (inR ? inR[i] : 0.f) * 0.5f;
        if (scs == 19) scBuf[i] += inL ? inL[i] : 0.f;
        if (scs == 20) scBuf[i] += inR ? inR[i] : 0.f;
        if (scs == 0 && (cr >> 16 & 1)) scBuf[i] += (exL[i] + exR[i]) * 0.5f;
        if (! (S.toMain >> 19 & 1)) continue;
        if (cr >> 16 & 1) { compL[i] += exL[i]; compR[i] += exR[i]; } else { dryL[i] += exL[i]; dryR[i] += exR[i]; }
    }
    // compressor
    static const float atks[7] = {0.03f, 0.1f, 0.3f, 1.f, 3.f, 10.f, 30.f};
    const float atk = atks[(int) clampf (K[K_catk], 0, 6)];
    static const float rels[8] = {0.1f, 0.2f, 0.4f, 0.6f, 1.f, 2.f, -1.f, -2.f};
    static const float rats[8] = {1.5f, 2.f, 3.f, 4.f, 6.f, 8.f, 16.f, 20.f};
    comp.process (compL, compR, scBuf, n, K[K_cthr], atk, rels[(int) clampf (K[K_crel], 0, 7)], K[K_cmup] / 127.f * 24.f, rats[(int) clampf (K[K_crat], 0, 7)], K[K_cscf], K[K_ccmx]);
    // master overdrive, pattern volume, metronome
    const float movd = K[K_movd] / 127.f, pv = levelGain (K[K_pvol]);
    const float drive = 1.f + movd * 12.f, dn = 1.f / softclip (drive * 0.7f) * 0.7f;
    for (int i = 0; i < n; ++i)
    {
        float a = compL[i] + dryL[i], b = compR[i] + dryR[i];
        if (movd > 0) { a = softclip (a * drive * 0.7f) * dn; b = softclip (b * drive * 0.7f) * dn; }
        a *= pv; b *= pv;
        if (clickEnv > 1e-4f) { const float c = std::sin (TAU * clickPh) * clickEnv * 0.5f; clickPh += clickHz / (float) sr; clickEnv *= 0.9985f; a += c; b += c; }
        L[i] = std::isfinite (a) ? a : 0.f; R[i] = std::isfinite (b) ? b : 0.f;
    }
    // USB OUT emulation (13.6.4): second stereo output
    if (auxL && auxR)
    {
        for (int i = 0; i < n; ++i)
        {
            float a = 0, b = 0;
            switch (S.usbOut)
            {
                case 0: a = L[i]; b = R[i]; break;
                case 1:
                {
                    const int tl = std::max (0, std::min (15, S.usbL)), tr = std::max (0, std::min (15, S.usbR));
                    const float gl = S.usbPost ? lv[tl] : 1.f, gr = S.usbPost ? lv[tr] : 1.f;
                    if (tl == tr) { a = trackBuf[tl][0][i] * gl; b = trackBuf[tl][1][i] * gl; }
                    else { a = (trackBuf[tl][0][i] + trackBuf[tl][1][i]) * 0.5f * gl; b = (trackBuf[tr][0][i] + trackBuf[tr][1][i]) * 0.5f * gr; }
                    break;
                }
                case 2: a = inL ? inL[i] : 0.f; b = inR ? inR[i] : a; break;
                default: break;
            }
            auxL[i] = a; auxR[i] = b;
        }
    }
}

} // namespace tp
