#include "PluginEditor.h"
#include <BinaryData.h>

TetraphonEditor::TetraphonEditor (TetraphonProcessor& p)
    : AudioProcessorEditor (&p), proc (p),
      web (juce::WebBrowserComponent::Options{}
#if JUCE_WINDOWS
               .withBackend (juce::WebBrowserComponent::Options::Backend::webview2)
               .withWinWebView2Options (juce::WebBrowserComponent::Options::WinWebView2{}
                   .withUserDataFolder (TetraphonProcessor::dataFolder().getChildFile ("WebView2")))
#else
               .withBackend (juce::WebBrowserComponent::Options::Backend::defaultBackend)
#endif
               .withNativeIntegrationEnabled()
               .withKeepPageLoadedWhenBrowserIsHidden()
               .withResourceProvider ([this] (const juce::String& url) { return getResource (url); })
               .withEventListener ("tp", [this] (const juce::var& msg)
               {
                   const auto s = msg.toString();
                   if (s.startsWith ("{\"t\":\"hello\"")) { sendHost (true); return; }
                   if (s.startsWith ("{\"t\":\"saveFile\"") || s.startsWith ("{\"t\":\"openFile\"")) { fileRequest (juce::JSON::parse (s)); return; }
                   proc.handleUiMessage (s);
               }))
{
    proc.takeEventsJson();                                  // drop events queued while no editor was open
    addAndMakeVisible (web);
    setResizable (true, true);
    getConstrainer()->setFixedAspectRatio (1070.0 / 670.0); // the panel keeps its proportions
    setResizeLimits (640, 401, 2568, 1608);
    setSize (1177, 737);
    web.goToURL (juce::WebBrowserComponent::getResourceProviderRoot() + "index.html");
    startTimerHz (60);
}

void TetraphonEditor::resized() { web.setBounds (getLocalBounds()); }

void TetraphonEditor::sendHost (bool withLibrary)
{
    juce::DynamicObject::Ptr h = new juce::DynamicObject();
    const auto st = proc.getProjectJson();
    if (st.isNotEmpty()) h->setProperty ("state", st);
    if (withLibrary) { const auto lib = proc.getLibraryJson(); if (lib.isNotEmpty()) h->setProperty ("lib", lib); }
    h->setProperty ("native", proc.wrapperType == juce::AudioProcessor::wrapperType_Standalone ? "app" : "plugin");
    juce::DynamicObject::Ptr o = new juce::DynamicObject();
    o->setProperty ("host", juce::var (h.get()));
    emit (juce::var (o.get()));
}

// project / pattern / preset files (SYSEX DUMP, export / import) through the native dialogs
void TetraphonEditor::fileRequest (const juce::var& m)
{
    const bool save = m.getProperty ("t", "").toString() == "saveFile";
    const auto dir = juce::File::getSpecialLocation (juce::File::userDocumentsDirectory);
    if (save)
    {
        const auto data = m.getProperty ("d", "").toString();
        chooser = std::make_unique<juce::FileChooser> ("Save", dir.getChildFile (juce::File::createLegalFileName (m.getProperty ("name", "tetraphon.json").toString())), "*.json");
        chooser->launchAsync (juce::FileBrowserComponent::saveMode | juce::FileBrowserComponent::canSelectFiles | juce::FileBrowserComponent::warnAboutOverwriting,
                              [data] (const juce::FileChooser& fc) { const auto f = fc.getResult(); if (f != juce::File()) f.replaceWithText (data); });
    }
    else
    {
        chooser = std::make_unique<juce::FileChooser> ("Open", dir, "*.json");
        chooser->launchAsync (juce::FileBrowserComponent::openMode | juce::FileBrowserComponent::canSelectFiles, [this] (const juce::FileChooser& fc)
        {
            const auto f = fc.getResult(); if (! f.existsAsFile() || f.getSize() > 64 * 1024 * 1024) return;
            juce::DynamicObject::Ptr h = new juce::DynamicObject(); h->setProperty ("file", f.loadFileAsString());
            juce::DynamicObject::Ptr o = new juce::DynamicObject(); o->setProperty ("host", juce::var (h.get()));
            emit (juce::var (o.get()));
        });
    }
}

void TetraphonEditor::handleCommandMessage (int id) { if (id == 1) sendHost (false); }

void TetraphonEditor::timerCallback()
{
    const auto ev = proc.takeEventsJson();
    if (ev.isNotEmpty())
    {
        juce::DynamicObject::Ptr o = new juce::DynamicObject();
        o->setProperty ("ev", ev);
        emit (juce::var (o.get()));
    }
    auto mm = proc.takeMidiForUi();
    if (const int c = proc.takeHostTransportChange(); c != 0 || ! mm.isEmpty())
    {
        juce::DynamicObject::Ptr h = new juce::DynamicObject();
        if (c != 0) h->setProperty ("transport", c > 0 ? 1 : 0);
        if (! mm.isEmpty()) h->setProperty ("midi", mm);
        juce::DynamicObject::Ptr o = new juce::DynamicObject();
        o->setProperty ("host", juce::var (h.get()));
        emit (juce::var (o.get()));
    }
}

// files of the web UI, embedded as binary data (same files as the browser build)
std::optional<juce::WebBrowserComponent::Resource> TetraphonEditor::getResource (const juce::String& url)
{
    auto path = url.upToFirstOccurrenceOf ("?", false, false).fromLastOccurrenceOf ("/", false, false);
    if (path.isEmpty()) path = "index.html";
    if (path == "tpengine.js")
    {   // the WebAssembly engine is only for the browser build; the native engine runs here
        const juce::String stub ("var TP_WASM = '';\n");
        std::vector<std::byte> b ((size_t) stub.getNumBytesAsUTF8());
        std::memcpy (b.data(), stub.toRawUTF8(), b.size());
        return juce::WebBrowserComponent::Resource { std::move (b), "text/javascript" };
    }
    int size = 0;
    const auto res = path.replaceCharacter ('.', '_').replaceCharacter ('-', '_');
    if (const char* data = BinaryData::getNamedResource (res.toRawUTF8(), size))
    {
        std::vector<std::byte> b ((size_t) size);
        std::memcpy (b.data(), data, b.size());
        const auto mime = path.endsWith (".html") ? "text/html" : path.endsWith (".js") ? "text/javascript"
                        : path.endsWith (".json") ? "application/json" : path.endsWith (".css") ? "text/css"
                        : path.endsWith (".png") ? "image/png" : path.endsWith (".svg") ? "image/svg+xml" : "application/octet-stream";
        return juce::WebBrowserComponent::Resource { std::move (b), mime };
    }
    return std::nullopt;
}
