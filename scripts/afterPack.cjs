'use strict';

const fs = require('fs');
const path = require('path');

const ELF_MAGIC = Buffer.from([0x7f, 0x45, 0x4c, 0x46]);

/**
 * Generates a POSIX sh launcher script that configures a safe user-writable TMPDIR
 * and injects required Chromium/Electron flags before Chromium C++ initializes
 * (where app.commandLine.appendSwitch in JS is too late for sandbox/shm/tmpdir).
 *
 * @param {string} executableName
 * @returns {string}
 */
function buildLinuxWrapperScript(executableName) {
  const realBinName = `${executableName}.bin`;
  const cacheDirName = `${executableName}_tmp`;

  return [
    '#!/bin/sh',
    'SELF="$0"',
    'if command -v readlink >/dev/null 2>&1; then',
    '  RESOLVED="$(readlink -f "$SELF" 2>/dev/null || true)"',
    '  if [ -n "$RESOLVED" ]; then',
    '    SELF="$RESOLVED"',
    '  fi',
    'fi',
    'HERE="$(CDPATH= cd -- "$(dirname -- "$SELF")" && pwd)"',
    '',
    'case "${TMPDIR:-}" in',
    '  ""|/tmp|/tmp/)',
    `    export TMPDIR="\${XDG_CACHE_HOME:-\${HOME:-/tmp}/.cache}/${cacheDirName}"`,
    '    ;;',
    'esac',
    'mkdir -p "$TMPDIR" 2>/dev/null || true',
    'if [ ! -d "$TMPDIR" ] || [ ! -w "$TMPDIR" ]; then',
    '  export TMPDIR="/tmp"',
    'fi',
    '',
    'HAS_ENABLE_GPU=0',
    'for arg in "$@"; do',
    '  if [ "$arg" = "--enable-gpu" ]; then',
    '    HAS_ENABLE_GPU=1',
    '    break',
    '  fi',
    'done',
    '',
    'set -- --no-sandbox --disable-gpu-sandbox --disable-dev-shm-usage --password-store=basic "$@"',
    'if [ "$HAS_ENABLE_GPU" -eq 0 ] && [ "${MYPOST_ENABLE_GPU:-0}" != "1" ]; then',
    '  set -- --disable-gpu "$@"',
    'fi',
    '',
    `exec "$HERE/${realBinName}" "$@"`,
    '',
  ].join('\n');
}

function isElfBinary(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const header = Buffer.alloc(4);
    const bytesRead = fs.readSync(fd, header, 0, 4, 0);
    return bytesRead === 4 && header.equals(ELF_MAGIC);
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * electron-builder afterPack hook: wraps the Linux Electron binary so direct
 * AppImage / deb / tar.gz execution works out of the box on non-root systems
 * such as Debian-based Kylin SP1 V10 (glibc 2.31).
 */
async function afterPack(context) {
  if (context.electronPlatformName !== 'linux') {
    return;
  }

  const executableName =
    (context.packager && context.packager.executableName) ||
    (context.packager && context.packager.appInfo && context.packager.appInfo.productFilename) ||
    'mypost';

  const binPath = path.join(context.appOutDir, executableName);
  const realBinPath = path.join(context.appOutDir, `${executableName}.bin`);

  if (!fs.existsSync(binPath)) {
    throw new Error(`[afterPack] Linux executable not found: ${binPath}`);
  }

  if (isElfBinary(binPath)) {
    fs.renameSync(binPath, realBinPath);
  } else if (!fs.existsSync(realBinPath)) {
    throw new Error(
      `[afterPack] Expected ELF binary at ${binPath}, and fallback ${realBinPath} does not exist`
    );
  }

  fs.chmodSync(realBinPath, 0o755);
  fs.writeFileSync(binPath, buildLinuxWrapperScript(executableName), {
    encoding: 'utf8',
    mode: 0o755,
  });
  fs.chmodSync(binPath, 0o755);
}

module.exports = afterPack;
module.exports.default = afterPack;
module.exports.afterPack = afterPack;
module.exports.buildLinuxWrapperScript = buildLinuxWrapperScript;
