const fs = require('fs');
const os = require('os');
const path = require('path');

// Find a command that is installed on this computer.
//
// * `name` The name of the command.
// * `configured` (optional) A path that the user has entered, which is preferred.
// * `directories` (optional) Where to look besides the `PATH`, which can be short
//   if the editor was not started from a terminal.
//
// Returns the path, or `undefined` if there is none.
exports.findCommand = ({ name, configured, directories = [] }) => {
  if (configured) return configured.replace(/^~(?=\/)/, os.homedir());

  const fileName = process.platform === 'win32' ? `${name}.exe` : name;
  return [
    ...(process.env.PATH || '').split(path.delimiter),
    path.join(os.homedir(), '.local', 'bin'),
    ...directories.map((directory) => directory.replace(/^~/, os.homedir())),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ]
    .filter((directory) => path.isAbsolute(directory))
    .map((directory) => path.join(directory, fileName))
    .find((file) => {
      try {
        fs.accessSync(file, fs.constants.X_OK);
        return fs.statSync(file).isFile();
      } catch (error) {
        return false;
      }
    });
};

// The environment of the editor, without what the editor and `pnpm start` added.
exports.getEnvironment = () => {
  const hidden = [/^(ATOM_|ELECTRON_|npm_|NODE_(ENV|PATH|OPTIONS)$|INIT_CWD$)/];
  if (!atom.config.get('agent-sidecar-chat.useApiKey')) {
    hidden.push(/^ANTHROPIC_(API_KEY|AUTH_TOKEN)$/);
  }
  // The editor was started from a session of Claude Code, which left its state.
  if (process.env.CLAUDECODE) {
    hidden.push(/^(CLAUDECODE$|CLAUDE_(?!CONFIG_DIR$|CODE_USE_)|AI_AGENT$)/);
  }
  return Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => !hidden.some((pattern) => pattern.test(name)),
    ),
  );
};
