const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

let less = null;

const VERSION = 2;

// Compiles Less stylesheets to CSS and caches the result on disk, along with a
// digest of every file it imported so that changes to those are noticed.
module.exports = class LessCache {
  constructor({ resourcePath, importPaths = [] }) {
    this.cacheDir = path.join(process.env.ATOM_HOME, 'compile-cache', 'less');
    this.lessSearchPaths = [
      path.join(resourcePath, 'static', 'variables'),
      path.join(resourcePath, 'static')
    ];
    this.stats = { hits: 0, misses: 0 };
    this.setImportPaths(importPaths);
  }

  setImportPaths(importPaths = []) {
    this.importPaths = importPaths.concat(this.lessSearchPaths);
  }

  read(stylesheetPath) {
    return this.cssForFile(
      stylesheetPath,
      fs.readFileSync(stylesheetPath, 'utf8')
    );
  }

  cssForFile(stylesheetPath, lessContent) {
    const cachePath = this.getCachePath(stylesheetPath, lessContent);
    const cachedCSS = this.readCache(cachePath);
    if (cachedCSS != null) {
      this.stats.hits++;
      return cachedCSS;
    }

    this.stats.misses++;
    const { css, imports } = this.compile(stylesheetPath, lessContent);
    this.writeCache(cachePath, css, imports);
    return css;
  }

  compile(filename, lessContent) {
    if (!less) {
      less = require('less');
      less = less.default || less;
    }

    let result;
    less.render(
      lessContent,
      {
        filename,
        syncImport: true,
        paths: this.importPaths,
        // Themes were written for Less 2, which evaluated all math.
        math: 'always'
      },
      (error, output) => {
        if (error) throw error;
        result = output;
      }
    );
    return result;
  }

  // The import paths are part of the key because which theme's `ui-variables` or
  // `syntax-variables` gets imported depends on them.
  getCachePath(stylesheetPath, lessContent) {
    const key = [VERSION, stylesheetPath, lessContent, ...this.importPaths];
    return path.join(this.cacheDir, `${digest(key.join('\0'))}.json`);
  }

  readCache(cachePath) {
    try {
      const { css, imports } = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      const isFresh = imports.every(
        ([importPath, importDigest]) =>
          digest(fs.readFileSync(importPath, 'utf8')) === importDigest
      );
      return isFresh ? css : null;
    } catch (error) {
      return null;
    }
  }

  writeCache(cachePath, css, imports) {
    const entries = imports.map(importPath => {
      const absolutePath = path.resolve(importPath);
      return [absolutePath, digest(fs.readFileSync(absolutePath, 'utf8'))];
    });
    fs.mkdirSync(this.cacheDir, { recursive: true });
    fs.writeFileSync(cachePath, JSON.stringify({ css, imports: entries }));
  }
};

function digest(content) {
  return crypto
    .createHash('sha1')
    .update(content, 'utf8')
    .digest('hex');
}
