#!/usr/bin/env node

// Stands in for OpenCode in the specs. It never contacts anything. The messages
// have the same form as those of OpenCode 2.1.

const fs = require('fs');
const path = require('path');
const readline = require('readline');

const args = process.argv.slice(2);
const log = entry => {
  if (process.env.FAKE_CLAUDE_LOG) {
    fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, `${JSON.stringify(entry)}\n`);
  }
};
log({
  agent: 'opencode',
  args,
  cwd: process.cwd(),
  apiKey: process.env.ANTHROPIC_API_KEY || null
});

if (args[0] === 'models') {
  console.log('opencode/big-pickle\nopencode/tiny-free\nother/large');
  process.exit();
}
if (args[0] === 'mcp' && args[1] === 'list') {
  console.log(
    '✓ files   connected\n✗ web     failed: Connection refused\n○ slow    disabled\n! mail    needs auth'
  );
  process.exit();
}
if (args[0] !== 'acp') process.exit();

const SESSION = 'ses_1';
const send = message => {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
};
const update = (sessionUpdate, content) =>
  send({
    method: 'session/update',
    params: { sessionId: SESSION, update: { sessionUpdate, ...content } }
  });
const text = value => ({ type: 'text', text: value });

const answers = new Map();
let nextId = 0;
let cancelled = false;
const request = (method, params) =>
  new Promise(resolve => {
    const id = nextId++;
    answers.set(id, resolve);
    send({ id, method, params: { sessionId: SESSION, ...params } });
  });

const choices = { model: 'opencode/big-pickle', mode: 'build', effort: 'low' };
const getOptions = () => {
  const options = [
    {
      id: 'model',
      name: 'Model',
      category: 'model',
      type: 'select',
      currentValue: choices.model,
      options: [
        { value: 'opencode/big-pickle', name: 'opencode/Big Pickle' },
        { value: 'opencode/tiny-free', name: 'opencode/Tiny Free' },
        { value: 'other/large', name: 'other/Large' }
      ]
    },
    {
      id: 'mode',
      name: 'Session Mode',
      category: 'mode',
      type: 'select',
      currentValue: choices.mode,
      options: [
        { value: 'build', name: 'Build', description: 'The default agent.' },
        { value: 'plan', name: 'Plan', description: 'Read-only agent.' }
      ]
    }
  ];
  if (choices.model === 'other/large') {
    options.push({
      id: 'effort',
      name: 'Effort',
      category: 'thought_level',
      type: 'select',
      currentValue: choices.effort,
      options: [
        { value: 'low', name: 'low' },
        { value: 'high', name: 'high' }
      ]
    });
  }
  return options;
};

const options = [
  { optionId: 'once', kind: 'allow_once', name: 'Allow once' },
  { optionId: 'always', kind: 'allow_always', name: 'Always allow' },
  { optionId: 'reject', kind: 'reject_once', name: 'Reject' }
];

