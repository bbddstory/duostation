#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
APP="$ROOT/outputs/DuoStation Media Opener.app"
mkdir -p "$APP/Contents/MacOS"
swiftc -module-cache-path "${TMPDIR:-/tmp}/duostation-swift-cache" "$ROOT/mac-helper/main.swift" -o "$APP/Contents/MacOS/DuoStation Media Opener"
cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>DuoStation Media Opener</string>
<key>CFBundleDisplayName</key><string>DuoStation Media Opener</string>
<key>CFBundleExecutable</key><string>DuoStation Media Opener</string>
<key>CFBundleIdentifier</key><string>local.duostation.media-opener</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSUIElement</key><true/>
<key>NSHighResolutionCapable</key><true/>
<key>CFBundleURLTypes</key><array><dict>
<key>CFBundleURLName</key><string>local.duostation.media-opener</string>
<key>CFBundleURLSchemes</key><array><string>duostation-open</string></array>
</dict></array>
</dict></plist>
PLIST
codesign --force --sign - "$APP"
ditto -c -k --keepParent "$APP" "$ROOT/outputs/DuoStation-Media-Opener.zip"
echo "Built $ROOT/outputs/DuoStation-Media-Opener.zip"
