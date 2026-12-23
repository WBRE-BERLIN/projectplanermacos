#!/usr/bin/env bash
# Runs the converter that is packed into an app: scripts/check-mpp-converter.sh path/to/ProjectPlaner.app
set -euo pipefail

MPP="${1:?path of the app missing}/Contents/Resources/mpp"
case "$(uname -m)" in arm64) arch=aarch64 ;; *) arch=x86_64 ;; esac
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
# MPXJ looks at the first 512 bytes to tell the format, so the sample must not be shorter
cat > "$work/in.xml" <<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<Project xmlns="http://schemas.microsoft.com/project"><Name>Test</Name><Tasks><Task><UID>1</UID><ID>1</ID><Name>Probe</Name><OutlineLevel>1</OutlineLevel><Start>2027-01-04T08:00:00</Start><Finish>2027-01-04T17:00:00</Finish><Duration>PT8H0M0S</Duration></Task></Tasks></Project>
<!-- ............................................................................................................................................................................................................................................................................................................ -->
XML
"$MPP/jre-$arch/bin/java" -Xmx1g -Djava.awt.headless=true -cp "$MPP/lib/*" org.mpxj.sample.MpxjConvert "$work/in.xml" "$work/out.xml"
grep -q "<Name>Probe</Name>" "$work/out.xml"
echo "The packed converter works ($arch)"
