# Agent sidecar chat

Adds **Agents** to the [sidecar](../agent-sidecar), a chat with a coding agent. That is Claude Code or OpenCode, depending on the model that is chosen.

The chat runs the `claude` or `opencode` command that is installed on this computer, with the accounts that it is signed in to. Quark doesn't handle credentials, and it hides `ANTHROPIC_API_KEY` from them unless a setting says otherwise, because using a key is billed separately.

Claude Code asks before it changes files, unless another mode is chosen. OpenCode only asks if its own configuration says so, which is why the chat warns about it.

## How it works

- `lib/session.js` is a conversation with any agent: a list of items (messages, tools, questions) and a state. The views only know about those.
- `lib/claude-session.js` and `lib/claude-process.js` talk to `claude`.
- `lib/acp-session.js` and `lib/acp-process.js` talk to agents that speak the [Agent Client Protocol](https://agentclientprotocol.com). `lib/opencode-session.js` adds what is particular to OpenCode.
- `lib/agents.js` lists the agents. A new one needs a subclass of `Session`, or of `AcpSession` if it speaks that protocol, and no new views.
- `lib/chat-view.js` and the files it uses display a session.
- `lib/live-edits.js` replays changes to the open file as fast typing. The file on disk is always complete, and saving, typing or using a command in the editor completes the replay first.
- `lib/change-tracker.js` finds out which files an agent has changed, and `lib/file-glow.js` makes them glow in the tree once it is done.

The messages of `claude` are described by the types of the package `@anthropic-ai/claude-agent-sdk`. Control requests, such as asking for permission, are not documented otherwise and may change.

## Specs

The specs run `spec/fixtures/fake-claude.js` and `spec/fixtures/fake-opencode.js` instead of the agents. They never start the real ones.
