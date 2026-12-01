#!/usr/bin/env bash
# Exit 1 while a ScrollView scrolled by scrollTo draws its new offset in a later frame than a View the same step's
# commit translates, 0 once no ScrollView does, 2 when another step fails. Needs adb with one Android device attached
# (ANDROID_SERIAL picks one of several), node, yarn, a JDK, ffmpeg and ffprobe.
set -u

package=com.reproducerapp
step_count=12
recording_seconds=16
device_recording=/sdcard/scroll-to-frames.mp4
box_labels=("translated" "scrollTo, indicator hidden" "scrollTo, indicator shown" "horizontal scrollTo")
# The run's scratch folder and the background screenrecord, which the exit trap removes and stops.
work=""
recorder_pid=""

fail_step() {
    echo "step failed: $1"
    exit 2
}

cleanup() {
    if [[ -n "${recorder_pid}" ]] && kill -0 "${recorder_pid}" 2> /dev/null; then
        adb shell pkill -INT screenrecord > /dev/null 2>&1
        kill "${recorder_pid}" 2> /dev/null
    fi
    adb shell rm -f "${device_recording}" /sdcard/reproducer-window.xml > /dev/null 2>&1
    adb shell am force-stop "${package}" > /dev/null 2>&1
    if [[ -n "${work}" ]]; then
        rm -rf "${work}"
    fi
}

# The path as the platform's own programs take it: Git Bash's /c/... becomes C:/... for node on Windows.
native_path() {
    if command -v cygpath > /dev/null; then
        cygpath -m "$1"
    else
        printf '%s\n' "$1"
    fi
}

# Sets the named variable to a device property, without the carriage return adb's shell ends it with.
read_device_property() {
    local value
    value="$(adb shell getprop "$2")" || fail_step "adb shell getprop $2: ${value}"
    printf -v "$1" '%s' "${value//$'\r'/}"
}

dump_window() {
    adb shell uiautomator dump /sdcard/reproducer-window.xml > /dev/null 2>&1
    adb exec-out cat /sdcard/reproducer-window.xml > "$1" 2> /dev/null
}

# Prints "left,top,right,bottom" of the node whose content-desc is the label, from a `uiautomator dump`.
bounds_of() {
    local hierarchy=$1 label=$2 bounds
    bounds="$(sed -nE "s/.*content-desc=\"${label}\"[^>]*bounds=\"\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]\".*/\1,\2,\3,\4/p" \
        "${hierarchy}")"
    [[ -n "${bounds}" ]] || return 1
    echo "${bounds}"
}

# The app's log lines since the device time given, from its own process.
app_log() {
    local pid
    pid="$(adb shell pidof "${package}")" || return 1
    adb logcat -d -v epoch -T "$1" --pid="${pid//$'\r'/}" -s ReactNativeJS:I 2> /dev/null
}

