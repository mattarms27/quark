# Quark

A smaller [Atom](https://github.com/atom/atom): the hackable text editor, without the services that no longer exist and on a current version of Electron.

Quark is a work in progress. You can run it from source or [build the app](#building-the-app) yourself; there are no downloads yet.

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

## Building the app

These commands build a production copy of the app in `release/`:

| Command                 | Target                       | Result                                 |
| ----------------------- | ---------------------------- | -------------------------------------- |
| `pnpm assemble:mac-x86` | macOS, Intel (x86-64)        | `release/Quark-darwin-x64/Quark.app`   |
| `pnpm assemble:mac-arm` | macOS, Apple silicon (ARM64) | `release/Quark-darwin-arm64/Quark.app` |
| `pnpm assemble:win-x86` | Windows, x86-64              | `release/Quark-win32-x64/Quark.exe`    |
| `pnpm assemble:win-arm` | Windows, ARM64               | `release/Quark-win32-arm64/Quark.exe`  |

Run `pnpm install` first. A build takes a few minutes, needs an internet connection the first time to download Electron, and replaces an earlier one for the same target. It works on a copy of the code with its own dependencies, so it doesn't affect `pnpm start`.

- **Build on the system you build for.** The native modules are compiled during the build, which is only possible on the same system. Any Mac can build both macOS versions, and any Windows computer both Windows versions.
- **Windows** needs Python 3 and the _Desktop development with C++_ workload of the [Visual Studio Build Tools](https://visualstudio.microsoft.com/downloads/). For `win-arm`, add the ARM64 build tools. These builds haven't been tested yet.
- **The builds aren't signed with a certificate.** They run on the computer that built them, but macOS and Windows warn about them or block them after a download. To distribute them for macOS, they have to be signed with an Apple Developer ID and notarized.
- **Settings** of the built app are in `~/.quark`, unlike those of `pnpm start`. Set `ATOM_HOME` to use another directory.

The app's name and version come from `package.json`, and its icons from `resources/app-icons/`.

## License

[MIT](LICENSE.md). Quark is based on Atom, copyright GitHub Inc.
