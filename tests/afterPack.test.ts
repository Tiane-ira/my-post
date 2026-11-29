import { describe, it, expect, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const afterPack = require('../scripts/afterPack.cjs');

const createdDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mypost-afterpack-'));
  createdDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (createdDirs.length > 0) {
    const dir = createdDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('scripts/afterPack.cjs', () => {
  it('skips non-linux platforms without modifying files', async () => {
    const appOutDir = makeTempDir();
    const exePath = path.join(appOutDir, 'mypost.exe');
    fs.writeFileSync(exePath, Buffer.from('MZdummy'));

    await afterPack({
      electronPlatformName: 'win32',
      appOutDir,
      packager: { executableName: 'mypost' },
    });

    expect(fs.existsSync(exePath)).toBe(true);
    expect(fs.existsSync(path.join(appOutDir, 'mypost.exe.bin'))).toBe(false);
  });

  it('wraps Linux ELF binary with TMPDIR and required Chromium CLI flags', async () => {
    const appOutDir = makeTempDir();
    const binPath = path.join(appOutDir, 'mypost');
    const elfContent = Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.from('binary')]);
    fs.writeFileSync(binPath, elfContent);

    await afterPack({
      electronPlatformName: 'linux',
      appOutDir,
      packager: { executableName: 'mypost' },
    });

    const realBinPath = path.join(appOutDir, 'mypost.bin');
    expect(fs.existsSync(realBinPath)).toBe(true);
    expect(fs.readFileSync(realBinPath).equals(elfContent)).toBe(true);

    const wrapper = fs.readFileSync(binPath, 'utf8');
    expect(wrapper.includes('\r\n')).toBe(false);
    expect(wrapper.startsWith('#!/bin/sh\n')).toBe(true);
    expect(wrapper).toContain('readlink -f');
    expect(wrapper).toContain('export TMPDIR=');
    expect(wrapper).toContain('mypost_tmp');
    expect(wrapper).toContain('--no-sandbox');
    expect(wrapper).toContain('--disable-gpu-sandbox');
    expect(wrapper).toContain('--disable-dev-shm-usage');
    expect(wrapper).toContain('--password-store=basic');
    expect(wrapper).toContain('--disable-gpu');
    expect(wrapper).toContain('--enable-gpu');
    expect(wrapper).toContain('MYPOST_ENABLE_GPU');
    expect(wrapper).toContain('exec "$HERE/mypost.bin" "$@"');
  });

  it('is idempotent if invoked more than once on the same appOutDir', async () => {
    const appOutDir = makeTempDir();
    const binPath = path.join(appOutDir, 'mypost');
    const elfContent = Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.from('binary')]);
    fs.writeFileSync(binPath, elfContent);

    const context = {
      electronPlatformName: 'linux',
      appOutDir,
      packager: { executableName: 'mypost' },
    };

    await afterPack(context);
    await afterPack(context);

    const realBinPath = path.join(appOutDir, 'mypost.bin');
    expect(fs.readFileSync(realBinPath).equals(elfContent)).toBe(true);
    expect(fs.readFileSync(binPath, 'utf8')).toContain('exec "$HERE/mypost.bin" "$@"');
  });

  it('resolves cleanly via app-builder-lib resolveFunction', async () => {
    const { resolveFunction } = require('app-builder-lib/out/util/resolve');
    const resolved = await resolveFunction(undefined, './scripts/afterPack.cjs', 'afterPack', process.cwd());
    expect(typeof resolved).toBe('function');
  });
});
