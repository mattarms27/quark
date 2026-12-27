const fs = require('fs-plus');
const os = require('os');
const path = require('path');
const { fileURLToPath } = require('url');
const StackTraceParser = require('stacktrace-parser');

// Describes the error behind a fatal {Notification}.
module.exports = class ErrorReport {
  constructor(notification) {
    this.notification = notification;
  }

  // Returns the name of the package that threw the error, if any.
  getPackageName() {
    const { packageName, detail, stack } = this.notification.getOptions();
    if (packageName != null) return packageName;

    const filePaths = StackTraceParser.parse(stack || '').map(
      ({ file }) => file,
    );
    if (detail) filePaths.unshift(detail.replace(/(:\d+)+$/, ''));

    for (const filePath of filePaths) {
      const name = this.getPackageNameForPath(filePath);
      if (name) return name;
    }
  }

  getPackageNameForPath(filePath) {
    if (!filePath) return;
    if (filePath.startsWith('file://')) filePath = fileURLToPath(filePath);

    for (const pack of atom.packages.getLoadedPackages()) {
      const packagePaths = [pack.path, fs.realpathSync(pack.path)];
      if (packagePaths.some((root) => filePath.startsWith(root + path.sep))) {
        return pack.name;
      }
    }
  }

  getText() {
    const { detail, stack } = this.notification.getOptions();
    const packageName = this.getPackageName();
    const pack = packageName && atom.packages.getLoadedPackage(packageName);
    const source = packageName
      ? `${packageName} package ${pack?.metadata?.version ?? ''}`.trim()
      : 'core';

    return [
      this.notification.getMessage(),
      '',
      `Version: ${atom.getVersion()} ${process.arch}`,
      `Electron: ${process.versions.electron}`,
      `OS: ${process.platform} ${os.release()}`,
      `Thrown from: ${source}`,
      '',
      `At ${detail}`,
      '',
      stack,
    ]
      .join('\n')
      .replaceAll(fs.getHomeDirectory(), '~');
  }
};
