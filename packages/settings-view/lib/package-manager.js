const _ = require('underscore-plus');
const { CompositeDisposable, Emitter } = require('atom');
const { shell } = require('electron');
const fs = require('fs');
const path = require('path');

// Lists, inspects and removes the packages that are on this computer.
module.exports = class PackageManager {
  constructor() {
    this.emitter = new Emitter();
  }

  isPackageInstalled(packageName) {
    return (
      atom.packages.isPackageLoaded(packageName) ||
      atom.packages.getAvailablePackageNames().includes(packageName)
    );
  }

  packageHasSettings(packageName) {
    const hasGrammars = atom.grammars
      .getGrammars()
      .some((grammar) => grammar.path && grammar.packageName === packageName);
    if (hasGrammars) return true;

    const pack = atom.packages.getLoadedPackage(packageName);
    if (pack != null && !atom.packages.isPackageActive(packageName)) {
      pack.activateConfig();
    }
    const schema = atom.config.getSchema(packageName);
    return schema != null && schema.type !== 'any';
  }

  loadMetadata(pack) {
    try {
      return atom.packages.loadPackageMetadata(pack);
    } catch (error) {
      // One broken package should not hide all the others.
      console.error(`Error reading the metadata of ${pack.name}`, error);
      return null;
    }
  }

  // Resolves with the metadata of every installed package and theme, including
  // disabled ones, by where it comes from.
  async getInstalled() {
    const installed = { core: [], dev: [], git: [], user: [] };
    const devPackagesPath = path.join(
      atom.getConfigDirPath(),
      'dev',
      'packages',
    );

    for (const pack of atom.packages.getAvailablePackages()) {
      const metadata = this.loadMetadata(pack);
      if (!metadata) continue;

      let type = 'user';
      if (pack.isBundled || atom.packages.isBundledPackage(pack.name)) {
        type = 'core';
      } else if (pack.path.startsWith(devPackagesPath + path.sep)) {
        type = 'dev';
      } else if (metadata.apmInstallSource?.type === 'git') {
        type = 'git';
      }
      installed[type].push({ ...metadata, name: pack.name });
    }

    return installed;
  }

  // Moves a package to the trash.
  async uninstall({ name, theme }) {
    const pack = { name, theme };
    this.emitPackageEvent('uninstalling', pack);

    try {
      const { path: packagePath } = atom.packages
        .getAvailablePackages()
        .find((available) => available.name === name);

      if (atom.packages.isPackageActive(name)) {
        await atom.packages.deactivatePackage(name);
      }
      if (atom.packages.isPackageLoaded(name)) {
        atom.packages.unloadPackage(name);
      }

      if (fs.lstatSync(packagePath).isSymbolicLink()) {
        // Only the link belongs to us, not the project that it points to.
        fs.unlinkSync(packagePath);
      } else {
        await shell.trashItem(packagePath);
      }

      atom.config.removeAtKeyPath('core.disabledPackages', name);
      this.emitPackageEvent('uninstalled', pack);
    } catch (cause) {
      const error = new Error(`Uninstalling \u201C${name}\u201D failed.`);
      error.stderr = cause.message;
      this.emitPackageEvent('uninstall-failed', pack, error);
      throw error;
    }
  }

  getPackageTitle({ name }) {
    return _.undasherize(_.uncamelcase(name));
  }

  getRepositoryUrl({ metadata }) {
    const { repository } = metadata;
    let repoUrl = repository?.url ?? repository ?? '';
    if (repoUrl.match('git@github')) {
      repoUrl = `https://github.com/${repoUrl.split(':')[1]}`;
    }
    return repoUrl
      .replace(/\.git$/, '')
      .replace(/\/+$/, '')
      .replace(/^git\+/, '');
  }

  getRepositoryBugUri({ metadata }) {
    const { bugs } = metadata;
    if (typeof bugs === 'string') return bugs;

    const bugUri =
      bugs?.url ??
      bugs?.email ??
      this.getRepositoryUrl({ metadata }) + '/issues/new';
    return bugUri.includes('@') ? 'mailto:' + bugUri : bugUri;
  }

  // Events are named `theme-foo` or `package-foo` depending on what they are
  // about.
  emitPackageEvent(eventName, pack, error) {
    const type = pack.theme || pack.metadata?.theme ? 'theme' : 'package';
    this.emitter.emit(`${type}-${eventName}`, { pack, error });
  }

  on(selectors, callback) {
    const subscriptions = new CompositeDisposable();
    for (const selector of selectors.split(' ')) {
      subscriptions.add(this.emitter.on(selector, callback));
    }
    return subscriptions;
  }
};
