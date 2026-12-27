const path = require('path');
const PackageCard = require('../lib/package-card');
const PackageManager = require('../lib/package-manager');
const SettingsView = require('../lib/settings-view');

describe('PackageCard', function () {
  const setPackageStatusSpies = function (opts) {
    spyOn(PackageCard.prototype, 'isInstalled').andReturn(opts.installed);
    spyOn(PackageCard.prototype, 'isDisabled').andReturn(opts.disabled);
    return spyOn(PackageCard.prototype, 'hasSettings').andReturn(
      opts.hasSettings,
    );
  };

  let [card, packageManager] = Array.from([]);

  beforeEach(function () {
    packageManager = new PackageManager();
  });

  it("doesn't show the disable control for a theme", function () {
    setPackageStatusSpies({ installed: true, disabled: false });
    card = new PackageCard(
      { theme: 'syntax', name: 'test-theme' },
      new SettingsView(),
      packageManager,
    );
    jasmine.attachToDOM(card.element);
    return expect(card.refs.enablementButton).not.toBeVisible();
  });

  it("doesn't show the status indicator for a theme", function () {
    setPackageStatusSpies({ installed: true, disabled: false });
    card = new PackageCard(
      { theme: 'syntax', name: 'test-theme' },
      new SettingsView(),
      packageManager,
    );
    jasmine.attachToDOM(card.element);
    return expect(card.refs.statusIndicatorButton).not.toBeVisible();
  });

  it("doesn't show the settings button for a theme", function () {
    setPackageStatusSpies({ installed: true, disabled: false });
    card = new PackageCard(
      { theme: 'syntax', name: 'test-theme' },
      new SettingsView(),
      packageManager,
    );
    jasmine.attachToDOM(card.element);
    return expect(card.refs.settingsButton).not.toBeVisible();
  });

  it("doesn't show the settings button on the settings view", function () {
    setPackageStatusSpies({
      installed: true,
      disabled: false,
      hasSettings: true,
    });
    card = new PackageCard(
      { name: 'test-package' },
      new SettingsView(),
      packageManager,
      { onSettingsView: true },
    );
    jasmine.attachToDOM(card.element);
    return expect(card.refs.settingsButton).not.toBeVisible();
  });

  it('removes the settings button if a package has no settings', function () {
    setPackageStatusSpies({
      installed: true,
      disabled: false,
      hasSettings: false,
    });
    card = new PackageCard(
      { name: 'test-package' },
      new SettingsView(),
      packageManager,
    );
    jasmine.attachToDOM(card.element);
    return expect(card.refs.settingsButton).not.toBeVisible();
  });

  it('removes the uninstall button if a package has is a bundled package', function () {
    setPackageStatusSpies({
      installed: true,
      disabled: false,
      hasSettings: true,
    });
    card = new PackageCard(
      { name: 'find-and-replace' },
      new SettingsView(),
      packageManager,
    );
    jasmine.attachToDOM(card.element);
    return expect(card.refs.uninstallButton).not.toBeVisible();
  });

  it('shows the author details', function () {
    const authorName = 'authorName';
    const pack = {
      name: 'some-package',
      version: '0.1.0',
      repository: `https://github.com/${authorName}/some-package`,
    };
    card = new PackageCard(pack, new SettingsView(), packageManager);

    jasmine.attachToDOM(card.element);

    expect(card.refs.loginLink.textContent).toBe(authorName);
    return expect(card.refs.loginLink.href).toBe(
      `https://github.com/${authorName}`,
    );
  });

  describe('when the package is not installed', function () {
    it('shows no actions', function () {
      const pack = {
        name: 'some-package',
        version: '0.1.0',
        repository: 'http://github.com/omgwow/some-package',
      };
      spyOn(PackageCard.prototype, 'isDeprecated').andReturn(false);
      card = new PackageCard(pack, new SettingsView(), packageManager);

      jasmine.attachToDOM(card.element);
      return expect(card.refs.packageActionButtonGroup).not.toBeVisible();
    });

  });

  describe('when the package is installed', function () {
    beforeEach(function () {
      atom.packages.loadPackage(
        path.join(__dirname, 'fixtures', 'package-with-config'),
      );
      return waitsFor(
        () => atom.packages.isPackageLoaded('package-with-config') === true,
      );
    });

    it('can be disabled if installed', function () {
      setPackageStatusSpies({ installed: true, disabled: false });
      spyOn(atom.packages, 'disablePackage').andReturn(true);

      card = new PackageCard(
        { name: 'test-package' },
        new SettingsView(),
        packageManager,
      );
      expect(
        card.refs.enablementButton.querySelector('.disable-text').textContent,
      ).toBe('Disable');
      card.refs.enablementButton.click();
      return expect(atom.packages.disablePackage).toHaveBeenCalled();
    });

    it('shows the settings, uninstall, and enable buttons when disabled', function () {
      atom.config.set('package-with-config.setting', 'something');
      const pack = atom.packages.getLoadedPackage('package-with-config');
      spyOn(atom.packages, 'isPackageDisabled').andReturn(true);
      card = new PackageCard(pack, new SettingsView(), packageManager);
      jasmine.attachToDOM(card.element);

      expect(card.refs.settingsButton).toBeVisible();
      expect(card.refs.uninstallButton).toBeVisible();
      expect(card.refs.enablementButton).toBeVisible();
      return expect(card.refs.enablementButton.textContent).toBe('Enable');
    });

    it('shows the settings, uninstall, and disable buttons', function () {
      atom.config.set('package-with-config.setting', 'something');
      const pack = atom.packages.getLoadedPackage('package-with-config');
      spyOn(PackageCard.prototype, 'isDeprecated').andReturn(false);
      card = new PackageCard(pack, new SettingsView(), packageManager);

      jasmine.attachToDOM(card.element);

      expect(card.refs.settingsButton).toBeVisible();
      expect(card.refs.uninstallButton).toBeVisible();
      expect(card.refs.enablementButton).toBeVisible();
      return expect(card.refs.enablementButton.textContent).toBe('Disable');
    });

    return it('does not show the settings button when there are no settings', function () {
      const pack = atom.packages.getLoadedPackage('package-with-config');
      spyOn(PackageCard.prototype, 'isDeprecated').andReturn(false);
      spyOn(PackageCard.prototype, 'hasSettings').andReturn(false);
      card = new PackageCard(pack, new SettingsView(), packageManager);

      jasmine.attachToDOM(card.element);

      expect(card.refs.settingsButton).not.toBeVisible();
      expect(card.refs.uninstallButton).toBeVisible();
      expect(card.refs.enablementButton).toBeVisible();
      return expect(card.refs.enablementButton.textContent).toBe('Disable');
    });
  });

  /*
  hasDeprecations: disabled-settings, uninstall, disable
  hasAlternative: uninstall
  */
  return describe('when the package has deprecations', function () {
    beforeEach(function () {
      atom.packages.loadPackage(
        path.join(__dirname, 'fixtures', 'package-with-config'),
      );

      waitsFor(
        () => atom.packages.isPackageLoaded('package-with-config') === true,
      );

      return runs(() =>
        atom.config.set('package-with-config.setting', 'something'),
      );
    });

    describe('when hasDeprecations is true', function () {
      beforeEach(function () {
        spyOn(PackageCard.prototype, 'isDeprecated').andReturn(true);
        spyOn(PackageCard.prototype, 'isInstalled').andReturn(true);
        spyOn(atom.packages, 'getDeprecatedPackageMetadata').andReturn({
          hasDeprecations: true,
          version: '<=1.0.0',
        });
        const pack = atom.packages.getLoadedPackage('package-with-config');
        pack.version = pack.metadata.version;
        card = new PackageCard(pack, new SettingsView(), packageManager);
        return jasmine.attachToDOM(card.element);
      });

      it('shows the correct state', function () {
        spyOn(atom.packages, 'isPackageDisabled').andReturn(false);
        card.updateInterfaceState();

        expect(card.element).toHaveClass('deprecated');
        expect(card.refs.packageMessage.textContent).toContain(
          'deprecated APIs',
        );
        expect(card.refs.packageMessage).toHaveClass('text-warning');
        expect(card.refs.settingsButton.disabled).toBe(true);
        expect(card.refs.uninstallButton).toBeVisible();
        expect(card.refs.enablementButton).toBeVisible();
        expect(card.refs.enablementButton.textContent).toBe('Disable');
        return expect(card.refs.enablementButton.disabled).toBe(false);
      });

      return it('displays a disabled enable button when the package is disabled', function () {
        spyOn(atom.packages, 'isPackageDisabled').andReturn(true);
        card.updateInterfaceState();

        expect(card.element).toHaveClass('deprecated');
        expect(card.refs.packageMessage.textContent).toContain(
          'deprecated APIs',
        );
        expect(card.refs.packageMessage).toHaveClass('text-warning');
        expect(card.refs.settingsButton.disabled).toBe(true);
        expect(card.refs.uninstallButton).toBeVisible();
        expect(card.refs.enablementButton).toBeVisible();
        expect(card.refs.enablementButton.textContent).toBe('Enable');
        return expect(card.refs.enablementButton.disabled).toBe(true);
      });
    });

    // NOTE: the mocking here is pretty delicate
    describe('when hasAlternative is true and alternative is core', function () {
      beforeEach(function () {
        spyOn(atom.packages, 'isDeprecatedPackage').andReturn(true);
        spyOn(atom.packages, 'isPackageLoaded').andReturn(false);
        spyOn(atom.packages, 'isPackageDisabled').andReturn(false);
        spyOn(atom.packages, 'getAvailablePackageNames').andReturn([
          'package-with-config',
        ]);
        spyOn(atom.packages, 'getDeprecatedPackageMetadata').andReturn({
          hasAlternative: true,
          alternative: 'core',
        });
        const pack = atom.packages.getLoadedPackage('package-with-config');
        card = new PackageCard(pack, new SettingsView(), packageManager);
        return jasmine.attachToDOM(card.element);
      });

      return it('notifies that the package has been replaced, shows uninstallButton', function () {

        expect(card.element).toHaveClass('deprecated');
        expect(card.refs.packageMessage.textContent).toContain(
          'have been added to core',
        );
        expect(card.refs.packageMessage).toHaveClass('text-warning');
        expect(card.refs.settingsButton).not.toBeVisible();
        expect(card.refs.uninstallButton).toBeVisible();
        return expect(card.refs.enablementButton).not.toBeVisible();
      });
    });

    return describe('when hasAlternative is true and alternative is an installed package', function () {
      beforeEach(function () {
        atom.packages.loadPackage(
          path.join(__dirname, 'fixtures', 'language-test'),
        );
        waitsFor(() => atom.packages.isPackageLoaded('language-test') === true);

        return runs(function () {
          spyOn(PackageCard.prototype, 'isDeprecated').andReturn(true);
          spyOn(atom.packages, 'getDeprecatedPackageMetadata').andReturn({
            hasAlternative: true,
            alternative: 'language-test',
          });
          const pack = atom.packages.getLoadedPackage('package-with-config');
          card = new PackageCard(pack, new SettingsView(), packageManager);
          return jasmine.attachToDOM(card.element);
        });
      });

      return it('notifies that the package has been replaced, shows uninstallButton', function () {

        expect(card.element).toHaveClass('deprecated');
        expect(card.refs.packageMessage.textContent).toContain(
          'has been replaced by language-test',
        );
        expect(card.refs.packageMessage.textContent).toContain(
          'Please uninstall',
        );
        expect(card.refs.packageMessage).toHaveClass('text-warning');
        expect(card.refs.settingsButton).not.toBeVisible();
        expect(card.refs.uninstallButton).toBeVisible();
        return expect(card.refs.enablementButton).not.toBeVisible();
      });
    });
  });
});
