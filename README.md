<img src="resources/branding/favicon.svg" width="96" alt="">

# Quark

A smaller [Atom](https://github.com/atom/atom): the hackable text editor, without the services that no longer exist and on a current version of Electron.

Quark is a work in progress. You can install it on a Mac as described below, [run it from source](#running-from-source) or [build the app](#building-the-app) yourself.

## Installing Quark on macOS

1. Download the disk image for your Mac from the [latest release](https://github.com/mattarms27/quark/releases/latest):
   - **Apple silicon** (M1 or later): the file that ends in `darwin-arm64.dmg`
   - **Intel**: the file that ends in `darwin-x64.dmg`
2. Open it, and drag Quark into the Applications folder.
3. Before you open Quark for the first time, run this in the Terminal:

   ```sh
   xattr -cr /Applications/Quark.app
   ```

4. Open Quark from the Applications folder.

Step 3 is needed because Quark isn't signed with an Apple Developer ID yet. Without it, macOS refuses to open the app, or says that it is damaged. The command removes the mark that macOS puts on downloads, for Quark only. Only do this with a copy that you downloaded from this repository.

You only have to do this once. Quark tells you about new versions when it starts, and installs them for you.

## Running from source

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
- **The builds aren't signed with a certificate.** They run on the computer that built them, but macOS and Windows warn about them or block them after a download. On macOS, people have to run [a command](#installing-quark-on-macos) before they open Quark for the first time, until the builds are signed with an Apple Developer ID and notarized.
- **Settings** of the built app are in `~/.quark`, unlike those of `pnpm start`. Set `ATOM_HOME` to use another directory.

The app's name and version come from `package.json`, and its icons from `resources/app-icons/`.

## Releasing a new version

Quark looks for the [latest release](https://github.com/mattarms27/quark/releases/latest) of this repository each time it starts. If that is newer, it offers to install it. To release one:

1. Change the `version` in `package.json`, for example to `2.1.0`, and commit it.
2. Run the `assemble` command for each target. Besides the app, it makes the files for the release:

   | File in `release/`               | Purpose                                                         |
   | -------------------------------- | --------------------------------------------------------------- |
   | `Quark-2.1.0-darwin-arm64.dmg`   | For people who install Quark for the first time on macOS        |
   | `Quark-2.1.0-darwin-arm64.zip`   | What Quark downloads to update itself. **Don't rename it**      |
   | `Quark-2.1.0-win32-x64.zip`      | Both of these on Windows                                        |

3. Create a release with the version as its tag, and attach the files. Quark shows the notes to its users:

   ```sh
   gh release create v2.1.0 release/Quark-2.1.0-* --title "Quark 2.1.0" --notes "What is new"
   ```

- **A draft or pre-release** isn't offered to anyone. Use a draft if the files for some targets come later.
- **Computers without a matching file** in the release aren't told about it at startup.
- **The first install** on macOS has to be moved to the Applications folder. Quark can't replace itself in a disk image.
- **An update is only installed** if it matches the checksum that GitHub has for the file, has a valid signature and starts on that computer. If Quark was signed with an Apple Developer ID, the update has to be from the same developer.

The code for this is in `src/main-process/updates/` and `packages/updates/`.

## License

[MIT](LICENSE.md). Quark is based on Atom, copyright GitHub Inc.
