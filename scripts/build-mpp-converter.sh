#!/usr/bin/env bash
# Puts the mpp converter into src-tauri/resources/mpp, from where it is packed into the app:
#   lib/            MPXJ and its libraries (reads .mpp, writes MS Project XML)
#   jre-<arch>/     a small Java runtime per processor type, so users need no Java installed
#
# Needs Maven and a JDK 21. By default it builds the runtime for this machine only.
# For an app that runs on both kinds of Mac, pass the two JDK homes:
#   JDK_AARCH64=/path/to/arm64-jdk JDK_X86_64=/path/to/x64-jdk scripts/build-mpp-converter.sh
set -euo pipefail

cd "$(dirname "$0")/.."
OUT=src-tauri/resources/mpp
MODULES=java.base,java.xml,java.desktop,java.logging,java.sql,jdk.unsupported,jdk.charsets

rm -rf "$OUT/lib" "$OUT"/jre-*
mkdir -p "$OUT/lib"

# Access and SQLite drivers are only for other file formats and would add 15 MB.
mvn -q -f mpp-converter/pom.xml dependency:copy-dependencies -DincludeScope=runtime \
  -DexcludeArtifactIds=sqlite-jdbc,jackcess -DoutputDirectory="$PWD/$OUT/lib"
ls "$OUT"/lib/mpxj-*.jar > /dev/null

host_java_home() {
  if [[ -n "${JAVA_HOME:-}" ]]; then echo "$JAVA_HOME"
  elif [[ -x /usr/libexec/java_home ]]; then /usr/libexec/java_home
  else dirname "$(dirname "$(readlink -f "$(command -v java)")")"
  fi
}

# build_runtime <arch> <jdk home>
build_runtime() {
  local arch="$1" jdk="$2" dest="$OUT/jre-$1"
  [[ -d "$jdk/jmods" ]] || { echo "No jmods folder in $jdk; a full JDK 21 is needed." >&2; exit 1; }
  local args=(--module-path "$jdk/jmods" --add-modules "$MODULES" --strip-debug --no-header-files --no-man-pages --compress zip-6 --output "$dest")
  # The JDK of this machine links the runtime for the other processor type as long as
  # both JDKs have the same version; otherwise that JDK's own jlink has to run.
  if ! "$(host_java_home)/bin/jlink" "${args[@]}" 2> /dev/null; then
    rm -rf "$dest"
    "$jdk/bin/jlink" "${args[@]}"
  fi
  # Replace links (licence files point at each other) by real files, so the app bundle holds no links.
  cp -RL "$dest" "$dest.tmp" && rm -rf "$dest" && mv "$dest.tmp" "$dest"
  echo "Runtime for $arch: $(du -sh "$dest" | cut -f1)"
}

if [[ -n "${JDK_AARCH64:-}" || -n "${JDK_X86_64:-}" ]]; then
  [[ -n "${JDK_AARCH64:-}" ]] && build_runtime aarch64 "$JDK_AARCH64"
  [[ -n "${JDK_X86_64:-}" ]] && build_runtime x86_64 "$JDK_X86_64"
else
  case "$(uname -m)" in
    arm64 | aarch64) arch=aarch64 ;;
    *) arch=x86_64 ;;
  esac
  build_runtime "$arch" "$(host_java_home)"
fi
echo "mpp converter ready in $OUT"
