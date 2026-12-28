# Quark

A smaller [Atom](https://github.com/atom/atom): the hackable text editor, without the services that no longer exist and on a current version of Electron.

Quark is a work in progress. It runs from source; there is no packaged build yet.

## Getting started

You need [pnpm](https://pnpm.io), a current Node.js, Python 3 and a C++ toolchain (on macOS, the Xcode Command Line Tools). So far only Apple Silicon Macs have been tested.

```sh
pnpm install
pnpm start                # or: pnpm start ~/some/project
```

The first start compiles the native modules, which takes about a minute. Later starts only rebuild what is missing; `pnpm rebuild:native` recompiles everything.

## Development

- After changing `src/`, `static/` or `packages/`, reload the window (`ctrl-alt-cmd-l`). After changing `src/main-process/`, restart.
- Development state lives in `~/.quark-dev`. Set `ATOM_HOME` to use another directory.
- All bundled packages are in `packages/`. Versions of libraries are set once for all of them, in the catalog in `pnpm-workspace.yaml`.
- Changes to third-party packages are in `patches/`.

```sh
pnpm test                       # everything
pnpm test core                  # the editor itself
pnpm test tabs tree-view        # bundled packages
pnpm test spec/config-spec.js   # a single file
```

```sh
pnpm lint                       # look for mistakes and check the formatting
pnpm format                     # format all JavaScript
```

`eslint.config.mjs` says which globals each part of the code can use. In `src/main-process/`, for example, there is no `atom` or `window`. Add modules that the main process shares with windows to the lists there.

After changing `packages/snippets/lib/snippet-body.pegjs`, run `pnpm build:snippet-parser`.

## License

[MIT](LICENSE.md). Quark is based on Atom, copyright GitHub Inc.
