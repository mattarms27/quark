'use strict';

// Compiles files that opt in with one of the prefixes below. The names date from
// when Babel did the work; packages still use them.

const sucrase = require('./sucrase');

const TRANSFORMS = ['jsx', 'flow', 'imports'];

const PREFIXES = [
  '/** @babel */',
  '"use babel"',
  "'use babel'",
  '/* @flow */',
  '// @flow',
];

exports.shouldCompile = (sourceCode) =>
  PREFIXES.some((prefix) => sourceCode.startsWith(prefix));

exports.getCachePath = (sourceCode) =>
  sucrase.getCachePath('js', TRANSFORMS, sourceCode);

exports.compile = (sourceCode, filePath) =>
  sucrase.compile(sourceCode, filePath, TRANSFORMS);
