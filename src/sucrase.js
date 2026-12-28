'use strict';

const crypto = require('crypto');
const path = require('path');

let sucrase = null;
let version = null;

const DEFAULT_OPTIONS = {
  jsxRuntime: 'classic',
  production: true,
  // Atom packages expect `require()` of a module whose only export is a default
  // export to return that export, as Babel 5 did.
  enableLegacyBabel5ModuleInterop: true,
};

// Returns the path, relative to the compile cache directory, for source code
// compiled with the given sucrase transforms.
exports.getCachePath = function (directory, transforms, sourceCode) {
  if (!version) version = require('sucrase/package.json').version;
  return path.join(
    directory,
    digest(['sucrase', version, JSON.stringify([DEFAULT_OPTIONS, transforms])]),
    digest([sourceCode]) + '.js',
  );
};

exports.compile = function (sourceCode, filePath, transforms) {
  if (!sucrase) sucrase = require('sucrase');

  const options = {
    ...DEFAULT_OPTIONS,
    transforms,
    filePath,
    sourceMapOptions: { compiledFilename: filePath },
  };

  // Honor `/** @jsx etch.dom */`, which sucrase only accepts as an option.
  const pragma = /@jsx\s+([\w$.]+)/.exec(sourceCode);
  if (pragma) options.jsxPragma = pragma[1];

  const { code, sourceMap } = sucrase.transform(sourceCode, options);
  sourceMap.sourcesContent = [sourceCode];
  const encodedMap = Buffer.from(JSON.stringify(sourceMap)).toString('base64');
  return `${code}\n//# sourceMappingURL=data:application/json;charset=utf-8;base64,${encodedMap}\n`;
};

function digest(parts) {
  return crypto
    .createHash('sha1')
    .update(parts.join('\0'), 'utf8')
    .digest('hex');
}
