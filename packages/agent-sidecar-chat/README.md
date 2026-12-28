# Agent sidecar chat

Adds **Agents** to the [sidecar](../agent-sidecar), a chat with a coding agent. For now that is Claude Code.

The chat runs the `claude` command that is installed on this computer, with the account that it is signed in to. Quark doesn't handle credentials, and it hides `ANTHROPIC_API_KEY` from the command unless a setting says otherwise, because using a key is billed separately.

## How it works

- `lib/claude-process.js` starts `claude` and exchanges JSON messages with it.
- `lib/claude-session.js` turns these into a list of items (messages, tools, questions) and a state. The views only know about those, so another agent needs a class like this one and no new views.
- `lib/chat-view.js` and the files it uses display a session.
- `lib/live-edits.js` replays changes to the open file as fast typing. The file on disk is always complete, and saving, typing or using a command in the editor completes the replay first.

The messages of `claude` are described by the types of the package `@anthropic-ai/claude-agent-sdk`. Control requests, such as asking for permission, are not documented otherwise and may change.

## Specs

The specs run `spec/fixtures/fake-claude.js` instead of `claude`. They never start the real one.
