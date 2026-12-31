#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
OUT="$ROOT/dist"
CONFIG="${1:-$ROOT/spk/dsm-trial-config.json}"
MODE="${2:-dsm-trial}"
case "$MODE" in dsm-trial|trial) ;; *) echo "Use dsm-trial or trial" >&2; exit 1 ;; esac
python3 - "$CONFIG" <<'CHECK'
import json, sys
from urllib.parse import urlparse
with open(sys.argv[1]) as stream:
    config = json.load(stream)
roots = config.get('allowed_roots', [])
if not roots or not all(config.get('file_station_shares', {}).get(r) for r in roots):
    sys.exit('Every root needs a File Station mapping')
if urlparse(config.get('https_origin', '')).scheme != 'https':
    sys.exit('Configure an HTTPS origin')
CHECK
STAGE=$(mktemp -d "${TMPDIR:-/tmp}/duostation.XXXXXXXX")
trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$STAGE/package/app" "$STAGE/scripts" "$STAGE/conf" "$OUT"
cp "$ROOT/spk/INFO" "$STAGE/INFO"
cp "$ROOT/spk/scripts/start-stop-status" "$STAGE/scripts/"
for action in preinst postinst preuninst postuninst preupgrade postupgrade; do
  cp "$ROOT/spk/scripts/lifecycle-noop" "$STAGE/scripts/$action"
done
chmod 755 "$STAGE/scripts/"*
cp "$ROOT/spk/conf/privilege" "$STAGE/conf/privilege"
cp "$ROOT/spk/PACKAGE_ICON.PNG" "$STAGE/PACKAGE_ICON.PNG"
cp "$ROOT/spk/PACKAGE_ICON_256.PNG" "$STAGE/PACKAGE_ICON_256.PNG"
mkdir -p "$STAGE/package/app/web"
cp "$ROOT/app/server.py" "$ROOT/app/filestation.py" "$STAGE/package/app/"
cp -R "$ROOT/app/web/." "$STAGE/package/app/web/"
cp "$CONFIG" "$STAGE/package/config.json"
if [ "$MODE" = "dsm-trial" ]; then
  cp -R "$ROOT/spk/dsm-ui" "$STAGE/package/ui"
  mkdir -p "$STAGE/package/web"
  cp "$ROOT/spk/dsm-web/proxy.conf" "$STAGE/package/web/proxy.conf"
  cp "$ROOT/spk/dsm-web/resource" "$STAGE/conf/resource"
  printf '\ndsmuidir="ui"\ndsmappname="SYNO.SDS.DuoStation.Instance"\ninstuninst_restart_services="nginx.service"\n' >> "$STAGE/INFO"
  sed 's/^os_min_ver=".*"$/os_min_ver="7.2-64570"/' "$STAGE/INFO" > "$STAGE/INFO.new"
  mv "$STAGE/INFO.new" "$STAGE/INFO"
  tar --format ustar -czf "$STAGE/package.tgz" -C "$STAGE/package" app config.json ui web
else
  tar --format ustar -czf "$STAGE/package.tgz" -C "$STAGE/package" app config.json
fi
VERSION=$(sed -n 's/^version="\([^"]*\)"$/\1/p' "$STAGE/INFO")
SUFFIX=""
if [ "$MODE" = "trial" ] || [ "$MODE" = "dsm-trial" ]; then
  SUFFIX="-$MODE"
  case "$CONFIG" in *dsm-full-config.json) SUFFIX="-dsm-full-roots" ;; esac
  if [ "$MODE" = "dsm-trial" ]; then
    sed 's/^adminprotocol="http"$/adminprotocol="https"/; s/^adminport="8310"$/adminport="5001"/' "$STAGE/INFO" > "$STAGE/INFO.trial"
  else
    sed 's/^adminprotocol="http"$/adminprotocol="https"/; s/^adminport="8310"$/adminport="8430"/' "$STAGE/INFO" > "$STAGE/INFO.trial"
  fi
  mv "$STAGE/INFO.trial" "$STAGE/INFO"
fi
tar --format ustar -cf "$OUT/duostation-$VERSION$SUFFIX.spk" -C "$STAGE" INFO package.tgz scripts conf PACKAGE_ICON.PNG PACKAGE_ICON_256.PNG
echo "Built $OUT/duostation-$VERSION$SUFFIX.spk"