const scenarios = {
  hello() {
    update('agent_thought_chunk', { messageId: 'm1', content: text('They greet ') });
    update('agent_thought_chunk', { messageId: 'm1', content: text('me.') });
    update('agent_message_chunk', { messageId: 'm2', content: text('Hello ') });
    update('agent_message_chunk', { messageId: 'm2', content: text('**there**') });
  },
  edit() {
    const file = path.join(process.cwd(), 'file.txt');
    const oldText = fs.readFileSync(file, 'utf8');
    const newText = oldText.replace('two', 'zwei\nzweieinhalb');
    const locations = [{ path: file }];
    const tool = { toolCallId: 't1', kind: 'edit', title: 'edit' };
    const rawInput = {
      path: 'file.txt',
      oldString: 'two',
      newString: 'zwei\nzweieinhalb'
    };
    update('tool_call', { ...tool, name: 'edit', status: 'pending', locations: [], rawInput: {} });
    update('tool_call_update', { ...tool, status: 'in_progress', locations, rawInput });
    fs.writeFileSync(file, newText);
    update('tool_call_update', {
      toolCallId: 't1',
      status: 'completed',
      locations,
      content: [
        { type: 'content', content: text('Edited file.txt (1 replacement)') },
        { type: 'diff', path: file, oldText, newText }
      ]
    });
  },
  write() {
    const file = path.join(process.cwd(), 'new.txt');
    const locations = [{ path: file }];
    const tool = { toolCallId: 't2', kind: 'edit', title: 'write' };
    update('tool_call', { ...tool, name: 'write', status: 'pending', locations: [], rawInput: {} });
    update('tool_call_update', {
      ...tool,
      status: 'in_progress',
      locations,
      rawInput: { path: 'new.txt', content: 'a\nb' }
    });
    fs.writeFileSync(file, 'a\nb');
    update('tool_call_update', {
      toolCallId: 't2',
      status: 'completed',
      locations,
      content: [{ type: 'content', content: text('Created file') }]
    });
  },
  async ask() {
    const tool = {
      toolCallId: 't3',
      name: 'shell',
      title: 'npm test',
      kind: 'execute',
      status: 'pending',
      locations: [{ path: process.cwd() }],
      rawInput: { command: 'npm test', cwd: process.cwd() }
    };
    update('tool_call', tool);
    const answer = await request('session/request_permission', { toolCall: tool, options });
    log({ answer });
    const rejected = answer.outcome.optionId === 'reject';
    update('tool_call_update', {
      toolCallId: 't3',
      status: rejected ? 'failed' : 'completed',
      content: [{ type: 'content', content: text(rejected ? 'Declined' : 'All passed') }]
    });
    return rejected ? 'cancelled' : 'end_turn';
  },
  async question() {
    const option = title => ({ const: title.toLowerCase(), title, description: `Use ${title}` });
    log({
      answer: await request('elicitation/create', {
        mode: 'form',
        toolCallId: 't4',
        message: 'Questions',
        requestedSchema: {
          type: 'object',
          properties: {
            q0: {
              type: 'string',
              title: 'Indentation',
              description: 'Tabs or spaces?',
              oneOf: [option('Tabs'), option('Spaces')]
            },
            q0_custom: { type: 'string', title: 'Indentation (other)' },
            q1: {
              type: 'array',
              description: 'Which colors?',
              items: { anyOf: [option('Red'), option('Blue')] }
            }
          }
        }
      })
    });
  },
  subagent() {
    const child = {
      _meta: { 'opencode/child-session': { id: 'ses_2', parentID: SESSION, title: 'Look around' } }
    };
    const tool = { toolCallId: 't5', kind: 'think', title: 'subagent' };
    update('tool_call', { ...tool, name: 'subagent', status: 'pending', locations: [], rawInput: {} });
    update('tool_call_update', {
      ...tool,
      status: 'in_progress',
      rawInput: { agent: 'explore', description: 'Look around', prompt: 'x' }
    });
    update('agent_message_chunk', { messageId: 'm9', content: text('Not for the chat'), ...child });
    for (const id of ['a', 'b']) {
      update('tool_call', { toolCallId: `ses_2:${id}`, name: 'glob', title: 'glob', kind: 'search', status: 'pending', rawInput: {}, ...child });
    }
    update('tool_call_update', { toolCallId: 't5', status: 'completed', content: [] });
  },
  plan() {
    const entries = status => [
      { content: 'First', status, priority: 'high' },
      { content: 'Second', status: 'pending', priority: 'low' }
    ];
    update('plan', { entries: entries('in_progress') });
    update('plan', { entries: entries('completed') });
  },
  '/compact'() {
    update('compaction_update', { compactionId: 'c', status: 'in_progress' });
    update('compaction_update', { compactionId: 'c', status: 'completed', summary: [] });
  },
  async wait() {
    update('agent_message_chunk', { messageId: 'm3', content: text('One') });
    while (!cancelled) await new Promise(resolve => setTimeout(resolve, 10));
  }
};

const methods = {
  initialize: () => ({ protocolVersion: 1, agentCapabilities: {} }),
  'session/new': () => {
    setTimeout(() =>
      update('available_commands_update', {
        availableCommands: [
          { name: 'init', description: 'guided AGENTS.md setup' },
          { name: 'compact', description: 'Compact the session' }
        ]
      })
    );
    return { sessionId: SESSION, configOptions: getOptions() };
  },
  'session/resume': ({ sessionId }) => {
    if (sessionId !== SESSION) throw new Error('Session not found');
    return { configOptions: getOptions() };
  },
  'session/delete': () => ({}),
  'session/set_config_option': ({ configId, value }) => {
    if (configId === 'model' && value === 'opencode/tiny-free') {
      throw new Error('model not found');
    }
    choices[configId] = value;
    return { configOptions: getOptions() };
  },
  'session/prompt': async ({ prompt }) => {
    cancelled = false;
    const [{ text: message }] = prompt;
    let stopReason;
    if (scenarios[message]) {
      stopReason = await scenarios[message]();
    } else {
      update('agent_message_chunk', { messageId: `m-${message}`, content: text(`You said: ${message}`) });
    }
    update('usage_update', { used: 7000, size: 200000, cost: { amount: 0, currency: 'USD' } });
    return { stopReason: cancelled ? 'cancelled' : stopReason || 'end_turn' };
  }
};

readline.createInterface({ input: process.stdin }).on('line', async line => {
  const { id, method, params, result } = JSON.parse(line);
  if (!method) {
    answers.get(id)(result);
    return;
  }
  log({ request: { method, params } });
  if (method === 'session/cancel') {
    cancelled = true;
    return;
  }
  try {
    send({ id, result: await methods[method](params) });
  } catch (error) {
    send({ id, error: { code: -32602, message: error.message } });
  }
}).on('close', () => process.exit());
