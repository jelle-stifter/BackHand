#!/bin/bash
# Opent het tweede scherm (/ipad) op de Raspberry Pi. Wordt gemaakt door install-pi.ps1 op de laptop.
export WAYLAND_DISPLAY="${WAYLAND_DISPLAY:-wayland-0}"
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
URL="https://__LAPTOP__:8443/ipad"
pkill -x chromium 2>/dev/null; sleep 1
# --password-store=basic: zonder dit blijft Chromium op de Pi eindeloos "Loading..." tonen (sleutelhanger).
# --ignore-certificate-errors-spki-list: vertrouwt precies het certificaat van de laptop (hash van de publieke sleutel).
exec chromium --user-data-dir="$HOME/poc-ipad/profile" --ozone-platform=wayland --kiosk \
  --no-first-run --test-type --disable-session-crashed-bubble --noerrdialogs --disable-features=Translate \
  --password-store=basic --ignore-certificate-errors-spki-list='__SPKI__' "$URL" "$@"
