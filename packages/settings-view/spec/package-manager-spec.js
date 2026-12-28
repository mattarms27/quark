const fs = require('fs');
const path = require('path');
const temp = require('temp').track();
const { shell } = require('electron');
const PackageManager = require('../lib/package-manager');

describe('PackageManager', () => {
  let packageManager, configDirPath, packageDirPaths;

  const createPackage = (directory, name, metadata = {}) => {
    const packagePath = path.join(configDirPath, directory, name);
    fs.mkdirSync(packagePath, { recursive: true });
    fs.writeFileSync(
      path.join(packagePath, 'package.json'),
      JSON.stringify({ name, version: '1.0.0', ...metadata }),
    );
    return packagePath;
  };

  beforeEach(() => {
    configDirPath = fs.realpathSync(temp.mkdirSync('settings-view-'));
    spyOn(atom, 'getConfigDirPath').andReturn(configDirPath);
    ({ packageDirPaths } = atom.packages);
    atom.packages.packageDirPaths = [
      path.join(configDirPath, 'packages'),
      path.join(configDirPath, 'dev', 'packages'),
    ];
    packageManager = new PackageManager();
  });

  afterEach(() => {
    atom.packages.packageDirPaths = packageDirPaths;
  });

  describe('::isPackageInstalled()', () => {
    it('is false when a package is not installed', () => {
      expect(packageManager.isPackageInstalled('some-package')).toBe(false);
    });

    it('is true when a package is loaded or available', () => {
      createPackage('packages', 'some-package');
      expect(packageManager.isPackageInstalled('some-package')).toBe(true);
    });
  });

  describe('::getInstalled()', () => {
    it('groups packages by where they come from', () => {
      createPackage('packages', 'a-user-package');
      createPackage('packages', 'a-theme', { theme: 'ui' });
      createPackage('packages', 'a-git-package', {
        apmInstallSource: { type: 'git', source: 'a/b' },
      });
      createPackage(path.join('dev', 'packages'), 'a-dev-package');

      let installed;
      waitsForPromise(async () => {
        installed = await packageManager.getInstalled();
      });

      runs(() => {
        const names = (type) => installed[type].map(({ name }) => name);
        expect(names('user')).toContain('a-user-package');
        expect(names('user')).toContain('a-theme');
        expect(names('git')).toEqual(['a-git-package']);
        expect(names('dev')).toEqual(['a-dev-package']);
        expect(names('core')).toContain('tabs');
        expect(names('core')).not.toContain('a-user-package');
      });
    });
  });

  describe('::uninstall()', () => {
    let packagePath, events;

    beforeEach(() => {
      packagePath = createPackage('packages', 'some-package');
      atom.config.set('core.disabledPackages', ['some-package']);
      events = [];
      packageManager.on(
        'package-uninstalling package-uninstalled package-uninstall-failed',
        ({ pack, error }) => events.push([pack.name, error && error.stderr]),
      );
    });

    it('moves the package to the trash and forgets its settings', () => {
      spyOn(shell, 'trashItem').andReturn(Promise.resolve());
      waitsForPromise(() => packageManager.uninstall({ name: 'some-package' }));

      runs(() => {
        expect(shell.trashItem.callCount).toBe(1);
        const [trashedPath] = shell.trashItem.argsForCall[0];
        expect(fs.realpathSync(trashedPath)).toBe(packagePath);
        expect(atom.config.get('core.disabledPackages')).toEqual([]);
        expect(events.length).toBe(2);
      });
    });

    it('removes only the link of a linked package', () => {
      const linkPath = path.join(configDirPath, 'packages', 'linked-package');
      const targetPath = createPackage('elsewhere', 'linked-package');
      fs.symlinkSync(targetPath, linkPath);
      spyOn(shell, 'trashItem');
      waitsForPromise(() =>
        packageManager.uninstall({ name: 'linked-package' }),
      );

      runs(() => {
        expect(shell.trashItem).not.toHaveBeenCalled();
        expect(fs.existsSync(linkPath)).toBe(false);
        expect(fs.existsSync(targetPath)).toBe(true);
      });
    });

    it('reports a failure', () => {
      spyOn(shell, 'trashItem').andReturn(
        Promise.reject(new Error('no trash')),
      );
      waitsForPromise({ shouldReject: true }, () =>
        packageManager.uninstall({ name: 'some-package' }),
      );
      runs(() => expect(events[1]).toEqual(['some-package', 'no trash']));
    });
  });

  describe('::packageHasSettings()', () => {
    it('is true when the package has a config schema', () => {
      atom.packages.loadPackage(
        path.join(__dirname, 'fixtures', 'package-with-config'),
      );
      expect(packageManager.packageHasSettings('package-with-config')).toBe(
        true,
      );
    });

    it('is false when the package has neither settings nor grammars', () => {
      expect(packageManager.packageHasSettings('some-package')).toBe(false);
    });
  });
});
