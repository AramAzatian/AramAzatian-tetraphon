# Tetraphon — JUCE app + plugin (Standalone, AU, VST3; iPad: Standalone + AUv3).
# Configure:  cmake -B build -DJUCE_DIR=/path/to/JUCE            (or let it download JUCE 9.0.7)
# Mac:        ./build-mac.sh            iPad: TEAM=XXXXXXXXXX ./build-mac.sh ios
# Windows:    cmake -B build -A x64 -DWEBVIEW2_DIR=...; cmake --build build --config Release   (see .github/workflows)
cmake_minimum_required(VERSION 3.22)
project(Tetraphon VERSION 0.1.0 LANGUAGES C CXX)
set(CMAKE_CXX_STANDARD 17)
if(APPLE)
  if(CMAKE_SYSTEM_NAME STREQUAL "iOS")
    set(CMAKE_OSX_DEPLOYMENT_TARGET "16.0" CACHE STRING "")
  else()
    set(CMAKE_OSX_DEPLOYMENT_TARGET "12.0" CACHE STRING "")
    set(CMAKE_OSX_ARCHITECTURES "arm64;x86_64" CACHE STRING "")
  endif()
endif()

if(DEFINED JUCE_DIR)
  add_subdirectory(${JUCE_DIR} juce)
else()
  include(FetchContent)
  FetchContent_Declare(juce GIT_REPOSITORY https://github.com/juce-framework/JUCE.git GIT_TAG 9.0.7 GIT_SHALLOW TRUE)
  FetchContent_MakeAvailable(juce)
endif()

set(TP_FORMATS Standalone VST3)
if(APPLE)
  if(CMAKE_SYSTEM_NAME STREQUAL "iOS")
    set(TP_FORMATS Standalone AUv3)
  else()
    set(TP_FORMATS Standalone AU VST3)
    if(CMAKE_GENERATOR STREQUAL "Xcode")
      list(APPEND TP_FORMATS AUv3)
    endif()
  endif()
endif()
if(TP_FORMATS_OVERRIDE)
  set(TP_FORMATS ${TP_FORMATS_OVERRIDE})
endif()

# the browser UI files, served to the WebView from memory
juce_add_binary_data(TetraphonData SOURCES
  ../web/index.html ../web/fonts.css ../web/model.js ../web/audio.js ../web/midi.js ../web/ui.js ../web/keys.js ../web/menus.js
  ../web/factory.js ../web/app.js ../web/params.json)
set(TP_CORE ../core/Engine.cpp ../core/Synth.cpp ../core/Model.cpp)

option(TP_TESTS_ONLY "Only the console bridge test (CI / Linux without GTK / WebKit)" OFF)
if(NOT TP_TESTS_ONLY)
juce_add_plugin(Tetraphon
  COMPANY_NAME "Tetraphon"
  BUNDLE_ID "com.tetraphon.synth"
  PLUGIN_MANUFACTURER_CODE Ttph
  PLUGIN_CODE Tph4
  PRODUCT_NAME "Tetraphon"
  ICON_BIG "${CMAKE_CURRENT_SOURCE_DIR}/icon.png"
  ICON_SMALL "${CMAKE_CURRENT_SOURCE_DIR}/icon.png"
  IS_SYNTH TRUE
  NEEDS_MIDI_INPUT TRUE
  NEEDS_MIDI_OUTPUT TRUE
  IS_MIDI_EFFECT FALSE
  EDITOR_WANTS_KEYBOARD_FOCUS TRUE
  NEEDS_WEBVIEW2 TRUE
  NEEDS_WEB_BROWSER TRUE
  MICROPHONE_PERMISSION_ENABLED TRUE
  MICROPHONE_PERMISSION_TEXT "Tetraphon can process the audio input through its effects (INPUT L/R)."
  REQUIRES_FULL_SCREEN FALSE
  IPAD_SCREEN_ORIENTATIONS UIInterfaceOrientationLandscapeLeft UIInterfaceOrientationLandscapeRight
  BACKGROUND_AUDIO_ENABLED TRUE
  AU_MAIN_TYPE kAudioUnitType_MusicDevice
  VST3_CATEGORIES Instrument Synth
  FORMATS ${TP_FORMATS})

target_sources(Tetraphon PRIVATE Source/PluginProcessor.cpp Source/PluginEditor.cpp Source/StandaloneApp.cpp ${TP_CORE})
# macOS / Windows: own standalone shell (native title bar, Options in the menu bar)
if((APPLE AND NOT CMAKE_SYSTEM_NAME STREQUAL "iOS") OR WIN32)
  target_compile_definitions(Tetraphon PUBLIC JUCE_USE_CUSTOM_PLUGIN_STANDALONE_APP=1)
endif()
target_include_directories(Tetraphon PRIVATE ../core)
target_compile_definitions(Tetraphon PUBLIC
  JUCE_WEB_BROWSER=1 JUCE_USE_CURL=0 JUCE_VST3_CAN_REPLACE_VST2=0 JUCE_DISPLAY_SPLASH_SCREEN=0
  JUCE_USE_WIN_WEBVIEW2_WITH_STATIC_LINKING=1)
target_link_libraries(Tetraphon PRIVATE TetraphonData
  juce::juce_audio_utils juce::juce_gui_extra
  PUBLIC juce::juce_recommended_config_flags)
endif()

# Bridge test (desktop): drives the processor with UI messages captured from the web UI, no editor.
option(TP_BUILD_TESTS "Build the bridge test" OFF)
if(TP_BUILD_TESTS)
  juce_add_console_app(TetraphonBridgeTest PRODUCT_NAME "TetraphonBridgeTest")
  target_sources(TetraphonBridgeTest PRIVATE test/BridgeTest.cpp Source/PluginProcessor.cpp ${TP_CORE})
  target_include_directories(TetraphonBridgeTest PRIVATE ../core Source)
  target_compile_definitions(TetraphonBridgeTest PRIVATE TP_NO_EDITOR=1 JUCE_WEB_BROWSER=0 JUCE_USE_CURL=0
    JucePlugin_Name="Tetraphon" JucePlugin_Build_Standalone=0
    TP_TEST_MSGS="${CMAKE_CURRENT_SOURCE_DIR}/test/demo_msgs.txt")
  target_link_libraries(TetraphonBridgeTest PRIVATE TetraphonData juce::juce_audio_utils PUBLIC juce::juce_recommended_config_flags)
endif()
