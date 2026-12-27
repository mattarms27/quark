const fs = require('fs-plus');
const path = require('path');
const { Notification } = require('atom');
const ErrorReport = require('../lib/error-report');

describe('ErrorReport', () => {
  const reportFor = (options) =>
    new ErrorReport(new Notification('fatal', 'Uncaught Error: oops', options));

  describe('::getPackageName()', () => {
    let filePath;

    beforeEach(() => {
      const pack = atom.packages.loadPackage('notifications');
      filePath = path.join(pack.path, 'lib', 'main.js');
    });

    it('finds the package in the stack trace', () => {
      const stack = `Error: oops\n    at a (/elsewhere/a.js:1:2)\n    at b (${filePath}:3:4)`;
      expect(reportFor({ stack }).getPackageName()).toBe('notifications');
    });

    it('finds the package in the location of the error', () => {
      const detail = `${filePath}:12`;
      expect(reportFor({ detail }).getPackageName()).toBe('notifications');
    });

    it('returns nothing when the error is not from a package', () => {
      const stack = 'Error: oops\n    at a (/elsewhere/a.js:1:2)';
      expect(reportFor({ stack }).getPackageName()).toBeUndefined();
    });
  });

  describe('::getText()', () => {
    it('describes the error without revealing the home directory', () => {
      const filePath = path.join(fs.getHomeDirectory(), 'secret', 'a.js');
      const text = reportFor({
        detail: `${filePath}:1`,
        stack: `Error: oops\n    at a (${filePath}:1:2)`,
      }).getText();

      expect(text).toContain('Uncaught Error: oops');
      expect(text).toContain(`Electron: ${process.versions.electron}`);
      expect(text).toContain('Thrown from: core');
      expect(text).toContain('~/secret/a.js:1:2');
      expect(text).not.toContain(fs.getHomeDirectory());
    });
  });
});
