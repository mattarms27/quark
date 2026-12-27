const fs = require('fs');
const path = require('path');
const { shell } = require('electron');

const PackageDetailView = require('../lib/package-detail-view');
const PackageManager = require('../lib/package-manager');
const SettingsView = require('../lib/settings-view');
const SnippetsProvider = {
  getSnippets() {
    return {};
  },
};

describe('PackageDetailView', function () {
  let packageManager = null;
  let view = null;

  beforeEach(function () {
    packageManager = new PackageManager();
    return (view = null);
  });

  const loadPackage = function (packageName, opts = {}) {
    const packagePath = path.join(__dirname, 'fixtures', packageName);
    spyOn(atom.packages, 'getAvailablePackages').andReturn([
      { name: packageName, path: packagePath },
    ]);
    view = new PackageDetailView(
      { name: packageName },
      new SettingsView(),
      packageManager,
      SnippetsProvider,
    );
    return view.beforeShow(opts);
  };

  it('shows an error when the package is not installed', function () {
    view = new PackageDetailView(
      { name: 'some-package' },
      new SettingsView(),
      packageManager,
      SnippetsProvider,
    );
    expect(view.refs.errorMessage.classList.contains('hidden')).toBe(false);
    expect(view.refs.loadingMessage.classList.contains('hidden')).toBe(true);
    expect(view.element.querySelectorAll('.package-card').length).toBe(0);
  });

  it('renders a package when provided in `initialize`', function () {
    atom.packages.loadPackage(
      path.join(__dirname, 'fixtures', 'package-with-config'),
    );
    const pack = atom.packages.getLoadedPackage('package-with-config');
    view = new PackageDetailView(
      pack,
      new SettingsView(),
      packageManager,
      SnippetsProvider,
    );

    // Perhaps there are more things to assert here.
    return expect(view.refs.title.textContent).toBe('Package With Config');
  });

  it('renders the README successfully of an installed package', function () {
    loadPackage('package-with-readme');
    expect(view.packageCard).toBeDefined();
    expect(view.packageCard.refs.packageName.textContent).toBe(
      'package-with-readme',
    );
    return expect(view.element.querySelectorAll('.package-readme').length).toBe(
      1,
    );
  });

  it('renders the README successfully with sanitized html', function () {
    loadPackage('package-with-readme');
    expect(view.element.querySelectorAll('.package-readme script').length).toBe(
      0,
    );
    expect(view.element.querySelectorAll('.package-readme iframe').length).toBe(
      0,
    );
    expect(
      view.element.querySelectorAll(
        '.package-readme input[type="checkbox"][disabled]',
      ).length,
    ).toBe(2);
    expect(
      view.element
        .querySelector('img[alt="AbsoluteImage"]')
        .getAttribute('src'),
    ).toBe('https://example.com/static/image.jpg');
    expect(
      view.element
        .querySelector('img[alt="RelativeImage"]')
        .getAttribute('src'),
    ).toBe(
      path.join(__dirname, 'fixtures/package-with-readme/static/image.jpg'),
    );
    return expect(
      view.element.querySelector('img[alt="Base64Image"]').getAttribute('src'),
    ).toBe(
      'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==',
    );
  });

  it('renders the README when the package path is undefined', function () {
    atom.packages.loadPackage(
      path.join(__dirname, 'fixtures', 'package-with-readme'),
    );
    const pack = atom.packages.getLoadedPackage('package-with-readme');
    delete pack.path;
    view = new PackageDetailView(
      pack,
      new SettingsView(),
      packageManager,
      SnippetsProvider,
    );

    expect(view.packageCard).toBeDefined();
    expect(view.packageCard.refs.packageName.textContent).toBe(
      'package-with-readme',
    );
    return expect(view.element.querySelectorAll('.package-readme').length).toBe(
      1,
    );
  });

  it('triggers a report issue button click and checks that the fallback repository issue tracker URL was opened', function () {
    loadPackage('package-without-bugs-property');
    spyOn(shell, 'openExternal');
    view.refs.issueButton.click();
    return expect(shell.openExternal).toHaveBeenCalledWith(
      'https://github.com/example/package-without-bugs-property/issues',
    );
  });

  it('triggers a report issue button click and checks that the bugs URL string was opened', function () {
    loadPackage('package-with-bugs-property-url-string');
    spyOn(shell, 'openExternal');
    view.refs.issueButton.click();
    return expect(shell.openExternal).toHaveBeenCalledWith(
      'https://example.com/custom-issue-tracker/new',
    );
  });

  it('triggers a report issue button click and checks that the bugs URL was opened', function () {
    loadPackage('package-with-bugs-property-url');
    spyOn(shell, 'openExternal');
    view.refs.issueButton.click();
    return expect(shell.openExternal).toHaveBeenCalledWith(
      'https://example.com/custom-issue-tracker/new',
    );
  });

  it('triggers a report issue button click and checks that the bugs email link was opened', function () {
    loadPackage('package-with-bugs-property-email');
    spyOn(shell, 'openExternal');
    view.refs.issueButton.click();
    return expect(shell.openExternal).toHaveBeenCalledWith(
      'mailto:issues@example.com',
    );
  });

  it("should show 'Packages' as the first breadcrumb by default", function () {
    loadPackage('package-with-readme');
    return expect(view.refs.breadcrumb.textContent).toBe('Packages');
  });

  it('should open repository url', function () {
    loadPackage('package-with-readme');
    spyOn(shell, 'openExternal');
    view.refs.packageRepo.click();
    return expect(shell.openExternal).toHaveBeenCalledWith(
      'https://github.com/example/package-with-readme',
    );
  });

  return it('should open internal package repository url', function () {
    loadPackage('package-internal');
    spyOn(shell, 'openExternal');
    view.refs.packageRepo.click();
    return expect(shell.openExternal).toHaveBeenCalledWith(
      'https://github.com/atom/atom/tree/master/packages/package-internal',
    );
  });
});
