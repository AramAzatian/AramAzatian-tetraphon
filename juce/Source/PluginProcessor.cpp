#include "PluginProcessor.h"
#if ! TP_NO_EDITOR
 #include "PluginEditor.h"
#endif
#include <BinaryData.h>

juce::AudioProcessor::BusesProperties TetraphonProcessor::buses()
{
    return juce::AudioProcessor::BusesProperties()
        .withOutput ("Main", juce::AudioChannelSet::stereo(), true)
        .withOutput ("Aux", juce::AudioChannelSet::stereo(), false)       // tracks / FX routed to the aux (USB-style) output
        .withInput ("Input", juce::AudioChannelSet::stereo(), false);     // external input (INPUT L/R, 12.2)
}

TetraphonProcessor::TetraphonProcessor() : AudioProcessor (buses())
{
    paramsJson.assign (BinaryData::params_json, (size_t) BinaryData::params_jsonSize);
    {
        const auto lib = dataFolder().getChildFile ("library.json");
        if (lib.existsAsFile()) libraryJson = lib.loadFileAsString();
    }
    if (wrapperType == wrapperType_Standalone)
    {
        const auto last = dataFolder().getChildFile ("last-project.json");
        if (last.existsAsFile()) projectJson = last.loadFileAsString();
    }
    buildEngine (48000.0);
    startTimerHz (4);
}

TetraphonProcessor::~TetraphonProcessor()
{
    stopTimer();
    timerCallback();                                         // flush library / last project to disk
    const juce::ScopedLock el (engineLock);
    const juce::SpinLock::ScopedLockType al (audioLock);
    bridge.reset(); engine.reset();
}

juce::File TetraphonProcessor::dataFolder()
{
    auto f = juce::File::getSpecialLocation (juce::File::userApplicationDataDirectory)
#if JUCE_MAC
                 .getChildFile ("Application Support")
#endif
                 .getChildFile ("Tetraphon");
    f.createDirectory();
    return f;
}

bool TetraphonProcessor::isBusesLayoutSupported (const BusesLayout& l) const
{
    if (l.getMainOutputChannelSet() != juce::AudioChannelSet::stereo()) return false;
    for (int b = 1; b < l.outputBuses.size(); ++b)
        if (! l.outputBuses[b].isDisabled() && l.outputBuses[b] != juce::AudioChannelSet::stereo()) return false;
    for (auto& in : l.inputBuses)
        if (! in.isDisabled() && in != juce::AudioChannelSet::stereo() && in != juce::AudioChannelSet::mono()) return false;
    return true;
}

// ------------------------------------------------------------------------------------------------
// engine lifetime
// ------------------------------------------------------------------------------------------------
void TetraphonProcessor::buildEngine (double sr)
{
    auto e = std::make_unique<tp::Engine> (sr);
    if (! e->loadTables (paramsJson)) { jassertfalse; }
    auto b = std::make_unique<tp::Bridge> (*e);
    const juce::ScopedLock el (engineLock);
    {
        // replay the cached state in arrival order into the new engine; it is not live yet, so the commands can be
        // applied right here
        std::vector<std::pair<juce::uint64, juce::String>> v;
        { const juce::ScopedLock sl (stateLock); for (auto& [k, m] : replay) v.push_back (m); }
        std::sort (v.begin(), v.end(), [] (auto& x, auto& y) { return x.first < y.first; });
        for (auto& [seq, m] : v) { if (! b->handle (m.toStdString()) && b->overflow) { b->apply(); b->handle (m.toStdString()); } }
        b->apply(); b->collect();
    }
    {
        const juce::SpinLock::ScopedLockType al (audioLock);
        std::swap (engine, e); std::swap (bridge, b);
        currentSR = sr;
    }
    b.reset(); e.reset();                                    // old bridge first: it frees what is still queued
}

void TetraphonProcessor::prepareToPlay (double sr, int maxBlock)
{
    for (auto& v : inScratch) v.assign ((size_t) juce::jmax (maxBlock, 8192), 0.0f);
    if (sr != currentSR || ! engine) buildEngine (sr);
}

