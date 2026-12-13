import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';

const children = [
  spawn(
    isWin ? 'bun.exe' : 'bun',
    ['--env-file=src/features/weather/.env.local', 'run', 'src/features/weather/api/server.ts'],
    { stdio: 'inherit', shell: isWin }
  ),
  spawn(isWin ? 'bun.exe' : 'bun', ['run', 'dev'], {
    stdio: 'inherit',
    shell: isWin,
  }),
];

let exiting = false;
function shutdown(code = 0) {
  if (exiting) return;
  exiting = true;
  for (const child of children) {
    if (!child.killed) child.kill();
  }
  process.exit(code);
}

for (const child of children) {
  child.on('exit', (code) => {
    if (!exiting) shutdown(code ?? 0);
  });
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
