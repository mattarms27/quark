# Agent sidecar terminal

Adds a terminal to the [sidecar](../agent-sidecar). It starts your login shell in the project folder of the current file and uses the editor's font and syntax theme.

Other packages can run a command in it with the `agent-sidecar-terminal` service. `run({ command, cwd })` opens the terminal, types the command and runs it. If another program is running, it first asks whether to stop that. If the shell is in another folder than `cwd`, it goes there first.

The session ends when the shell exits, when it is killed from the close button's context menu, or when the window is closed or reloaded.