// ------------------------------------------------------------------------------------------------
// audio thread
// ------------------------------------------------------------------------------------------------
void TetraphonProcessor::processBlock (juce::AudioBuffer<float>& buf, juce::MidiBuffer& midi)
{
    juce::ScopedNoDenormals nd;
    const int n = buf.getNumSamples();
    const juce::SpinLock::ScopedTryLockType tl (audioLock);
    if (! tl.isLocked() || ! engine) { buf.clear(); midi.clear(); return; }   // engine being rebuilt: one silent block

    // external input: copied out before the output buffers (which may alias it) are cleared
    const float* inPtr[2] = { nullptr, nullptr };
    if (getBusCount (true) > 0)
        if (auto* bus = getBus (true, 0); bus != nullptr && bus->isEnabled() && bus->getNumberOfChannels() > 0 && (size_t) n <= inScratch[0].size())
        {
            auto ib = getBusBuffer (buf, true, 0);
            for (int c = 0; c < 2; ++c)
            {
                std::memcpy (inScratch[c].data(), ib.getReadPointer (juce::jmin (c, ib.getNumChannels() - 1)), (size_t) n * sizeof (float));
                inPtr[c] = inScratch[c].data();
            }
        }
    buf.clear();

    bridge->apply();

    // host transport and tempo (plugin formats): start, stop, seek, loop and tempo follow the DAW
    if (wrapperType != wrapperType_Standalone)
        if (auto* ph = getPlayHead())
            if (auto pos = ph->getPosition())
            {
                hostDriven = true;
                const bool playing = pos->getIsPlaying();
                const double ppq = pos->getPpqPosition().orFallback (0.0);
                engine->syncToHost (playing, ppq, pos->getBpm().orFallback ((double) engine->bpm()));
                if (playing != hostWasPlaying.load()) { hostWasPlaying = playing; hostTransportChange = playing ? 1 : -1; }
            }

    for (const auto m : midi)
    {
        const auto* raw = m.data; const int sz = m.numBytes;
        if (sz < 1 || sz > 3) continue;
        engine->midiIn (raw, sz);
        if (raw[0] >= 0x80 && raw[0] < 0xF0)
        {
            const juce::uint32 w = (juce::uint32) raw[0] << 16 | (juce::uint32) (sz > 1 ? raw[1] : 0) << 8 | (juce::uint32) (sz > 2 ? raw[2] : 0);
            int s1, n1, s2, n2; midiToUi.prepareToWrite (1, s1, n1, s2, n2);
            if (n1 > 0) midiUiBuf[s1] = w; else if (n2 > 0) midiUiBuf[s2] = w;
            midiToUi.finishedWrite (n1 + n2);
        }
    }

    auto main = getBusBuffer (buf, false, 0);
    auto* L = main.getWritePointer (0);
    auto* R = main.getNumChannels() > 1 ? main.getWritePointer (1) : L;
    float* aL = nullptr; float* aR = nullptr;
    if (getBusCount (false) > 1)
        if (auto* bus = getBus (false, 1); bus != nullptr && bus->isEnabled() && bus->getNumberOfChannels() == 2)
        { auto ab = getBusBuffer (buf, false, 1); aL = ab.getWritePointer (0); aR = ab.getWritePointer (1); }

    const auto f0 = engine->framePosition();
    for (int i = 0; i < n; i += 4096)
    {
        const int k = juce::jmin (4096, n - i);
        engine->render (L + i, R + i, k, inPtr[0] ? inPtr[0] + i : nullptr, inPtr[1] ? inPtr[1] + i : nullptr,
                        aL ? aL + i : nullptr, aR ? aR + i : nullptr);
    }

    // MAIN VOLUME (smoothed); headphones / main share the same control in a computer setup
    const float target = hostVol.load();
    if (std::abs (target - volSmooth) > 1e-5f || target != 1.0f)
    {
        const float step = (target - volSmooth) / (float) juce::jmax (1, n);
        for (int i = 0; i < n; ++i) { const float g = volSmooth + step * (float) i; L[i] *= g; if (R != L) R[i] *= g; }
        volSmooth = target;
    }

    midi.clear();
    tp::MidiOut me[256];
    for (int k; (k = engine->takeMidi (me, 256)) > 0;)
        for (int j = 0; j < k; ++j)
        {
            const int off = (int) juce::jlimit<int64_t> (0, n - 1, me[j].frame - f0);
            midi.addEvent (me[j].b, me[j].n, off);
        }
}

