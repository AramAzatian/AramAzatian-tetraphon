// Tetraphon — engine: sequencer (chapter 10), 16-voice allocation (10.7), kits, send FX and mixer (chapter 12), MIDI (appendix C).
// Realtime rules: render() never allocates; patterns/globals are parsed elsewhere and swapped in with swap*().
#pragma once
#include "Model.h"
#include "Synth.h"
#include "Fx.h"
#include <atomic>
#include <memory>
#include <string>

namespace tp {

struct UiEvent
{
    enum Type : int { Step, Master, Hit, Pat, Row, End, Rec, RecOff, Voices, Meter, Beat, Play, FillSt, ExtNote, Tap };
    Type type; int a = 0, b = 0, c = 0, d = 0, e = 0;
};
struct MidiOut { int64_t frame = 0; uint8_t b[3] = {0, 0, 0}; int n = 3; };

class Engine
{
public:
    static constexpr int NV = 16;            // 16-voice polyphony (10.7)
    explicit Engine (double sampleRate);
    ~Engine();
    bool loadTables (const std::string& paramsJson);
    const Tables& tables() const { return T; }
    double sampleRate() const { return sr; }

    // ---- model ----
    std::unique_ptr<Pattern> parsePattern (const std::string& json, std::string* err = nullptr) const { return tp::parsePattern (T, json, err); }
    std::unique_ptr<Globals> parseGlobals (const std::string& json, std::string* err = nullptr) const { return tp::parseGlobals (T, json, err); }
    void swapPattern (int i, std::unique_ptr<Pattern>& p);   // audio thread; the replaced pattern comes back in p
    void swapGlobals (std::unique_ptr<Globals>& g);
    void soundParam (int track, int p, float v);             // fast path for knob turns on the active kit
    void kitParam (int k, float v);
    void trackLevel (int t, float v);
    void setSound (int track, const Sound& s);               // machine / filter change, preset load
    void setPreview (const Sound& s) { preview = s; }
    void setPerformKit (bool on) { performKit = on; }
    void reloadKit() { kit = pats[cur]->kit; }               // PRESET/KIT + NO in PERFORM KIT mode
    const Pattern& pattern (int i) const { return *pats[i]; }

    // ---- transport ----
    void play();                     // start from the beginning of the pattern (or song row)
    void pause();                    // PLAY while playing
    void resume();
    void stop();                     // STOP: voices released, send FX keep ringing
    void stopHard();                 // STOP + STOP: also a short fade-out of the send effects
    bool isPlaying() const { return playing; }
    void selectPattern (int i, bool cue);        // cue = change at the end of the current pattern
    void setChain (const int* p, int n);         // chain (10.1.3); n = 0 clears
    void setSong (int song, bool on);            // SONG mode on/off
    void songCue (int row) { songNext = row; }
    void songRowLoop (bool on) { rowLoop = on; }
    void songLocate (int row);
    void setFill (int m) { if (m == 2) { fillArm = 1; } else { fill = m != 0; fillArm = 0; } }   // 2: FILL for one pattern cycle from the next loop (10.12.4)
    void setMutes (uint16_t global, uint16_t pat) { gmute = global; pmute = pat; }
    void setPageLoop (uint8_t mask) { pageLoop = mask; }
    void setBpm (float b);                       // tempo of the active tempo mode
    void nudge (float factor) { nudgeF = factor; }
    float bpm() const { return curBpm * nudgeF; }
    void syncToHost (bool hostPlaying, double ppq, double hostBpm);
    void setLiveRec (bool on, bool quantize) { liveRec = on; recQuant = quantize; }
    void setActiveTrack (int t) { activeTrack = t < 0 ? 0 : t > 15 ? 15 : t; }

    // ---- live play (TRIG keys, KEYBOARD mode, MIDI in, previews) ----
    // track < 0 plays the preview sound; pool >= 0 plays a pool preset (PRESET POOL trig mode)
    void liveNote (int track, int note, int vel, bool on, const Lock* locks = nullptr, int nlocks = 0, int pool = -1, int retrigRate = -1);
    void allNotesOff();
    void controller (int which, float v);        // 0 aftertouch, 1 mod wheel, 2 breath, 3 pitch bend (-1..1)
    void midiIn (const uint8_t* b, int n);
    int takeMidi (MidiOut* out, int max);
    void sendMidi (const uint8_t* b, int n) { if (n >= 1 && n <= 3) midiSend (now, b[0], n > 1 ? b[1] : 0, n > 2 ? b[2] : 0, n); }   // UI: knob CC/NRPN, trig keys, mutes

    // ---- audio ----
    void render (float* L, float* R, int n, const float* inL = nullptr, const float* inR = nullptr, float* auxL = nullptr, float* auxR = nullptr);
    int popEvents (UiEvent* out, int max);
    int64_t framePosition() const { return now; }
    int activeVoiceCount() const;
    float compGr() const { return comp.lastGrDb; }
    std::vector<std::string> warnings;

private:
    // ---- sequencer event queue ----
    struct Ev
    {
        int64_t t = 0; uint8_t type = 0; int8_t track = 0; int8_t note = 60; uint8_t vel = 100;
        float lenSmp = 0; int16_t plock = -1; uint32_t serial = 0; uint8_t flags = 0; uint8_t nlk = 0; Lock lk[40];
    };
    enum EvType : uint8_t { E_NOTE, E_OFF, E_LOCK, E_MIDIOFF };
    enum EvFlag : uint8_t { F_LFOT = 1, F_FLTT = 2, F_PORT = 4, F_LAYER = 8, F_NOARP = 16 };
    static constexpr int QN = 1024;
    Ev q[QN]; int qn = 0;
    void push (const Ev& e);

