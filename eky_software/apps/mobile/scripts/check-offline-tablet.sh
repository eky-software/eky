#!/usr/bin/env bash
set -euo pipefail

serial=${1:-}
if [[ ! $serial =~ ^emulator-[0-9]+$ ]]; then
    printf 'Usage: %s emulator-PORT (use a clean, dedicated WR-01 tablet)\n' "$0" >&2
    exit 2
fi

package=fi.eky.workreports.offline
component="$package/fi.eky.workreports.OfflineExperimentActivity"
runner="$package.test/androidx.test.runner.AndroidJUnitRunner"
test_class=fi.eky.workreports.OfflineDraftTabletTest

tablet() {
    "${ADB:-adb}" -s "$serial" "$@"
}

assert_offline() {
    local airplane wifi connectivity
    airplane=$(tablet shell settings get global airplane_mode_on | tr -d '\r')
    wifi=$(tablet shell settings get global wifi_on | tr -d '\r')
    connectivity=$(tablet shell dumpsys connectivity | tr -d '\r')
    [[ $airplane == 1 && $wifi == 0 && $connectivity == *"Active default network: none"* ]]
}

run_phase() {
    local method=$1 output
    shift
    assert_offline || return 1
    local status=0
    output=$(timeout 150s "${ADB:-adb}" -s "$serial" shell am instrument -w -r \
        -e class "$test_class#$method" "$@" "$runner" | tr -d '\r') || status=$?
    printf '%s\n' "$output" >&2
    if [[ $status != 0 || $output != *"OK (1 test)"* ]]; then
        return 1
    fi
    printf '%s\n' "$output" | sed -n 's/^INSTRUMENTATION_STATUS: wr01CreatedId=//p'
}

restart_boundary() {
    tablet shell am start -W -n "$component" >&2
    tablet shell pidof "$package" >&2
    tablet shell am force-stop "$package"
    if tablet shell pidof "$package" >/dev/null; then
        printf 'The application process is still running.\n' >&2
        return 1
    fi
    assert_offline
}

[[ $(tablet shell getprop ro.kernel.qemu | tr -d '\r') == 1 ]]
tablet shell cmd connectivity airplane-mode enable
tablet shell svc wifi disable
tablet shell svc data disable
assert_offline

bathroom_id=$(run_phase createBathroomDraft)
[[ -n $bathroom_id ]]
restart_boundary
run_phase reopenAndContinueBathroomDraft -e wr01ReportId "$bathroom_id"
message_id=$(run_phase createMessageOnlyDraft -e wr01ReportId "$bathroom_id")
[[ -n $message_id && $message_id != "$bathroom_id" ]]
restart_boundary
run_phase reopenMessageAndCheckBindingIsolation -e wr01ReportId "$bathroom_id" -e wr01MessageId "$message_id"
printf 'WR-01 passed all four offline tablet phases.\n'
