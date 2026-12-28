const { net, protocol } = require('electron');
const { pathToFileURL } = require('url');
const fs = require('fs-plus');
const path = require('path');

// Handles requests with 'atom' protocol.
//
// It's created by {AtomApplication} upon instantiation and is used to create a
// custom resource loader for 'atom://' URLs.
//
// The following directories are searched in order:
//   * ~/.quark/assets
//   * ~/.quark/dev/packages (unless in safe mode)
//   * ~/.quark/packages
//   * RESOURCE_PATH/node_modules
//
module.exports = class AtomProtocolHandler {
  constructor(resourcePath, safeMode) {
    this.loadPaths = [];

    if (!safeMode) {
      this.loadPaths.push(path.join(process.env.ATOM_HOME, 'dev', 'packages'));
      this.loadPaths.push(path.join(resourcePath, 'packages'));
    }

    this.loadPaths.push(path.join(process.env.ATOM_HOME, 'packages'));
    this.loadPaths.push(path.join(resourcePath, 'node_modules'));

    this.registerAtomProtocol();
  }

  // Creates the 'atom' custom protocol handler.
  registerAtomProtocol() {
    protocol.handle('atom', async (request) => {
      const relativePath = path.normalize(
        decodeURIComponent(request.url.substr(7).replace(/[?#].*$/, '')),
      );

      let filePath = null;
      if (relativePath.indexOf('assets/') === 0) {
        const assetsPath = path.join(process.env.ATOM_HOME, relativePath);
        const stat = fs.statSyncNoException(assetsPath);
        if (stat && stat.isFile()) filePath = assetsPath;
      }

      if (!filePath) {
        for (let loadPath of this.loadPaths) {
          const candidatePath = path.join(loadPath, relativePath);
          const stat = fs.statSyncNoException(candidatePath);
          if (stat && stat.isFile()) {
            filePath = candidatePath;
            break;
          }
        }
      }

      if (!filePath) return new Response(null, { status: 404 });

      const { body, headers } = await net.fetch(pathToFileURL(filePath).href);
      // Windows are loaded from file:// URLs, which are always another origin.
      return new Response(body, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Content-Type':
            headers.get('Content-Type') || 'application/octet-stream',
        },
      });
    });
  }
};
