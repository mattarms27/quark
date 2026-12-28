#!/usr/bin/env node

// Stands in for Claude Code in the specs. It never contacts anything; what it
// does is chosen by the message that it gets.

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
  args,
  cwd: process.cwd(),
  apiKey: process.env.ANTHROPIC_API_KEY || null,
  nested: process.env.CLAUDECODE || null
});

if (args[0] === 'mcp') {
  if (args.includes('broken')) {
    console.error('This server can not be added.');
    process.exit(1);
  }
  process.exit(0);
}
if (process.env.FAKE_CLAUDE_FAILS) {
  console.error('It does not work.');
  process.exit(1);
}

const SESSION = '11111111-2222-3333-4444-555555555555';
const DELAY = Number(process.env.FAKE_CLAUDE_DELAY || 0);
const wait = (ms = DELAY) => new Promise(resolve => setTimeout(resolve, ms));
const emit = message => {
  process.stdout.write(`${JSON.stringify({ session_id: SESSION, ...message })}\n`);
};

let nextId = 1;
let interrupted = false;
const answers = new Map();
const servers = [
  { name: 'files', status: 'connected', scope: 'user', tools: [{ name: 'a' }, { name: 'b' }] },
  { name: 'broken-one', status: 'failed', scope: 'project', error: 'Connection refused' },
  { name: 'mail', status: 'needs-auth', scope: 'claudeai' }
];

const usage = output => ({
  input_tokens: 1000,
  cache_read_input_tokens: 39000,
  cache_creation_input_tokens: 0,
  output_tokens: output
});

// Send one message of the assistant, both in pieces and as a whole.
async function say(...blocks) {
  const id = `message-${nextId++}`;
  const stream = event => emit({ type: 'stream_event', parent_tool_use_id: null, event });
  stream({ type: 'message_start', message: { id, usage: usage(1) } });
  for (const [index, block] of blocks.entries()) {
    const empty = { text: { text: '' }, thinking: { thinking: '' }, tool_use: { input: {} } };
    stream({
      type: 'content_block_start',
      index,
      content_block: { ...block, ...empty[block.type] }
    });
    const [text, type, key] = {
      text: () => [block.text, 'text_delta', 'text'],
      thinking: () => [block.thinking, 'thinking_delta', 'thinking'],
      tool_use: () => [JSON.stringify(block.input), 'input_json_delta', 'partial_json']
    }[block.type]();
    for (const piece of text.match(/[^]{1,12}/g) || []) {
      stream({ type: 'content_block_delta', index, delta: { type, [key]: piece } });
      if (DELAY) await wait();
    }
    emit({ type: 'assistant', parent_tool_use_id: null, message: { id, content: [block] } });
    stream({ type: 'content_block_stop', index });
  }
  stream({ type: 'message_delta', usage: usage(10000) });
  stream({ type: 'message_stop' });
}

function ask(toolName, id, input, suggestions) {
  return new Promise(resolve => {
    const requestId = `request-${nextId++}`;
    answers.set(requestId, resolve);
    emit({
      type: 'control_request',
      request_id: requestId,
      request: {
        subtype: 'can_use_tool',
        tool_name: toolName,
        tool_use_id: id,
        input,
        permission_suggestions: suggestions
      }
    });
  });
}

function finishTool(id, content, failed, result) {
  emit({
    type: 'user',
    parent_tool_use_id: null,
    tool_use_result: result,
    message: {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: id, content, is_error: failed }]
    }
  });
}

async function edit(file, oldText, newText) {
  const id = `tool-${nextId++}`;
  const input = { file_path: file, old_string: oldText, new_string: newText };
  await say({ type: 'text', text: 'I will change it.' }, { type: 'tool_use', id, name: 'Edit', input });
  const answer = await ask('Edit', id, input, [
    { type: 'setMode', mode: 'acceptEdits', destination: 'session' }
  ]);
  log({ answer });
  if (answer.behavior !== 'allow') {
    finishTool(id, answer.message, true);
    return;
  }
  const before = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, before.replace(oldText, () => newText));
  finishTool(id, 'The file was changed.', false, {
    filePath: file,
    structuredPatch: [
      {
        lines: [
          ...oldText.split('\n').map(line => `-${line}`),
          ...newText.split('\n').map(line => `+${line}`)
        ]
      }
    ]
  });
}

