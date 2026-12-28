import js from '@eslint/js';
import globals from 'globals';

// Properties of `window` that look like ordinary variables. Using one by mistake
// wouldn't be noticed, so they have to be written as `window.name` and so on.
const CONFUSING = [
  'close',
  'closed',
  'event',
  'external',
  'find',
  'focus',
  'history',
  'length',
  'location',
  'name',
  'open',
  'opener',
  'origin',
  'parent',
  'print',
  'screen',
  'scroll',
  'self',
  'status',
  'stop',
  'top',
];

const windowGlobals = { ...globals.browser, atom: 'readonly' };
for (const name of CONFUSING) delete windowGlobals[name];

// Modules of the editor that the main process loads too. They can't use anything
// that only exists in a window.
const SHARED = [
  'src/atom-paths.js',
  'src/babel.js',
  'src/coffee-script.js',
  'src/color.js',
  'src/compile-cache.js',
  'src/config-file.js',
  'src/config-schema.js',
  'src/config.js',
  'src/get-app-name.js',
  'src/get-release-channel.js',
  'src/ipc-helpers.js',
  'src/menu-helpers.js',
  'src/module-utils.js',
  'src/native-watcher-registry.js',
  'src/path-watcher.js',
  'src/scope-descriptor.js',
  'src/startup-time.js',
  'src/storage-folder.js',
  'src/sucrase.js',
  'src/text-utils.js',
  'src/typescript.js',
];

// Modules that run in a process of their own, see `src/task.js`.
const TASKS = [
  'src/replace-handler.js',
  'src/scan-handler.js',
  'src/task-bootstrap.js',
  'packages/*/lib/*-handler.js',
  'packages/agent-sidecar-terminal/lib/shell-process.js',
];

const SPECS = ['spec/**', 'packages/*/spec/**', 'packages/*/test/**'];

const unusedVariables = (varsIgnorePattern) => [
  'error',
  {
    args: 'none',
    caughtErrors: 'none',
    ignoreRestSiblings: true,
    // Names of parts that aren't used say what is being skipped.
    destructuredArrayIgnorePattern: '.',
    varsIgnorePattern,
  },
];

export default [
  {
    ignores: [
      '**/node_modules/',
      '**/fixtures/',
      'electron/',
      'out/',
      'release/',
      'vendor/',
      'packages/snippets/lib/snippet-body.js', // generated
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.js', '**/*.mjs', 'script/*'],
    languageOptions: {
      ecmaVersion: 'latest',
      // Some files use `import` and others `require`. This parses both.
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: globals.node,
    },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-irregular-whitespace': ['error', { skipComments: true }],
      // JSX is compiled to calls of these.
      'no-unused-vars': unusedVariables('^(etch|\\$)$'),
      // These find harmless habits of older code rather than mistakes.
      'no-prototype-builtins': 'off',
      'no-useless-assignment': 'off',
      'no-useless-escape': 'off',
    },
  },
  {
    ignores: [
      'script/**',
      'src/main-process/**',
      'spec/main-process/**',
      ...SHARED,
      ...TASKS,
    ],
    languageOptions: { globals: windowGlobals },
  },
  {
    files: TASKS,
    languageOptions: { globals: { emit: 'readonly' } },
  },
  {
    files: SPECS,
    ignores: ['spec/main-process/**'],
    languageOptions: {
      globals: {
        ...globals.jasmine,
        advanceClock: 'readonly',
        waitsForPromise: 'readonly',
      },
    },
    rules: {
      // Specs get their versions of these from a helper, often all at once.
      'no-unused-vars': unusedVariables(
        '^(etch|\\$|f*it|beforeEach|afterEach)$',
      ),
      'no-unassigned-vars': 'off',
      'no-restricted-syntax': [
        'error',
        {
          selector: 'CallExpression[callee.name=/^f+(it|describe)$/]',
          message: 'This would skip all other specs.',
        },
      ],
    },
  },
  {
    files: ['spec/main-process/**'],
    languageOptions: { globals: globals.mocha },
  },
];
