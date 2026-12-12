// Bridge test: drives the plugin processor (no editor) with UI messages captured from the real interface
// (tools/capture_msgs.mjs), then checks audio, UI events, MIDI out, state save / restore, sample-rate rebuilds,
// host transport and malformed messages.  Usage: TetraphonBridgeTest [msgs.txt] [out.wav]
#include "PluginProcessor.h"
#include <juce_audio_formats/juce_audio_formats.h>

static int fails = 0, passes = 0;
#define CHECK(c, ...) do { if (c) ++passes; else { ++fails; std::printf ("  FAIL line %d: ", __LINE__); std::printf (__VA_ARGS__); std::printf ("\n"); } } while (0)

struct FakeHead : juce::AudioPlayHead
{
    bool playing = false; double ppq = 0, bpm = 120;
    juce::Optional<PositionInfo> getPosition() const override
    { PositionInfo p; p.setIsPlaying (playing); p.setPpqPosition (ppq); p.setBpm (bpm); return p; }
};

static double renderSec (TetraphonProcessor& p, double sr, double sec, int block, juce::AudioBuffer<float>* keep = nullptr, int* events = nullptr, FakeHead* head = nullptr)
{
    const int total = (int) (sr * sec);
    juce::AudioBuffer<float> blk (p.getTotalNumOutputChannels(), block); juce::MidiBuffer midi;
    if (keep) keep->setSize (2, total);
    double e = 0;
    for (int i = 0; i < total; i += block)
    {
        const int n = juce::jmin (block, total - i);
        blk.setSize (blk.getNumChannels(), n, false, false, true); blk.clear(); midi.clear();
        p.processBlock (blk, midi);
        if (head && head->playing) head->ppq += n / sr * head->bpm / 60.0;
        for (int c = 0; c < 2; ++c) { e += std::pow (blk.getRMSLevel (c, 0, n), 2) * n; if (keep) keep->copyFrom (c, i, blk, c, 0, n); }
        for (int c = 0; c < 2; ++c) for (int k = 0; k < n; ++k) if (! std::isfinite (blk.getSample (c, k))) return -1;
        if (events) { auto s = p.takeEventsJson(); *events += s.length(); }
    }
    return std::sqrt (e / (2.0 * total));
}