// ------------------------------------------------------------------------------------------------
// message thread
// ------------------------------------------------------------------------------------------------
std::string TetraphonProcessor::cacheKey (const juce::var& m)
{
    const auto t = m.getProperty ("t", "").toString();
    auto num = [&] (const char* k) { return juce::String ((int) m.getProperty (k, 0)); };
    if (t == "glob" || t == "sel" || t == "chain" || t == "song" || t == "rowLoop" || t == "mutes" || t == "pageLoop"
        || t == "bpm" || t == "perf" || t == "trk" || t == "prev")
        return t.toStdString();
    if (t == "pat") return ("pat:" + num ("i")).toStdString();
    if (t == "snd" || t == "lvl") return (t + ":" + num ("tr")).toStdString();
    if (t == "p") return ("p:" + num ("tr") + ":" + m.getProperty ("k", "").toString()).toStdString();
    if (t == "kp") return ("kp:" + m.getProperty ("k", "").toString()).toStdString();
    return {};
}

void TetraphonProcessor::cacheMessage (const std::string& key, const juce::String& msg)
{
    const juce::ScopedLock sl (stateLock);
    auto dropKitEdits = [this]
    {
        for (auto it = replay.begin(); it != replay.end();)
        {
            const auto& k = it->first;
            if (k.rfind ("p:", 0) == 0 || k.rfind ("kp:", 0) == 0 || k.rfind ("snd:", 0) == 0 || k.rfind ("lvl:", 0) == 0) it = replay.erase (it); else ++it;
        }
    };
    // the active kit comes from the pattern: a newer upload of the active pattern, or a pattern change, makes
    // single knob / sound messages that came before it redundant
    if (key == "sel") dropKitEdits();
    if (key.rfind ("pat:", 0) == 0)
    {
        auto s = replay.find ("sel");
        const int cur = s == replay.end() ? 0 : (int) juce::JSON::parse (s->second.second).getProperty ("i", 0);
        if (std::atoi (key.c_str() + 4) == cur) dropKitEdits();
    }
    replay[key] = { ++replaySeq, msg };
}

void TetraphonProcessor::handleUiMessage (const juce::String& json)
{
    const auto m = juce::JSON::parse (json);
    if (! m.isObject()) return;
    const auto t = m.getProperty ("t", "").toString();
    if (t == "state")
    {
        const juce::ScopedLock sl (stateLock);
        projectJson = m.getProperty ("d", "").toString(); projDirty = true;
        return;
    }
    if (t == "lib")
    {
        const juce::ScopedLock sl (stateLock);
        libraryJson = m.getProperty ("d", "").toString(); libDirty = true;
        return;
    }
    if (t == "hostvol") { hostVol = (float) juce::jlimit (0.0, 2.0, (double) m.getProperty ("v", 1.0)); return; }
    if (t == "hello") return;                                 // answered by the editor

    const auto key = cacheKey (m);
    const juce::ScopedLock el (engineLock);
    if (! bridge) return;
    const auto str = json.toStdString();
    bool ok = bridge->handle (str);
    if (! ok && bridge->overflow)
    {   // command ring full (audio stopped or a very large sync): apply on this thread while the audio thread is idle
        const juce::SpinLock::ScopedLockType al (audioLock);
        bridge->apply(); bridge->collect();
        ok = bridge->handle (str);
    }
    if (ok && ! key.empty()) cacheMessage (key, json);
}

juce::String TetraphonProcessor::takeEventsJson()
{
    const juce::ScopedLock el (engineLock);
    if (! bridge) return {};
    bridge->collect();
    auto s = bridge->eventsJson();
    return s.size() > 2 ? juce::String (s) : juce::String();
}

