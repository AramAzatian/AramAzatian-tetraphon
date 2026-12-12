// Tetraphon — editor: the panel UI (web/index.html + scripts) in a WebView, wired to the native engine.
#pragma once
#include <juce_gui_extra/juce_gui_extra.h>
#include "PluginProcessor.h"

class TetraphonEditor : public juce::AudioProcessorEditor, private juce::Timer
{
public:
    explicit TetraphonEditor (TetraphonProcessor&);
    ~TetraphonEditor() override = default;
    void resized() override;
    void paint (juce::Graphics& g) override { g.fillAll (juce::Colour (0xff0c0c0d)); }
    void handleCommandMessage (int id) override;             // 1: session state changed -> resend the project
private:
    void timerCallback() override;
    void sendHost (bool withLibrary);
    void fileRequest (const juce::var& msg);
    std::unique_ptr<juce::FileChooser> chooser;
    void emit (const juce::var& v) { web.emitEventIfBrowserIsVisible ("tphost", v); }
    std::optional<juce::WebBrowserComponent::Resource> getResource (const juce::String& url);
    TetraphonProcessor& proc;
    juce::WebBrowserComponent web;
    int lastTransport = 0;
    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (TetraphonEditor)
};