const scenarios = {
  async hello() {
    await say(
      { type: 'thinking', thinking: 'They greet me.' },
      {
        type: 'text',
        text: 'Hello **there**\n\n```js\nconst a = 1;\n```\n\n<img src="https://example.com/x.png"><script>window.hacked = true</script>'
      }
    );
  },
  async edit() {
    const file = path.join(process.cwd(), 'file.txt');
    await edit(file, 'two', 'zwei\nzweieinhalb');
    await say({ type: 'text', text: 'Done.' });
  },
  async demo() {
    const file = path.join(process.cwd(), 'greeting.js');
    await edit(
      file,
      "  return 'Hello ' + name;",
      "  if (!name) {\n    return 'Hello, whoever you are!';\n  }\n\n  const time = new Date().getHours();\n  const greeting = time < 12 ? 'Good morning' : 'Good day';\n  return `${greeting}, ${name}!`;"
    );
    await say({
      type: 'text',
      text: 'The greeting now depends on the time of day:\n\n- **Before noon** it says "Good morning".\n- Without a name it greets `whoever you are`.\n\n```js\ngreet(\'Ada\'); // Good morning, Ada!\n```'
    });
  },
  // Change files in every way: two with a tool, the others with a command.
  async tidy() {
    const change = async (name, removed, added) => {
      const id = `tool-${nextId++}`;
      const file = path.join(process.cwd(), name);
      await say({ type: 'tool_use', id, name: 'Write', input: { file_path: file, content: added.join('\n') } });
      if (DELAY) await wait(800);
      fs.writeFileSync(file, added.join('\n'));
      finishTool(id, 'Done.', false, {
        structuredPatch: [{ lines: [...removed.map(line => `-${line}`), ...added.map(line => `+${line}`)] }]
      });
    };
    await change('longer.txt', ['a'], ['a', 'b', 'c']);
    await change('shorter.txt', ['a', 'b', 'c'], ['a']);

    const id = `tool-${nextId++}`;
    await say({ type: 'tool_use', id, name: 'Bash', input: { command: 'rm -r old old.txt && touch new.txt' } });
    await wait(DELAY ? 1500 : 50);
    fs.rmSync('old', { recursive: true });
    fs.rmSync('old.txt');
    fs.writeFileSync('new.txt', 'new');
    fs.writeFileSync('temporary.txt', '');
    fs.rmSync('temporary.txt');
    await wait(50);
    finishTool(id, '', false);
    await say({ type: 'text', text: 'It is tidy now.' });
  },
  async run() {
    const id = `tool-${nextId++}`;
    const input = { command: 'npm test', description: 'Run the tests' };
    await say({ type: 'tool_use', id, name: 'Bash', input });
    const answer = await ask('Bash', id, input, [
      {
        type: 'addRules',
        rules: [{ toolName: 'Bash', ruleContent: 'npm test:*' }],
        behavior: 'allow',
        destination: 'localSettings'
      }
    ]);
    log({ answer });
    finishTool(id, answer.behavior === 'allow' ? 'All passed' : answer.message, answer.behavior !== 'allow');
  },
  async question() {
    const input = {
      questions: [
        {
          question: 'Which color?',
          header: 'Color',
          multiSelect: false,
          options: [
            { label: 'Red', description: 'Like a rose' },
            { label: 'Blue', description: 'Like the sky' }
          ]
        }
      ]
    };
    log({ answer: await ask('AskUserQuestion', 'tool-q', input) });
  },
  async plan() {
    log({ answer: await ask('ExitPlanMode', 'tool-p', { plan: '1. Do *it*' }) });
  },
  async wait() {
    await say({ type: 'tool_use', id: 'tool-w', name: 'Bash', input: { command: 'sleep' } });
    while (!interrupted) await wait(10);
  },
  async crash() {
    console.error('It crashed.');
    process.exit(2);
  }
};

async function handleMessage(text) {
  interrupted = false;
  emit({
    type: 'system',
    subtype: 'init',
    model: 'fake-model',
    permissionMode: 'default'
  });
  let result = '';
  if (scenarios[text]) {
    await scenarios[text]();
  } else {
    result = `You said: ${text}`;
  }
  emit({
    type: 'result',
    subtype: interrupted ? 'error_during_execution' : 'success',
    is_error: false,
    result,
    modelUsage: { 'fake-model': { contextWindow: 200000 } }
  });
}

const handlers = {
  initialize: () => ({
    models: [
      { value: 'default', displayName: 'Default', description: 'Recommended', supportedEffortLevels: ['low', 'high', 'max'] },
      { value: 'big[1m]', displayName: 'Big (1M context)', description: 'For long work' },
      { value: 'small', displayName: 'Small', description: 'Fast' }
    ],
    commands: [
      { name: 'compact', description: 'Summarize the conversation', argumentHint: '' },
      { name: 'review', description: 'Review a change', argumentHint: '<file>' },
      { name: 'clear', description: 'Not this one', argumentHint: '' }
    ],
    account: { email: 'someone@example.com', subscriptionType: 'Max' }
  }),
  get_context_usage: () => ({
    totalTokens: 50000,
    maxTokens: 200000,
    percentage: 25,
    isAutoCompactEnabled: true,
    autoCompactThreshold: 167000,
    categories: [
      { name: 'System prompt', tokens: 10000 },
      { name: 'Messages', tokens: 40000 },
      { name: 'Free space', tokens: 150000 }
    ]
  }),
  mcp_status: () => ({ mcpServers: servers }),
  mcp_toggle: ({ serverName, enabled }) => {
    servers.find(({ name }) => name === serverName).status = enabled ? 'connected' : 'disabled';
  },
  interrupt: () => {
    interrupted = true;
  }
};

readline.createInterface({ input: process.stdin }).on('line', line => {
  const message = JSON.parse(line);
  if (message.type === 'control_request') {
    const { request } = message;
    if (request.subtype !== 'initialize') log({ request });
    const response = (handlers[request.subtype] || (() => ({})))(request);
    emit({
      type: 'control_response',
      response: { subtype: 'success', request_id: message.request_id, response }
    });
  } else if (message.type === 'control_response') {
    const { request_id: id, response } = message.response;
    answers.get(id)(response);
  } else if (message.type === 'user') {
    handleMessage(message.message.content[0].text);
  }
}).on('close', () => process.exit());
