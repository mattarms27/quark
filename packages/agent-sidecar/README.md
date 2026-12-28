# Agent sidecar

A panel to the right of the editor that shows one development tool at a time. Tools are opened from the **Tools** menu at the end of the tab bar.

Closing a tool hides it and keeps its session running. To end the session, right-click the close button and choose **Kill Session**. This asks for confirmation first.

## Adding a menu

`addMenu` adds another dropdown to the left of **Tools**. `packages/agent-sidecar-shortcuts` is an example.

```js
sidecar.addMenu({
  id: 'shortcuts',
  name: 'Shortcuts',
  icon: 'zap',
  getItems: () => [{ label: 'Say hello', onSelect: () => alert('Hello') }]
});
```

`getItems` is called whenever the menu is opened. `lib/menu.js` describes what an item can have. The command `agent-sidecar:show-<id>` opens the menu too.

## Adding a tool

Every tool is a package of its own that consumes the `agent-sidecar` service. `packages/agent-sidecar-terminal` is an example.

In `package.json`:

```json
"consumedServices": {
  "agent-sidecar": {
    "versions": { "^1.0.0": "consumeSidecar" }
  }
}
```

In the main module:

```js
consumeSidecar(sidecar) {
  return sidecar.addTool({
    id: 'terminal',
    name: 'Terminal',
    icon: 'terminal',
    killWarning: 'Any active processes running in the terminal will be terminated.',
    createView: ({ endSession }) => new TerminalView({ endSession })
  });
}
```

- `id` identifies the tool. It also names the command that opens it, `agent-sidecar:open-<id>`.
- `name` is shown in the menu, and on the button while the tool is open.
- `icon` is the name of one of the icons in `static/variables/octicon-utf-codes.less`.
- `killWarning` (optional) says what is lost when the session is killed. It is shown when asking for confirmation.
- `createView` is called when a new session starts. It returns an object with
  - `element`, which fills the panel,
  - `focus()`, called when the tool is opened, and
  - `destroy()`, called when the session ends.

A view calls `endSession()` when it ends by itself, for example because a process exited.

The service also has `toggleMenu({ button, items, align })`, which shows the same kind of dropdown as the **Tools** button. `lib/menu.js` describes the options, which can include submenus. `confirm({ title, message, confirmLabel, cancelLabel, onConfirm, onCancel })` asks a question on top of the open tool. The disposable that `addTool` returns has a method `open()`, which shows the tool.

New packages in `packages/` must also be listed under `dependencies` and `packageDependencies` in the `package.json` of the editor.