    struct TrackSt
    {
        double nextT = 0; int step = 0; long count = 0; int loops = 0;
        bool lastCond = false, condEval = false;
        int uiStep = -1;
        double lfoPh[3] = {}; float lfoOut[3] = {}, lfoRnd[3] = {}, lfoRndT[3] = {}; float lfoFadeT[3] = {};
        // arpeggiator
        struct Held { int note; int vel; int64_t off; uint32_t serial; } held[16]; int nheld = 0; int arpStep = 0, arpOct = 0, arpIdx = 0; double arpNext = 0; bool arpRun = false;
        int heldKeys[16]; int nkeys = 0;      // live keys (mono priority)
        int lrNote = -1, lrVel = 100, lrRate = 0, lrPool = -1; double lrNext = 0;   // TRIG MODE RETRIGS (9.9.4): held key repeats
        int monoVoice = -1;
        float lastPitch = -1;
        // MIDI track output cache
        int midiLast[40]; int midiCh = 0;
        int64_t midiNoteOff[16]; int8_t midiNote[16]; int nMidiNotes = 0;
    } ts[16];

    // ---- helpers ----
    void schedule (int64_t horizon);
    void scheduleTrackStep (int t, const Pattern& P, int stepIdx, int64_t nominal, double stepSmp);
    void dispatch (const Ev& e);
    void triggerNote (int track, int note, int vel, double lenSmp, const Lock* lk, int nlk, int plock, uint8_t flags, uint32_t serial, bool layered);
    void noteOffSerial (int track, uint32_t serial);
    int allocVoice (int track, int note, bool allowReuse = true);
    void startVoice (int v, int track, int note, int vel, const Lock* lk, int nlk, int plock, uint8_t flags, uint32_t serial, bool legato);
    const Sound& soundFor (int track, int plock) const;
    void advanceMaster();
    void switchPattern (int i);
    void restartTracks (int64_t at);
    void locate (double steps);
    void fillCycle();
    bool evalCond (int t, const Pattern& P, const Step& s, float fillV, float condV, float probV);
    double stepSamples (int spdIdx) const;
    float trigVal (const Pattern& P, int t, const Step& s, int p) const;
    void updateTrackLfos (float blockSec);
    void arpTick (int t, int64_t until);
    void liveRetrigTick (int t, int64_t until);
    void midiTrackOut (int t, const Sound& s, const Lock* lk, int nlk, int64_t frame, bool onTrig);
    void emit (UiEvent::Type ty, int a = 0, int b = 0, int c = 0, int d = 0, int e = 0);
    void mixBlock (int off, int n, const float* inL, const float* inR, float* L, float* R, float* auxL, float* auxR);
    void midiSend (int64_t f, uint8_t a, uint8_t b, uint8_t c, int n = 3);
    bool willChange() const;
    int nextChainOrSong (bool advance);

    Tables T;
    double sr;
    std::unique_ptr<Synth> synth;
    std::unique_ptr<Pattern> pats[128];
    std::unique_ptr<Globals> G;
    Kit kit; Sound preview;
    bool performKit = false;
    Voice voices[NV]; uint32_t voiceSerial[NV] = {}; uint32_t ageCounter = 0, serialCounter = 1;
    int voiceTrack[NV] = {};
    // transport
    int fillArm = 0;
    bool playing = false, paused = false, fill = false, liveRec = false, recQuant = false;
    int64_t now = 0;
    int cur = 0, queued = -1, activeTrack = 0;
    int chain[64]; int chainN = 0, chainPos = 0;
    int song = -1, songRow = 0, songRep = 0, songNext = -1; bool songOn = false, rowLoop = false;
    double mNextT = 0; long mStep = 0; int patLoop = 0; long mCycleLen = 16;
    double clockNext = 0; int64_t lastClockIn = -1; double clockInAvg = 0; int clockInN = 0;   // MIDI clock send / receive (13.4.1)
    float curBpm = 120, nudgeF = 1, hostBpm = 0; bool hostDriven = false, hostWasPlaying = false;
    uint16_t gmute = 0, pmute = 0, rowMute = 0; bool rowMuteOn = false;
    uint8_t pageLoop = 0;
    float ctl[4] = {0, 0, 0, 0};
    double metroPos = 0; int metroBeat = -1; float clickEnv = 0, clickPh = 0, clickHz = 1000;
    float fxFade = 1.f; int fxFadeCount = 0;
    // mixing
    static constexpr int BLK = 64;
    float trackBuf[16][2][BLK]; float sDel[2 * BLK], sRev[2 * BLK], sCho[2 * BLK];
    float wDel[2 * BLK], wRev[2 * BLK], wCho[2 * BLK];
    float dlyIn[2 * BLK], revIn[2 * BLK], choIn[2 * BLK];
    DelayFx delay; ReverbFx reverb; ChorusFx chorus; Compressor comp;
    float scBuf[BLK], compL[BLK], compR[BLK];
    // events / midi out (single-producer rings)
    static constexpr int EVN = 2048, MON = 1024;
    UiEvent evq[EVN]; std::atomic<int> evW { 0 }, evR { 0 };
    MidiOut moq[MON]; int moN = 0;
    int voiceEvCount = 0;
    int recNoteStep[16][128];
};

} // namespace tp