int main (int argc, char** argv)
{
    juce::ScopedJuceInitialiser_GUI init;
    const juce::File msgFile (argc > 1 && *argv[1] ? juce::String (argv[1]) : juce::String (TP_TEST_MSGS));
    juce::StringArray lines; lines.addLines (msgFile.loadFileAsString()); lines.removeEmptyStrings();
    std::printf ("%d captured UI messages\n", lines.size());
    CHECK (lines.size() > 3, "messages loaded from %s", msgFile.getFullPathName().toRawUTF8());

    juce::MemoryBlock saved;
    {
        TetraphonProcessor p;
        p.setRateAndBufferSizeDetails (44100, 512); p.prepareToPlay (44100, 512);
        for (auto& l : lines) p.handleUiMessage (l);
        p.handleUiMessage ("{\"t\":\"play\"}");
        juce::AudioBuffer<float> out; int ev = 0;
        const auto t0 = juce::Time::getMillisecondCounterHiRes();
        const double rms = renderSec (p, 44100, 8.0, 512, &out, &ev);
        const auto ms = juce::Time::getMillisecondCounterHiRes() - t0;
        std::printf ("rendered 8 s in %.0f ms (%.1f%% of realtime), rms %.4f, %d bytes of UI events\n", ms, ms / 80.0, rms, ev);
        CHECK (rms > 0.005, "demo project plays (rms %.4f)", rms);
        CHECK (ev > 1000, "engine sends UI events");
        if (argc > 2)
        {
            juce::WavAudioFormat wav; juce::File f (argv[2]); f.deleteFile();
            auto os = std::unique_ptr<juce::OutputStream> (new juce::FileOutputStream (f));
            if (auto w = wav.createWriterFor (os, juce::AudioFormatWriterOptions{}.withSampleRate (44100).withNumChannels (2).withBitsPerSample (24)))
                w->writeFromAudioSampleBuffer (out, 0, out.getNumSamples());
        }
        // state for the restore test
        p.handleUiMessage ("{\"t\":\"state\",\"d\":\"{\\\"name\\\":\\\"TEST\\\"}\"}");
        p.getStateInformation (saved);
        CHECK (saved.getSize() > 1000, "session state saved (%d bytes)", (int) saved.getSize());

        // sample-rate change: the engine is rebuilt and the cached state replayed
        p.prepareToPlay (96000, 256);
        p.handleUiMessage ("{\"t\":\"play\"}");
        const double r96 = renderSec (p, 96000, 3.0, 256);
        CHECK (r96 > 0.005, "plays again after 44.1 -> 96 kHz rebuild (rms %.4f)", r96);
        p.prepareToPlay (22050, 4096);
        p.handleUiMessage ("{\"t\":\"play\"}");
        const double r22 = renderSec (p, 22050, 3.0, 4096);
        CHECK (r22 > 0.005, "plays after 22.05 kHz / 4096 block rebuild (rms %.4f)", r22);

        // live notes, retrig mode, MIDI-in note on the auto channel, stop
        p.handleUiMessage ("{\"t\":\"stop\"}");
        renderSec (p, 22050, 1.0, 512);
        p.handleUiMessage ("{\"t\":\"note\",\"tr\":3,\"n\":60,\"v\":100,\"on\":1,\"rr\":10}");
        const double rl = renderSec (p, 22050, 1.0, 512);
        p.handleUiMessage ("{\"t\":\"note\",\"tr\":3,\"n\":60,\"v\":0,\"on\":0}");
        CHECK (rl > 0.001, "live note through the bridge (rms %.4f)", rl);

        // malformed / hostile messages must be ignored
        const char* bad[] = { "", "{", "null", "[]", "{\"t\":5}", "{\"t\":\"pat\",\"i\":9999,\"d\":{}}", "{\"t\":\"pat\",\"i\":-3,\"d\":7}",
                              "{\"t\":\"p\",\"tr\":99,\"k\":\"ffrq\",\"v\":1e30}", "{\"t\":\"note\",\"tr\":-50,\"n\":999,\"v\":-1}", "{\"t\":\"chain\",\"l\":[1,2,null,\"x\"]}",
                              "{\"t\":\"midi\",\"b\":[144,200,300,400,500]}", "{\"t\":\"sel\",\"i\":100000}", "{\"t\":\"bpm\",\"v\":-5}", "{\"t\":\"hostvol\",\"v\":\"x\"}" };
        for (auto* b : bad) p.handleUiMessage (b);
        juce::Random rnd (7);
        for (int i = 0; i < 3000; ++i)
        {   // mutate captured messages
            auto s = lines[rnd.nextInt (lines.size())];
            if (s.length() > 20000) continue;
            for (int k = 0; k < 4; ++k) { const int at = rnd.nextInt (juce::jmax (1, s.length())); s = s.substring (0, at) + juce::String::charToString ((juce::juce_wchar) (32 + rnd.nextInt (90))) + s.substring (at + 1); }
            p.handleUiMessage (s);
            if (i % 100 == 0) renderSec (p, 22050, 0.05, 512);
        }
        const double rf = renderSec (p, 22050, 1.0, 512);
        CHECK (rf >= 0, "audio stays finite after fuzzing");
    }
    {   // DAW session reopen: the saved state renders without the editor
        TetraphonProcessor p;
        p.setRateAndBufferSizeDetails (48000, 512); p.prepareToPlay (48000, 512);
        p.setStateInformation (saved.getData(), (int) saved.getSize());
        CHECK (p.getProjectJson().contains ("TEST"), "UI project restored from the session");
        FakeHead head; head.playing = true; head.bpm = 100; p.setPlayHead (&head);
        const double r = renderSec (p, 48000, 3.0, 512, nullptr, nullptr, &head);
        CHECK (r > 0.005, "restored session plays with the host transport (rms %.4f)", r);
        head.playing = false; renderSec (p, 48000, 2.0, 512, nullptr, nullptr, &head);
        const double tail = renderSec (p, 48000, 3.0, 512, nullptr, nullptr, &head);
        CHECK (tail < r * 0.2, "host stop stops the sequencer (rms after stop %.5f)", tail);
        CHECK (p.takeHostTransportChange() != 0, "host transport change reported to the UI");
        // seek: jump the host position while playing
        head.playing = true; head.ppq = 37.5; const double rs = renderSec (p, 48000, 2.0, 333, nullptr, nullptr, &head);
        CHECK (rs > 0.005, "host seek keeps playing (rms %.4f)", rs);
        p.setPlayHead (nullptr);
    }
    {   // aux output bus + external input
        TetraphonProcessor p;
        auto l = p.getBusesLayout();
        for (auto& b : l.outputBuses) b = juce::AudioChannelSet::stereo();
        for (auto& b : l.inputBuses) b = juce::AudioChannelSet::stereo();
        CHECK (p.setBusesLayout (l), "aux out + input layout accepted");
        p.setRateAndBufferSizeDetails (48000, 512); p.prepareToPlay (48000, 512);
        for (auto& m : lines) p.handleUiMessage (m);
        juce::AudioBuffer<float> blk (juce::jmax (p.getTotalNumInputChannels(), p.getTotalNumOutputChannels()), 512); juce::MidiBuffer midi;
        p.handleUiMessage ("{\"t\":\"stop\"}");
        p.handleUiMessage ("{\"t\":\"kp\",\"k\":\"inl\",\"v\":110}");   // KIT input level (12.9), 0 in the demo kit
        double e = 0;
        for (int i = 0; i < 100; ++i)
        {   // feed a 440 Hz sine into the input bus; the default routing sends INPUT to the main mix
            blk.clear();
            for (int c = 0; c < 2; ++c) for (int k = 0; k < 512; ++k) blk.setSample (c, k, 0.3f * std::sin ((float) (i * 512 + k) * 440.0f * 6.2831853f / 48000.0f));
            p.processBlock (blk, midi);
            e += blk.getRMSLevel (0, 0, 512);
        }
        CHECK (e / 100 > 0.01, "external input reaches the main output (%.4f)", e / 100);
    }
    std::printf ("\n%d passed, %d failed\n", passes, fails);
    return fails ? 1 : 0;
}
