'use strict';

// Makes the files to attach to a release on GitHub out of a built app.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { run } = require('./app-folder');
const {
  getAppFolderName,
  getArchiveName,
} = require('../../src/main-process/updates/release');

// Returns their paths.
//
// * `app` The bundle on macOS, otherwise the folder of the app.
exports.createReleaseFiles = (app, { folder, version, platform, arch }) => {
  // The app looks for this name, and for that of the folder in it.
  const archive = path.join(
    folder,
    getArchiveName({ version, platform, arch }),
  );
  if (path.basename(app) !== getAppFolderName({ platform, arch })) {
    throw new Error(`Updates don't expect the name of ${app}.`);
  }
  fs.rmSync(archive, { force: true });

  if (platform !== 'darwin') {
    // The one of Windows, which can make this kind of archive.
    const tar = path.join(process.env.SystemRoot, 'System32', 'tar.exe');
    run(tar, [
      ...['-a', '-c', '-f', archive],
      ...['-C', path.dirname(app), path.basename(app)],
    ]);
    return [archive];
  }

  run('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, archive]);
  const image = archive.replace(/\.zip$/, '.dmg');
  createDiskImage(app, image);
  return [archive, image];
};

// A window with the app and the Applications folder, to drag one onto the other.
function createDiskImage(app, image) {
  const contents = fs.mkdtempSync(path.join(os.tmpdir(), 'quark-image-'));
  try {
    run('ditto', [app, path.join(contents, path.basename(app))]);
    fs.symlinkSync('/Applications', path.join(contents, 'Applications'));
    run('hdiutil', [
      'create',
      ...['-volname', path.basename(app, '.app')],
      ...['-srcfolder', contents],
      ...['-format', 'ULMO'],
      ...['-ov', '-quiet'],
      image,
    ]);
  } finally {
    fs.rmSync(contents, { recursive: true, force: true, maxRetries: 3 });
  }
}
