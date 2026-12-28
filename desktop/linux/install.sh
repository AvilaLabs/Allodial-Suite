#!/bin/sh
# Builds the app and puts it into your own home, so nothing here needs to be root. `install.sh remove` takes it out again
# and leaves your files and what the host stores.
set -e
cd "$(dirname "$0")/../.."
bin=$HOME/.local/bin share=${XDG_DATA_HOME:-$HOME/.local/share} id=org.avilalabs.AllodialDrive
app=$share/applications/$id.desktop icon=$share/icons/hicolor/scalable/apps/$id.svg
if [ "$1" = remove ]; then
    rm -f "$bin/allodial-drive-app" "$app" "$icon"
    exit
fi
[ -f web/engine.wasm ] && [ -f web/mail/engine.wasm ] || web/build.sh
cargo build --release -p allodial-drive-app
mkdir -p "$bin" "${app%/*}" "${icon%/*}"
install -m 755 "${CARGO_TARGET_DIR:-target}/release/allodial-drive-app" "$bin/"
sed "s|^Exec=.*|Exec=\"$bin/allodial-drive-app\"|" "desktop/linux/$id.desktop" > "$app"
cp "desktop/linux/$id.svg" "$icon"
echo "Allodial Drive is with your other apps now."
