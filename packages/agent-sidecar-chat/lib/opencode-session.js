const path = require('path');
const AcpProcess = require('./acp-process');
const AcpSession = require('./acp-session');
const { findCommand } = require('./environment');
const JsonProcess = require('./json-process');
const { splitCommand } = require('./session');

const TOOL_NAMES = {
  edit: 'Edit',
  glob: 'Glob',
  grep: 'Grep',
  read: 'Read',
  shell: 'Bash',
  skill: 'Skill',
  subagent: 'Agent',
  todowrite: 'TodoWrite',
  webfetch: 'WebFetch',
  websearch: 'WebSearch',
  write: 'Write',
};

// A conversation with OpenCode.
//
// OpenCode decides by its own configuration what it asks about, which is almost
// nothing by default.
module.exports = class OpenCodeSession extends AcpSession {
  static id = 'opencode';
  static label = 'OpenCode';
  static installHint = 'Get it at opencode.ai.';
  static signInCommand = 'opencode auth login';
  static trustNotice =
    'OpenCode can read, change and run files here without asking. It also uses the settings, plugins and MCP servers that the folder contains, so only go on if you trust where it came from.';
  static warning = {
    title: "You're on your own with this one",
    message:
      "OpenCode doesn't ask before it changes files or runs commands. Everything it does is accepted automatically. If it does something unexpected, that's between you and your Git history.",
    confirmLabel: 'I like to live dangerously',
  };

  static getCommand() {
    return findCommand({
      name: 'opencode',
      configured: atom.config.get('agent-sidecar-chat.opencodePath'),
      directories: ['~/.opencode/bin'],
    });
  }

  static run(args, cwd) {
    return JsonProcess.run({
      name: this.label,
      command: this.getCommand(),
      args,
      cwd,
    });
  }

  static async listModels({ cwd }) {
    const output = await this.run(['models'], cwd);
    return output
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => /^[^\s/]+\/\S+$/.test(line))
      .map((value) => describeModel(value, getModelName(value)));
  }

  constructor(options) {
    super(options);
    this.isNew = !this.sessionId;
    this.setState({
      features: {
        mcpScopes: [
          ['project', 'Everyone in this project'],
          ['global', 'Only me, everywhere'],
        ],
      },
    });
  }

  launch() {
    return new AcpProcess({
      name: 'OpenCode',
      command: OpenCodeSession.getCommand(),
      args: ['acp'],
      cwd: this.cwd,
    });
  }

  destroy() {
    // OpenCode stores a session as soon as it is created. Don't fill its history
    // with those that were never used.
    if (
      this.process &&
      this.isNew &&
      this.sessionId &&
      this.items.length === 0
    ) {
      this.process
        .request('session/delete', { sessionId: this.sessionId })
        .catch(() => {});
      this.process.end();
      this.process = null;
    }
    super.destroy();
  }

  describeModel({ value, name }) {
    return describeModel(value, name.slice(name.indexOf('/') + 1));
  }

  describeTool(tool) {
    const { name, input } = super.describeTool(tool);
    const [location] = tool.locations || [];
    const { path: file, oldString, newString, cwd, ...rest } = input;
    if (file && !rest.file_path && tool.kind !== 'search') {
      rest.file_path = path.resolve(this.cwd, file);
    }
    if (location && tool.kind === 'edit') rest.file_path = location.path;
    if (file && tool.kind === 'search') rest.path = file;
    if (oldString !== undefined) rest.old_string = oldString;
    if (newString !== undefined) rest.new_string = newString;
    return { name: TOOL_NAMES[tool.name] || name, input: rest };
  }

  getChildSession({ _meta: meta }) {
    return meta && meta['opencode/child-session'];
  }

  handleMessage(message) {
    super.handleMessage(message);
    const { update = {} } = message.params || {};
    const { _meta: meta } = update;
    if (update.sessionUpdate === 'session_info_update' && meta) {
      if (meta['opencode/retry']) this.setState({ activity: 'Trying again' });
    }
  }

  // The only way to get these is a list that is meant to be read:
  //
  //   ✓ files  connected
  //   ✗ web    failed: Connection refused
  async getMcpServers() {
    const output = await OpenCodeSession.run(['mcp', 'list'], this.cwd);
    return output
      .split('\n')
      .map((line) =>
        line.match(
          /^\s*\S\s+(\S+)\s+(connected|disabled|failed|pending|needs[\s_-]auth\S*)(?::\s*(.*))?/i,
        ),
      )
      .filter(Boolean)
      .map(([, name, status, error]) => ({
        name,
        status: /^needs/i.test(status) ? 'needs-auth' : status.toLowerCase(),
        error,
        signInHint: `Run opencode mcp auth ${name} in the terminal to sign in.`,
      }));
  }

  async addMcpServer({ name, target, scope }) {
    const args = ['mcp', 'add', name];
    if (scope === 'global') args.push('--global');
    if (/^https?:\/\//.test(target)) {
      args.push('--url', target);
    } else {
      args.push('--', ...splitCommand(target));
    }
    await OpenCodeSession.run(args, this.cwd);
    await this.restart();
  }
};

function describeModel(value, displayName) {
  return { value, displayName, group: value.slice(0, value.indexOf('/')) };
}

// `opencode/big-pickle` → `Big Pickle`
function getModelName(value) {
  return value
    .slice(value.indexOf('/') + 1)
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}
