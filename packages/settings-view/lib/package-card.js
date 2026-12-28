/** @babel */
/** @jsx etch.dom */

import { CompositeDisposable, Disposable } from 'atom';
import createDOMPurify from 'dompurify';
import etch from 'etch';
import { marked } from 'marked';

import { ownerFromRepository } from './utils';

export default class PackageCard {
  constructor(pack, settingsView, packageManager, options = {}) {
    this.pack = pack;
    this.settingsView = settingsView;
    this.packageManager = packageManager;
    this.disposables = new CompositeDisposable();

    this.type = this.pack.theme ? 'theme' : 'package';
    this.name = this.pack.name;
    this.onSettingsView = options.onSettingsView;

    etch.initialize(this);

    this.handlePackageEvents();
    this.handleButtonEvents(options);

    // themes have no status and cannot be dis/enabled
    if (this.type === 'theme') {
      this.refs.statusIndicator.remove();
      this.refs.enablementButton.remove();
    }

    if (atom.packages.isBundledPackage(this.pack.name)) {
      this.refs.uninstallButton.remove();
    }

    this.updateInterfaceState();
  }

  render() {
    const owner = ownerFromRepository(this.pack.repository);

    return (
      <div className="package-card col-lg-8">
        <div className="body">
          <h4 className="card-name">
            <a className="package-name" ref="packageName">
              {this.pack.name || ''}
            </a>
            <span className="package-version">
              <span ref="versionValue" className="value">
                {String(this.pack.version)}
              </span>
            </span>

            <span className="deprecation-badge highlight-warning inline-block">
              Deprecated
            </span>
          </h4>
          <span ref="packageDescription" className="package-description">
            {this.pack.description || ''}
          </span>
          <div ref="packageMessage" className="package-message" />
        </div>

        <div className="meta">
          <div ref="metaUserContainer" className="meta-user">
            <a
              ref="loginLink"
              className="author"
              href={`https://github.com/${owner}`}
            >
              {owner}
            </a>
          </div>
          <div className="meta-controls">
            <div className="btn-toolbar">
              <div ref="packageActionButtonGroup" className="btn-group">
                <button
                  type="button"
                  className="btn icon icon-gear settings"
                  ref="settingsButton"
                >
                  Settings
                </button>
                <button
                  type="button"
                  className="btn icon icon-trashcan uninstall-button"
                  ref="uninstallButton"
                >
                  Uninstall
                </button>
                <button
                  type="button"
                  className="btn icon icon-playback-pause enablement"
                  ref="enablementButton"
                >
                  <span className="disable-text">Disable</span>
                </button>
                <button
                  type="button"
                  className="btn status-indicator"
                  tabIndex="-1"
                  ref="statusIndicator"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  update() {}

  destroy() {
    this.disposables.dispose();
    return etch.destroy(this);
  }

  listen(element, handler) {
    element.addEventListener('click', handler);
    this.disposables.add(
      new Disposable(() => {
        element.removeEventListener('click', handler);
      }),
    );
  }

  handleButtonEvents(options) {
    if (options.onSettingsView) {
      this.refs.settingsButton.style.display = 'none';
    } else {
      const showSettings = (event) => {
        event.stopPropagation();
        this.settingsView.showPanel(this.pack.name, {
          back: options.back,
          pack: this.pack,
        });
      };
      this.listen(this.element, showSettings);
      this.listen(this.refs.settingsButton, showSettings);
    }

    this.listen(this.refs.uninstallButton, (event) => {
      event.stopPropagation();
      this.uninstall();
    });

    this.listen(this.refs.enablementButton, (event) => {
      event.stopPropagation();
      event.preventDefault();
      if (this.isDisabled()) {
        atom.packages.enablePackage(this.pack.name);
      } else {
        atom.packages.disablePackage(this.pack.name);
      }
    });
  }

  updateInterfaceState() {
    this.refs.versionValue.textContent = this.pack.version;
    this.updateSettingsState();
    this.updateInstalledState();
    this.updateDisabledState();
    this.updateDeprecatedState();
  }

  updateSettingsState() {
    const isVisible = this.hasSettings() && !this.onSettingsView;
    this.refs.settingsButton.style.display = isVisible ? '' : 'none';
  }

  updateInstalledState() {
    const display = this.isInstalled() ? '' : 'none';
    this.refs.packageActionButtonGroup.style.display = display;
    this.refs.uninstallButton.style.display = display;
  }

  updateDisabledState() {
    if (this.isDisabled()) {
      this.displayDisabledState();
    } else if (this.element.classList.contains('disabled')) {
      this.displayEnabledState();
    }
  }

  displayEnabledState() {
    this.element.classList.remove('disabled');
    if (this.type === 'theme') {
      this.refs.enablementButton.style.display = 'none';
    }
    this.refs.enablementButton.querySelector('.disable-text').textContent =
      'Disable';
    this.refs.enablementButton.classList.add('icon-playback-pause');
    this.refs.enablementButton.classList.remove('icon-playback-play');
    this.refs.statusIndicator.classList.remove('is-disabled');
  }

  displayDisabledState() {
    this.element.classList.add('disabled');
    this.refs.enablementButton.querySelector('.disable-text').textContent =
      'Enable';
    this.refs.enablementButton.classList.add('icon-playback-play');
    this.refs.enablementButton.classList.remove('icon-playback-pause');
    this.refs.statusIndicator.classList.add('is-disabled');
    this.refs.enablementButton.disabled = this.isDeprecated();
  }

  updateDeprecatedState() {
    if (this.isDeprecated()) {
      this.displayDeprecatedState();
    } else if (this.element.classList.contains('deprecated')) {
      this.element.classList.remove('deprecated');
      this.refs.packageMessage.classList.remove('text-warning');
      this.refs.packageMessage.textContent = '';
    }
  }

  displayDeprecatedState() {
    this.element.classList.add('deprecated');
    this.refs.settingsButton.disabled = true;
    this.refs.packageMessage.classList.add('text-warning');

    const info = atom.packages.getDeprecatedPackageMetadata(this.pack.name);
    if (info && info.hasAlternative) {
      // All that is left to do is uninstalling it.
      this.refs.settingsButton.remove();
      this.refs.enablementButton.remove();
    }

    const message = this.getDeprecationMessage(info);
    if (message) {
      this.refs.packageMessage.innerHTML = createDOMPurify().sanitize(
        marked.parse(message, { breaks: true }),
      );
    }
  }

  getDeprecationMessage(info) {
    if (!info) return;

    if (info.hasDeprecations) {
      return (
        info.message ||
        'This package has not been loaded due to using deprecated APIs.'
      );
    } else if (info.hasAlternative && info.alternative === 'core') {
      const message =
        info.message ||
        `The features in \`${this.pack.name}\` have been added to core.`;
      return `${message} Please uninstall this package.`;
    } else if (info.hasAlternative && info.alternative) {
      return `\`${this.pack.name}\` has been replaced by \`${info.alternative}\`. Please uninstall this package.`;
    }
  }

  handlePackageEvents() {
    const updateDisabledState = (pack) => {
      if (pack.name === this.pack.name) this.updateDisabledState();
    };
    this.disposables.add(
      atom.packages.onDidDeactivatePackage(updateDisabledState),
      atom.packages.onDidActivatePackage(updateDisabledState),
      atom.config.onDidChange('core.disabledPackages', () => {
        this.updateDisabledState();
      }),
    );

    this.subscribeToPackageEvent(
      'package-uninstalling theme-uninstalling',
      () => {
        this.updateInterfaceState();
        this.refs.enablementButton.disabled = true;
        this.refs.uninstallButton.disabled = true;
        this.refs.uninstallButton.classList.add('is-uninstalling');
      },
    );

    this.subscribeToPackageEvent(
      'package-uninstalled package-uninstall-failed theme-uninstalled theme-uninstall-failed',
      () => {
        this.refs.enablementButton.disabled = false;
        this.refs.uninstallButton.disabled = false;
        this.refs.uninstallButton.classList.remove('is-uninstalling');
        this.updateInterfaceState();
      },
    );
  }

  subscribeToPackageEvent(event, callback) {
    this.disposables.add(
      this.packageManager.on(event, ({ pack, error }) => {
        if (pack.name === this.pack.name) callback(pack, error);
      }),
    );
  }

  isInstalled() {
    return this.packageManager.isPackageInstalled(this.pack.name);
  }

  isDisabled() {
    return atom.packages.isPackageDisabled(this.pack.name);
  }

  isDeprecated() {
    return atom.packages.isDeprecatedPackage(this.pack.name, this.pack.version);
  }

  hasSettings() {
    return this.packageManager.packageHasSettings(this.pack.name);
  }

  uninstall() {
    return this.packageManager.uninstall(this.pack).catch((error) => {
      console.error(error.message, error.stderr);
    });
  }
}
