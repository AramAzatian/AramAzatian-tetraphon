// Desktop standalone shell with native window chrome.
// macOS: traffic lights + "Options" in the system menu bar. Windows: standard title bar + menu bar under it.
#include <juce_audio_utils/juce_audio_utils.h>
#include <juce_gui_extra/juce_gui_extra.h>

#if (JUCE_MAC || JUCE_WINDOWS || TP_TEST_CUSTOM_APP) && JucePlugin_Build_Standalone && JUCE_USE_CUSTOM_PLUGIN_STANDALONE_APP
#include <juce_audio_plugin_client/Standalone/juce_StandaloneFilterWindow.h>

namespace tpapp
{
using namespace juce;

class MacWindow final : public StandaloneFilterWindow
{
public:
    MacWindow (const String& title, Colour bg, std::unique_ptr<StandalonePluginHolder> h)
        : StandaloneFilterWindow (title, bg, std::move (h))
    {
        for (auto* c : getChildren())                       // JUCE's in-window "Options" button: the menu bar has it now
            if (auto* b = dynamic_cast<TextButton*> (c))
                b->setVisible (false);
        setTitleBarButtonsRequired (DocumentWindow::allButtons, true);
        setUsingNativeTitleBar (true);
        setResizable (true, false);
    }
    void resized() override
    {
        StandaloneFilterWindow::resized();
        for (auto* c : getChildren())
            if (auto* b = dynamic_cast<TextButton*> (c))
                b->setVisible (false);
    }
};

class App final : public JUCEApplication, private MenuBarModel
{
public:
    App()
    {
        PropertiesFile::Options o;
        o.applicationName = CharPointer_UTF8 (JucePlugin_Name);
        o.filenameSuffix = ".settings";
        o.osxLibrarySubFolder = "Application Support";
        o.folderName = "";
        props.setStorageParameters (o);
    }
    const String getApplicationName() override           { return CharPointer_UTF8 (JucePlugin_Name); }
    const String getApplicationVersion() override        { return JucePlugin_VersionString; }
    bool moreThanOneInstanceAllowed() override           { return false; }
    void anotherInstanceStarted (const String&) override {}

    void initialise (const String&) override
    {
        auto holder = std::make_unique<StandalonePluginHolder> (props.getUserSettings(), false, String{}, nullptr,
                                                                Array<StandalonePluginHolder::PluginInOuts>{}, false);
        window = std::make_unique<MacWindow> (getApplicationName(), Colour (0xff0c0c0d), std::move (holder));
        window->setVisible (true);
        PopupMenu extra;
        extra.addItem (101, "Audio/MIDI Settings...");
       #if JUCE_MAC
        MenuBarModel::setMacMainMenu (this, &extra);
       #else
        window->setMenuBar (this);
       #endif
    }
    void shutdown() override
    {
       #if JUCE_MAC
        MenuBarModel::setMacMainMenu (nullptr);
       #else
        if (window != nullptr) window->setMenuBar (nullptr);
       #endif
        window = nullptr;
        props.saveIfNeeded();
    }
    void systemRequestedQuit() override
    {
        if (window != nullptr) window->pluginHolder->savePluginState();
        if (ModalComponentManager::getInstance()->cancelAllModalComponents())
            Timer::callAfterDelay (100, [] { if (auto* a = JUCEApplicationBase::getInstance()) a->systemRequestedQuit(); });
        else
            quit();
    }

private:
    StringArray getMenuBarNames() override { return { "Options" }; }
    PopupMenu getMenuForIndex (int, const String&) override
    {
        PopupMenu m;
        m.addItem (1, "Audio/MIDI Settings...");
        m.addSeparator();
        m.addItem (2, "Save Current State...");
        m.addItem (3, "Load a Saved State...");
        m.addSeparator();
        m.addItem (4, "Reset to Default State");
        return m;
    }
    void menuItemSelected (int id, int) override
    {
        if (window == nullptr) return;
        window->handleMenuResult (id == 101 ? 1 : id);
    }

    ApplicationProperties props;
    std::unique_ptr<MacWindow> window;
};
} // namespace tpapp

juce::JUCEApplicationBase* juce_CreateApplication() { return new tpapp::App(); }
#endif