juce::Array<juce::var> TetraphonProcessor::takeMidiForUi()
{
    juce::Array<juce::var> out;
    int s1, n1, s2, n2; midiToUi.prepareToRead (midiToUi.getNumReady(), s1, n1, s2, n2);
    auto add = [&] (juce::uint32 w) { juce::Array<juce::var> a; a.add ((int) (w >> 16 & 255)); a.add ((int) (w >> 8 & 255)); a.add ((int) (w & 255)); out.add (a); };
    for (int i = 0; i < n1; ++i) add (midiUiBuf[s1 + i]);
    for (int i = 0; i < n2; ++i) add (midiUiBuf[s2 + i]);
    midiToUi.finishedRead (n1 + n2);
    return out;
}

juce::String TetraphonProcessor::getLibraryJson() const { const juce::ScopedLock sl (stateLock); return libraryJson; }

void TetraphonProcessor::timerCallback()
{
    { const juce::ScopedLock el (engineLock); if (bridge) bridge->collect(); }
    juce::String lib, proj; bool wl = false, wp = false;
    {
        const juce::ScopedLock sl (stateLock);
        if (libDirty) { lib = libraryJson; libDirty = false; wl = true; }
        if (projDirty && wrapperType == wrapperType_Standalone) { proj = projectJson; wp = true; }
        projDirty = projDirty && wrapperType != wrapperType_Standalone;
    }
    // the library (+DRIVE equivalent) is shared by the app and every plugin instance
    if (wl) dataFolder().getChildFile ("library.json").replaceWithText (lib);
    if (wp) dataFolder().getChildFile ("last-project.json").replaceWithText (proj);
}

// ------------------------------------------------------------------------------------------------
// session state: the UI project + the engine replay cache (so a session renders before its editor opens)
// ------------------------------------------------------------------------------------------------
void TetraphonProcessor::getStateInformation (juce::MemoryBlock& dest)
{
    juce::DynamicObject::Ptr o = new juce::DynamicObject();
    juce::Array<juce::var> rp;
    {
        const juce::ScopedLock sl (stateLock);
        o->setProperty ("v", 1);
        o->setProperty ("project", projectJson);
        std::vector<std::pair<juce::uint64, juce::String>> v;
        for (auto& [k, m] : replay) v.push_back (m);
        std::sort (v.begin(), v.end(), [] (auto& x, auto& y) { return x.first < y.first; });
        for (auto& [s, m] : v) rp.add (m);
    }
    o->setProperty ("engine", rp);
    o->setProperty ("vol", (double) hostVol.load());
    const auto s = juce::JSON::toString (juce::var (o.get()), true);
    juce::MemoryOutputStream mo (dest, false);
    mo.writeString (s);
}

void TetraphonProcessor::setStateInformation (const void* data, int size)
{
    juce::MemoryInputStream mi (data, (size_t) size, false);
    const auto v = juce::JSON::parse (mi.readString());
    if (! v.isObject()) return;
    {
        const juce::ScopedLock sl (stateLock);
        projectJson = v.getProperty ("project", "").toString();
        replay.clear(); replaySeq = 0;
    }
    hostVol = (float) (double) v.getProperty ("vol", 1.0);
    if (auto* a = v.getProperty ("engine", {}).getArray())
        for (auto& m : *a) handleUiMessage (m.toString());
    // the editor (if open) reloads the project from the host
    if (auto* ed = dynamic_cast<juce::AudioProcessorEditor*> (getActiveEditor())) ed->postCommandMessage (1);
}

juce::AudioProcessorEditor* TetraphonProcessor::createEditor()
{
#if TP_NO_EDITOR
    return nullptr;
#else
    return new TetraphonEditor (*this);
#endif
}
bool TetraphonProcessor::hasEditor() const
{
#if TP_NO_EDITOR
    return false;
#else
    return true;
#endif
}

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter() { return new TetraphonProcessor(); }
