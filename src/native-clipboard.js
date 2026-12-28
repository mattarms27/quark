const { ipcRenderer } = require('electron');

// Electron's clipboard is asynchronous and only available in the main process,
// but `atom.clipboard` has always been synchronous. These calls block until the
// main process has an answer.
module.exports = {
  readText: () => ipcRenderer.sendSync('clipboard:read-text'),
  writeText: (text) => ipcRenderer.sendSync('clipboard:write-text', text),
};
