'use strict';

const sucrase = require('./sucrase');

const TRANSFORMS = ['typescript', 'imports'];

exports.shouldCompile = () => true;

exports.getCachePath = (sourceCode) =>
  sucrase.getCachePath('ts', TRANSFORMS, sourceCode);

exports.compile = (sourceCode, filePath) =>
  sucrase.compile(sourceCode, filePath, TRANSFORMS);
