#!/bin/zsh
# Builds mac/build/PinG.app from the web game in the parent folder.
set -e
cd "$(dirname "$0")"
APP=build/PinG.app
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/web" build/PinG.iconset
cp ../index.html ../{version,samples,beat,audio,game}.js ../version.json ../icon.png "$APP/Contents/Resources/web/"
for s in 16 32 128 256 512; do
  sips -z $s $s ../icon.png --out build/PinG.iconset/icon_${s}x${s}.png >/dev/null
  sips -z $((s*2)) $((s*2)) ../icon.png --out build/PinG.iconset/icon_${s}x${s}@2x.png >/dev/null
done
iconutil -c icns build/PinG.iconset -o "$APP/Contents/Resources/PinG.icns"
VERSION=$(sed -nE "s/.*'(.*)'.*/\1/p" ../version.js)
# the web files may be ahead of the last version offered to the apps
sed -i '' -E "s/(\"version\": )\"[^\"]+\"/\1\"$VERSION\"/" "$APP/Contents/Resources/web/version.json"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>PinG</string>
<key>CFBundleExecutable</key><string>PinG</string>
<key>CFBundleIdentifier</key><string>com.chs.ping</string>
<key>CFBundleIconFile</key><string>PinG</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$VERSION</string>
<key>CFBundleVersion</key><string>$(date +%Y%m%d%H%M)</string>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>LSApplicationCategoryType</key><string>public.app-category.music-games</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
swiftc -O -swift-version 5 -target arm64-apple-macos14.0 main.swift Pads.swift -o "$APP/Contents/MacOS/PinG"
codesign --force --sign - "$APP"
echo "Built $APP"
