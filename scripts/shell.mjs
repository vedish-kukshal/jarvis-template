// shell.mjs: finds the bash that Claude Code runs the hooks with.
//
// On Windows, Claude Code uses Git Bash, not the bash.exe in System32 (that one
// starts WSL, which may have no Linux installed). So look where Git for Windows
// puts it, or where CLAUDE_CODE_GIT_BASH_PATH points, before trusting the PATH.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const works = (cmd) => {
  try {
    return spawnSync(cmd, ['-c', 'true'], { timeout: 15000, windowsHide: true }).status === 0;
  } catch {
    return false;
  }
};

/** The path or command name of a working bash, or null. */
export function findBash() {
  if (process.platform === 'win32') {
    const candidates = [
      process.env.CLAUDE_CODE_GIT_BASH_PATH,
      ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')]
        .filter(Boolean)
        .map((root) => path.join(root, 'Git', 'bin', 'bash.exe')),
    ].filter(Boolean);
    const gitBash = candidates.find((p) => fs.existsSync(p) && works(p));
    if (gitBash) return gitBash;
    // A bash on the PATH that isn't the WSL launcher, such as when run from Git Bash itself.
    const onPath = spawnSync('where', ['bash'], { encoding: 'utf8', windowsHide: true }).stdout?.split(/\r?\n/).filter(Boolean) || [];
    const usable = onPath.find((p) => !/\\Windows\\System32\\/i.test(p) && works(p));
    return usable || null;
  }
  return works('bash') ? 'bash' : null;
}
