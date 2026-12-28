const { execFile, spawn } = require('child_process');
const fs = require('fs');

// Find out what a shell is doing.
//
// Returns a {Promise} for an {Object} with
// * `ready` Whether it is waiting for a command to be entered. A shell that edits
//   its line, as most do, switches the terminal to another mode for that.
// * `busy` Whether another program has the terminal.
// * `program` The name of the program that has it.
// * `processGroup` The process group of that program, if it isn't the shell.
// * `cwd` The current folder of the shell, or null if that isn't known.
exports.getShellState = async (shell) => {
  // There is no way to tell on Windows.
  if (process.platform === 'win32') {
    return { ready: true, busy: false, program: null, cwd: null };
  }

  const [groups, modes, cwd] = await Promise.all([
    run('ps', ['-o', 'pgid=,tpgid=', '-p', String(shell.pid)]),
    run('stty', ['-a'], shell.fd),
    getWorkingDirectory(shell.pid),
  ]);
  const [own, foreground] = groups.trim().split(/\s+/).map(Number);
  // It is 0 as long as the shell is being started.
  const busy = foreground > 0 && foreground !== own;
  return {
    ready: foreground === own && /-icanon\b/.test(modes),
    busy,
    program: shell.process,
    processGroup: busy ? foreground : null,
    cwd,
  };
};

async function getWorkingDirectory(pid) {
  if (process.platform === 'linux') {
    return fs.promises.readlink(`/proc/${pid}/cwd`).catch(() => null);
  }
  const fields = await new Promise((resolve) =>
    execFile(
      '/usr/sbin/lsof',
      ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'],
      (error, stdout) => resolve(stdout || ''),
    ),
  );
  const match = fields.match(/^n(.*)$/m);
  return match ? match[1] : null;
}

// Run a program with a file descriptor as its input, and get what it prints.
function run(command, args, input = 'ignore') {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: [input, 'pipe', 'ignore'] });
    let output = '';
    child.stdout.on('data', (data) => {
      output += data;
    });
    child.on('error', () => resolve(''));
    child.on('close', () => resolve(output));
  });
}