main() {
    local here app
    here="$(cd "$(dirname "$0")" && pwd)"
    app="${here}/ReproducerApp"
    work="$(mktemp -d)"
    trap cleanup EXIT

    local system node_version java_version ffmpeg_version
    system="$(uname -sm)"
    node_version="$(node --version 2>&1)" || fail_step "node --version: ${node_version}"
    java_version="$(java -version 2>&1)" || fail_step "java -version: ${java_version}"
    java_version="${java_version%%$'\n'*}"
    ffmpeg_version="$(ffmpeg -version 2>&1)" || fail_step "ffmpeg -version: ${ffmpeg_version}"
    ffmpeg_version="${ffmpeg_version%%$'\n'*}"
    echo "${system}, node ${node_version}, ${java_version//$'\r'/}, ${ffmpeg_version%% Copyright*}"

    local device_state
    device_state="$(adb get-state 2>&1)"
    [[ "${device_state}" == "device" ]] || fail_step "adb get-state: ${device_state}"
    local model release sdk abi
    read_device_property model ro.product.model
    read_device_property release ro.build.version.release
    read_device_property sdk ro.build.version.sdk
    read_device_property abi ro.product.cpu.abi
    echo "device: ${model}, Android ${release} (API ${sdk}), ${abi}"

    local install_output react_native_version
    install_output="$(cd "${app}" && yarn install --frozen-lockfile --non-interactive 2>&1)" ||
        { printf '%s\n' "${install_output}" | tail -n 20; fail_step "yarn install"; }
    react_native_version="$(cd "${app}" && node -p 'require("react-native/package.json").version' 2>&1)" ||
        fail_step "reading react-native's version: ${react_native_version}"
    echo "react-native ${react_native_version}"

    echo "== ./gradlew :app:assembleRelease -PreactNativeArchitectures=${abi}"
    local build_output
    build_output="$(cd "${app}/android" && ./gradlew --no-daemon --console=plain :app:assembleRelease \
        "-PreactNativeArchitectures=${abi}" 2>&1)" ||
        { printf '%s\n' "${build_output}" | tail -n 40; fail_step "the release build"; }

    local apk install_result
    apk="$(native_path "${app}/android/app/build/outputs/apk/release/app-release.apk")"
    install_result="$(adb install -r "${apk}" 2>&1)" || fail_step "adb install: ${install_result}"

    # The display's size as the window's bounds give it: an override's where one is set.
    local size_output display_size display_width display_height
    size_output="$(adb shell wm size)" || fail_step "adb shell wm size: ${size_output}"
    size_output="${size_output//$'\r'/}"
    display_size="$(sed -nE 's/^Override size: ([0-9]+x[0-9]+)$/\1/p' <<< "${size_output}")"
    [[ -n "${display_size}" ]] || display_size="$(sed -nE 's/^Physical size: ([0-9]+x[0-9]+)$/\1/p' <<< "${size_output}")"
    [[ -n "${display_size}" ]] || fail_step "no display size in: ${size_output}"
    display_width="${display_size%x*}"
    display_height="${display_size#*x}"

    local since
    since="$(adb shell date +%s)" || fail_step "reading the device's time"
    since="${since//$'\r'/}.000"

    adb shell am force-stop "${package}"
    adb shell am start -W -n "${package}/.MainActivity" > /dev/null || fail_step "starting ${package}"
    local hierarchy="${work}/window.xml" attempt found=0
    for ((attempt = 1; attempt <= 30; attempt += 1)); do
        dump_window "${hierarchy}"
        if grep -qF 'content-desc="start"' "${hierarchy}"; then
            found=1
            break
        fi
        sleep 1
    done
    [[ "${found}" -eq 1 ]] || fail_step "the app showed no \"start\" button in 30 s"
    local label bounds start box_arguments=()
    for label in "${box_labels[@]}"; do
        bounds="$(bounds_of "${hierarchy}" "${label}")" || fail_step "no bounds for \"${label}\""
        echo "box \"${label}\": [${bounds}]"
        box_arguments+=("${label}=${bounds}")
    done
    start="$(bounds_of "${hierarchy}" "start")" || fail_step "no bounds for \"start\""
    local left top right bottom
    IFS=, read -r left top right bottom <<< "${start}"

    # Half the display's size, even, so that the device's encoder keeps up with every frame.
    local recording_width=$((display_width / 2)) recording_height=$((display_height / 2))
    local recording_size="$((recording_width - recording_width % 2))x$((recording_height - recording_height % 2))"
    echo "== adb shell screenrecord --size ${recording_size} --bit-rate 20000000 --time-limit ${recording_seconds}"
    adb shell screenrecord --size "${recording_size}" --bit-rate 20000000 --time-limit "${recording_seconds}" \
        "${device_recording}" > "${work}/screenrecord.log" 2>&1 &
    recorder_pid=$!
    sleep 2
    local recorder_output
    if ! kill -0 "${recorder_pid}" 2> /dev/null; then
        recorder_output="$(cat "${work}/screenrecord.log")"
        fail_step "screenrecord ended at once: ${recorder_output}"
    fi

    adb shell input tap "$(((left + right) / 2))" "$(((top + bottom) / 2))" || fail_step "tapping \"start\""
    local log="" deadline=$((SECONDS + step_count + 10))
    while ((SECONDS < deadline)); do
        log="$(app_log "${since}")" || fail_step "the app's process is gone"
        grep -qF "done: ${step_count} steps" <<< "${log}" && break
        sleep 1
    done
    local step_lines
    step_lines="$(grep -F ': step ' <<< "${log}")" || fail_step "the app logged no step"
    sed -E 's/^.*ReactNativeJS: //' <<< "${step_lines}"
    grep -qF "done: ${step_count} steps" <<< "${log}" || fail_step "the app logged no \"done: ${step_count} steps\" in $((step_count + 10)) s"

    deadline=$((SECONDS + recording_seconds + 10))
    while kill -0 "${recorder_pid}" 2> /dev/null && ((SECONDS < deadline)); do
        sleep 1
    done
    kill -0 "${recorder_pid}" 2> /dev/null && fail_step "screenrecord still running $((recording_seconds + 10)) s after the run"
    if ! wait "${recorder_pid}"; then
        recorder_output="$(cat "${work}/screenrecord.log")"
        fail_step "screenrecord: ${recorder_output}"
    fi
    recorder_pid=""

    local recording check_script
    recording="$(native_path "${here}/scroll-to-frames.mp4")"
    check_script="$(native_path "${here}/check-frames.mjs")"
    adb pull "${device_recording}" "${recording}" > /dev/null || fail_step "adb pull ${device_recording}"
    echo "recording: scroll-to-frames.mp4"

    node "${check_script}" "${recording}" "${display_width}" "${step_count}" "${box_arguments[@]}"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
    main "$@"
fi
