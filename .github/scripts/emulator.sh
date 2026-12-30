#!/usr/bin/env bash
# Starts an Android emulator without a window as emulator-5554, one that `adb root` works in, and waits until it has started.
set -euo pipefail
image="system-images;android-35;default;x86_64"
# The emulator needs /dev/kvm, which the user of the runner can't open yet.
echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm4all.rules > /dev/null
sudo udevadm control --reload-rules
sudo udevadm trigger --name-match=kvm
sudo udevadm settle
ls -l /dev/kvm

"$ANDROID_SDK/cmdline-tools/latest/bin/sdkmanager" emulator "$image" > /dev/null
export ANDROID_AVD_HOME="$HOME/.android/avd"
mkdir -p "$ANDROID_AVD_HOME"
echo no | "$ANDROID_SDK/cmdline-tools/latest/bin/avdmanager" create avd --force -n tried -k "$image"
# The screen of a phone, and no keyboard of its own, so the one on the screen shows.
cat >> "$ANDROID_AVD_HOME/tried.avd/config.ini" <<E
hw.lcd.width=1080
hw.lcd.height=2400
hw.lcd.density=420
hw.keyboard=no
disk.dataPartition.size=4G
hw.camera.back=virtualscene
hw.camera.front=none
E

nohup "$ANDROID_SDK/emulator/emulator" -avd tried -port 5554 -no-window -no-audio -no-boot-anim -no-snapshot -no-metrics \
    -memory 4096 -gpu swiftshader_indirect > emulator.log 2>&1 &
pid=$!
adb="$ANDROID_SDK/platform-tools/adb"
for i in $(seq 120); do
    [ "$("$adb" -s emulator-5554 shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break
    kill -0 $pid 2>/dev/null || { tail -30 emulator.log; echo "the emulator stopped"; exit 1; }
    [ "$i" = 120 ] && { tail -30 emulator.log; echo "the emulator didn't start in 10 minutes"; exit 1; }
    sleep 5
done
"$adb" -s emulator-5554 root
"$adb" -s emulator-5554 wait-for-device
"$adb" -s emulator-5554 shell getprop ro.build.fingerprint
