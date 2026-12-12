#!/bin/bash
# Tetraphon native app + plugins for macOS (Standalone, AU, VST3; AUv3 needs a signing team) and iPad.
# Usage: ./build-mac.sh                     -> Release build of Standalone + AU + VST3
#        INSTALL_USER=1 ./build-mac.sh      -> also copies AU / VST3 into ~/Library/Audio/Plug-Ins and the app into ~/Applications
#        PKG=1 ./build-mac.sh               -> also makes an installer package build-mac/Tetraphon.pkg
#        TEAM=XXXXXXXXXX ./build-mac.sh ios -> iPad build (Standalone + AUv3) signed with your team
set -e
cd "$(dirname "$0")"
HERE="$(pwd)"
if ! command -v cmake >/dev/null; then
  if [ ! -x "$HERE/.tools/cmake/CMake.app/Contents/bin/cmake" ]; then
    mkdir -p .tools && cd .tools
    curl -L -o cmake.tgz https://github.com/Kitware/CMake/releases/download/v3.31.6/cmake-3.31.6-macos-universal.tar.gz
    tar xzf cmake.tgz && mv cmake-3.31.6-macos-universal cmake && rm cmake.tgz && cd "$HERE"
  fi
  export PATH="$HERE/.tools/cmake/CMake.app/Contents/bin:$PATH"
fi
[ -d JUCE ] || git clone --depth 1 -b 9.0.7 https://github.com/juce-framework/JUCE.git JUCE
if [ "$1" = "ios" ]; then
  [ -n "$TEAM" ] || { echo "Set TEAM to your Apple developer team id (Xcode > Settings > Accounts)"; exit 1; }
  cmake -B build-ios -G Xcode -DJUCE_DIR="$HERE/JUCE" -DCMAKE_SYSTEM_NAME=iOS -DCMAKE_OSX_DEPLOYMENT_TARGET=16.0 \
        -DCMAKE_XCODE_ATTRIBUTE_DEVELOPMENT_TEAM="$TEAM" -DCMAKE_XCODE_ATTRIBUTE_CODE_SIGN_STYLE=Automatic
  cmake --build build-ios --config Release -- -allowProvisioningUpdates
  echo "Built: build-ios/Tetraphon_artefacts/Release/Standalone/Tetraphon.app (+ AUv3 inside). Install: Xcode > Devices, or"
  echo "  xcrun devicectl device install app --device <iPad id> build-ios/Tetraphon_artefacts/Release/Standalone/Tetraphon.app"
  exit 0
fi
cmake -B build-mac -G Xcode -DJUCE_DIR="$HERE/JUCE" -DCMAKE_XCODE_ATTRIBUTE_CODE_SIGN_IDENTITY="-"
cmake --build build-mac --config Release --target Tetraphon_Standalone Tetraphon_AU Tetraphon_VST3
A=build-mac/Tetraphon_artefacts/Release
if [ "${INSTALL_USER:-0}" = "1" ]; then
  mkdir -p ~/Library/Audio/Plug-Ins/Components ~/Library/Audio/Plug-Ins/VST3 ~/Applications
  rm -rf ~/Library/Audio/Plug-Ins/Components/Tetraphon.component ~/Library/Audio/Plug-Ins/VST3/Tetraphon.vst3 ~/Applications/Tetraphon.app
  cp -R "$A/AU/Tetraphon.component" ~/Library/Audio/Plug-Ins/Components/
  cp -R "$A/VST3/Tetraphon.vst3" ~/Library/Audio/Plug-Ins/VST3/
  cp -R "$A/Standalone/Tetraphon.app" ~/Applications/
  killall -9 AudioComponentRegistrar 2>/dev/null || true
fi
if [ "${PKG:-0}" = "1" ]; then
  R=build-mac/pkgroot; rm -rf "$R" build-mac/*.pkg
  mkdir -p "$R/app/Applications" "$R/au/Library/Audio/Plug-Ins/Components" "$R/vst3/Library/Audio/Plug-Ins/VST3"
  cp -R "$A/Standalone/Tetraphon.app" "$R/app/Applications/"
  cp -R "$A/AU/Tetraphon.component" "$R/au/Library/Audio/Plug-Ins/Components/"
  cp -R "$A/VST3/Tetraphon.vst3" "$R/vst3/Library/Audio/Plug-Ins/VST3/"
  pkgbuild --root "$R/app" --identifier com.tetraphon.app --version 0.1 --install-location / build-mac/app.pkg
  pkgbuild --root "$R/au" --identifier com.tetraphon.au --version 0.1 --install-location / build-mac/au.pkg
  pkgbuild --root "$R/vst3" --identifier com.tetraphon.vst3 --version 0.1 --install-location / build-mac/vst3.pkg
  productbuild --package build-mac/app.pkg --package build-mac/au.pkg --package build-mac/vst3.pkg build-mac/Tetraphon.pkg
  echo "Installer: build-mac/Tetraphon.pkg (unsigned: right-click > Open the first time)"
fi
echo "Built: $A"
