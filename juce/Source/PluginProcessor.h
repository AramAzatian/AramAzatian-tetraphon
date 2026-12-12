// Tetraphon — JUCE audio processor: hosts the native engine (core/Engine) through the same message bridge the browser
// build uses (core/Bridge.h). The WebView UI owns the project model and sends JSON messages; the engine answers with
// UI events (playhead, trig flashes, recording, voices).
#pragma once
#include <juce_audio_utils/juce_audio_utils.h>
#include "Engine.h"
#include "Bridge.h"
#include <map>

class TetraphonProcessor : public juce::AudioProcessor, private juce::Timer
{
public:
    TetraphonProcessor();
    ~TetraphonProcessor() override;

    void prepareToPlay (double sampleRate, int samplesPerBlock) override;
    void releaseResources() override {}
    bool isBusesLayoutSupported (const BusesLayout&) const override;
    void processBlock (juce::AudioBuffer<float>&, juce::MidiBuffer&) override;

    juce::AudioProcessorEditor* createEditor() override;
    bool hasEditor() const override;
    const juce::String getName() const override { return JucePlugin_Name; }
    bool acceptsMidi() const override { return true; }
    bool producesMidi() const override { return true; }     // MIDI machine tracks (chapter 14) send to the host
    bool isMidiEffect() const override { return false; }
    double getTailLengthSeconds() const override { return 6.0; }
    int getNumPrograms() override { return 1; }
    int getCurrentProgram() override { return 0; }
    void setCurrentProgram (int) override {}
    const juce::String getProgramName (int) override { return {}; }
    void changeProgramName (int, const juce::String&) override {}
    void getStateInformation (juce::MemoryBlock&) override;
    void setStateInformation (const void*, int) override;

    // ---- message thread ----
    void handleUiMessage (const juce::String& json);        // one UI message ({t:...})
    juce::String takeEventsJson();                          // "[[type,a,b,c,d,e],...]" or empty
    juce::String getProjectJson() const { const juce::ScopedLock sl (stateLock); return projectJson; }
    juce::String getLibraryJson() const;
    int takeHostTransportChange() { return hostTransportChange.exchange (0); }   // +1 play, -1 stop
    juce::Array<juce::var> takeMidiForUi();
    bool isHostDriven() const { return hostDriven.load(); }
    static juce::File dataFolder();                          // Application Support / AppData folder of the app
    int activeVoices() const { return engine ? engine->activeVoiceCount() : 0; }
    double engineSampleRate() const { return currentSR; }

private:
    static BusesProperties buses();
    void timerCallback() override;
    void buildEngine (double sr);                            // message thread; replays the cached state
    void cacheMessage (const std::string& key, const juce::String& msg);
    static std::string cacheKey (const juce::var& m);       // "" for transient messages (notes, transport, ...)

    std::unique_ptr<tp::Engine> engine;
    std::unique_ptr<tp::Bridge> bridge;
    juce::CriticalSection engineLock;                       // message thread: engine / bridge swaps and handle()
    juce::SpinLock audioLock;                               // held by the audio thread while it renders
    double currentSR = 0;
    std::vector<float> inScratch[2];
    std::string paramsJson;

    // State replay: the latest message of every stateful kind (patterns, globals, sounds, levels, knob values,
    // selection, mutes, tempo ...). It restores the engine after a sample-rate change and when a DAW session is
    // reopened before the editor is shown. Ordered by arrival so later knob turns win over older pattern uploads.
    std::map<std::string, std::pair<juce::uint64, juce::String>> replay;
    juce::uint64 replaySeq = 0;
    mutable juce::CriticalSection stateLock;
    juce::String projectJson;                                // the UI's full project (saved with the session)
    juce::String libraryJson;                                // presets / kits / projects library (shared file)
    bool libDirty = false, projDirty = false;

    std::atomic<float> hostVol { 1.0f };                     // MAIN VOLUME (does not affect the stored project)
    float volSmooth = 1.0f;
    std::atomic<bool> hostDriven { false }, hostWasPlaying { false };
    std::atomic<int> hostTransportChange { 0 };
    juce::AbstractFifo midiToUi { 256 }; juce::uint32 midiUiBuf[256] = {};
    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (TetraphonProcessor)
};
