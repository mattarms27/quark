# Agent sidecar shortcuts

Adds a **Shortcuts** menu to the left of the [sidecar's](../agent-sidecar) **Tools** menu, with commands you use often in a project. Choosing one opens the [terminal](../agent-sidecar-terminal), types the command and runs it in the project folder.

**Add command shortcut** adds one to the menu. The pencil that appears when the mouse is on a shortcut changes or deletes it.

Shortcuts belong to the project folder of the current file and are saved in its `.quark/shortcuts.json`. Commit that file to share them.

```json
{
  "shortcuts": [
    { "name": "Development server", "command": "pnpm dev" }
  ]
}
```

Commands have to be on a single line.
