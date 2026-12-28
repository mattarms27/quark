const fs = require('fs');
const os = require('os');
const path = require('path');
const { until } = require('./helpers');

describe('AI chat', () => {
  let workspaceElement, sidecar, chat, directory, logFile;

  const element = () => chat().element;
  const find = (selector) => element().querySelector(selector);
  const findAll = (selector) => [...element().querySelectorAll(selector)];
  const findButton = (label, parent = element()) =>
    [...parent.querySelectorAll('button')].find(
      (button) => button.textContent === label,
    );
  const text = () => find('.agent-chat-log').textContent;
  const state = () => chat().session.state;
  const getLog = () =>
    fs
      .readFileSync(logFile, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  const getLast = (key) =>
    getLog()
      .filter((entry) => entry[key])
      .map((entry) => entry[key])
      .pop();
  const type = (message) => {
    chat().composer.editor.setText(message);
    atom.commands.dispatch(
      chat().composer.editor.getElement(),
      'agent-sidecar-chat:send',
    );
  };
  const isReady = () => state().status === 'ready' && !chat().frame;
  const send = async (message) => {
    type(message);
    await until(`the answer to ${message}`, isReady);
  };
  const open = async ({ trust = true } = {}) => {
    atom.commands.dispatch(workspaceElement, 'agent-sidecar:open-chat');
    if (!trust) return;
    findButton('Trust this folder').click();
    await until('it is ready', () => state().models.length > 0 && isReady());
  };

  beforeEach(async () => {
    jasmine.useRealClock();
    localStorage.removeItem('agent-sidecar-chat');
    directory = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'chat-')),
    );
    fs.writeFileSync(path.join(directory, 'file.txt'), 'one\ntwo\nthree\n');
    logFile = path.join(directory, 'log');
    fs.writeFileSync(logFile, '');
    process.env.FAKE_CLAUDE_LOG = logFile;
    process.env.ANTHROPIC_API_KEY = 'secret';
    process.env.CLAUDECODE = '1';
    atom.project.setPaths([directory]);

    workspaceElement = atom.workspace.getElement();
    workspaceElement.style.width = '1000px';
    workspaceElement.style.height = '700px';
    jasmine.attachToDOM(workspaceElement);
    await atom.packages.activatePackage('agent-sidecar-chat');
    // Never run the real Claude Code.
    atom.config.set(
      'agent-sidecar-chat.claudePath',
      path.join(__dirname, 'fixtures', 'fake-claude.js'),
    );
    // Nor the real OpenCode.
    atom.config.set(
      'agent-sidecar-chat.opencodePath',
      path.join(__dirname, 'fixtures', 'fake-opencode.js'),
    );
    const { mainModule } = await atom.packages.activatePackage('agent-sidecar');
    sidecar = mainModule.sidecar;
    chat = () => sidecar.views.get('chat');
  });

  afterEach(async () => {
    await atom.packages.deactivatePackage('agent-sidecar-chat');
    delete process.env.FAKE_CLAUDE_LOG;
    delete process.env.FAKE_CLAUDE_FAILS;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.CLAUDECODE;
    localStorage.removeItem('agent-sidecar-chat');
    fs.rmSync(directory, { recursive: true, force: true });
  });

  describe('starting', () => {
    it('asks whether to trust a folder before anything is run there', async () => {
      await open({ trust: false });
      expect(element().textContent).toContain(directory);
      expect(chat().session).toBeFalsy();
      expect(getLog()).toEqual([]);

      findButton('Trust this folder').click();
      await until('it is ready', isReady);
      expect(getLog()[0].cwd).toBe(directory);

      sidecar.endSession(sidecar.getActiveTool());
      await open({ trust: false });
      expect(findButton('Trust this folder')).toBeUndefined();
    });

    it('hides the API key and an outer session from Claude Code', async () => {
      await open();
      expect(getLog()[0].apiKey).toBe(null);
      expect(getLog()[0].nested).toBe(null);

      atom.config.set('agent-sidecar-chat.useApiKey', true);
      await chat().session.restart();
      expect(getLog().pop().apiKey).toBe('secret');
    });

    it('says what is wrong if Claude Code does not start', async () => {
      process.env.FAKE_CLAUDE_FAILS = '1';
      await open({ trust: false });
      findButton('Trust this folder').click();
      await until('it failed', () => state().status === 'failed');
      expect(find('.agent-chat-status').textContent).toContain(
        'It does not work.',
      );

      delete process.env.FAKE_CLAUDE_FAILS;
      findButton('Try again').click();
      await until('it is ready', isReady);
      expect(find('.agent-chat-status').hidden).toBe(true);
    });

    it('explains what to do if Claude Code is not installed', async () => {
      atom.config.set('agent-sidecar-chat.claudePath', '/does/not/exist');
      await open({ trust: false });
      findButton('Trust this folder').click();
      await until('it failed', () => state().status === 'failed');
      expect(find('.agent-chat-status').textContent).toContain('exist');
    });
  });

  describe('the folder', () => {
    let other;

    beforeEach(() => {
      other = path.join(directory, 'other');
      fs.mkdirSync(other);
      localStorage.setItem(
        'agent-sidecar-chat',
        JSON.stringify({ trustedFolders: [directory, other] }),
      );
    });

    const starts = () =>
      getLog()
        .filter(({ args }) => args)
        .map(({ cwd }) => cwd);

    it('waits for a folder instead of using another one', async () => {
      atom.project.setPaths([]);
      await open({ trust: false });
      expect(chat().session).toBeFalsy();
      expect(findButton('Open a folder')).toBeDefined();
      expect(starts()).toEqual([]);

      atom.project.addPath(directory);
      await until('it is ready', () => chat().session && isReady());
      expect(findButton('Open a folder')).toBeUndefined();
      expect(starts()).toEqual([directory]);
    });

    it('follows the project while there is no conversation', async () => {
      await open({ trust: false });
      await until('it is ready', isReady);
      atom.project.setPaths([other]);
      await until('it is ready', isReady);
      expect(starts()).toEqual([directory, other]);

      atom.project.addPath(directory);
      expect(chat().cwd).toBe(other);
    });

    it('offers a new chat if there is a conversation already', async () => {
      await open({ trust: false });
      await until('it is ready', isReady);
      await send('hello');
      atom.project.setPaths([other]);
      expect(chat().cwd).toBe(directory);
      expect(findAll('.agent-chat-user').length).toBe(1);

      findButton('New chat in other').click();
      await until('it is ready', isReady);
      expect(starts()).toEqual([directory, other]);
      expect(find('.agent-chat-folder-notice').hidden).toBe(true);
    });
  });

  describe('messages', () => {
    it('shows messages and formatted answers', async () => {
      await open();
      await send('hello');
      expect(find('.agent-chat-user').textContent).toBe('hello');
      expect(find('.agent-chat-item.agent-chat-text strong').textContent).toBe(
        'there',
      );
      expect(findAll('.agent-chat-item.agent-chat-text').length).toBe(1);
      expect(find('.agent-chat-thinking').textContent).toContain(
        'They greet me.',
      );
      expect(chat().composer.editor.getText()).toBe('');
      expect(find('.agent-chat-log pre code').textContent.trim()).toBe(
        'const a = 1;',
      );
    });

    it('does not load or run anything that is in an answer', async () => {
      await open();
      await send('hello');
      expect(find('.agent-chat-log img')).toBe(null);
      expect(find('.agent-chat-log script')).toBe(null);
      expect(window.hacked).toBeUndefined();
    });

    it('shows the output of commands that need no model', async () => {
      await open();
      await send('/cost now');
      expect(text()).toContain('You said: /cost now');
    });

    it('can be stopped', async () => {
      await open();
      type('wait');
      await until('it works', () => findAll('.running').length > 0);
      expect(findButton('Stop')).toBeDefined();
      atom.commands.dispatch(
        chat().composer.editor.getElement(),
        'agent-sidecar-chat:stop',
      );
      await until('it stopped', isReady);
      expect(text()).toContain('Stopped.');
      expect(findAll('.running').length).toBe(0);
      expect(findButton('Send')).toBeDefined();
    });

    it('can go on after a crash', async () => {
      await open();
      type('crash');
      await until('it crashed', () => state().status === 'failed');
      expect(find('.agent-chat-status').textContent).toContain('It crashed.');
      await send('hello');
      expect(
        getLog()
          .filter(({ args }) => args)
          .pop().args,
      ).toContain('--resume');
    });

    it('starts a new chat', async () => {
      await open();
      await send('hello');
      type('/clear');
      await until('it is new', () => findAll('.agent-chat-user').length === 0);
      await until('it is ready', isReady);
      expect(
        getLog()
          .filter(({ args }) => args)
          .pop().args,
      ).not.toContain('--resume');
    });

    it('remembers the conversation when the window is reloaded', async () => {
      await open();
      await send('hello');
      await atom.packages.deactivatePackage('agent-sidecar-chat');
      const { chat: saved } =
        atom.packages.getPackageState('agent-sidecar-chat');
      expect(saved.items.length).toBe(3);

      await atom.packages.activatePackage('agent-sidecar-chat');
      await open({ trust: false });
      await until('it is ready', isReady);
      expect(find('.agent-chat-user').textContent).toBe('hello');
      expect(
        getLog()
          .filter(({ args }) => args)
          .pop().args,
      ).toContain('--resume');
    });
  });

  describe('edits', () => {
    it('asks before a file is changed and shows the difference', async () => {
      const editor = await atom.workspace.open(
        path.join(directory, 'file.txt'),
      );
      await open();
      type('edit');
      await until('it asks', () => findButton('Allow'));
      expect(find('.agent-chat-request').textContent).toContain('file.txt');
      expect(
        findAll('.agent-chat-line.added').map((e) => e.textContent),
      ).toEqual(['zwei', 'zweieinhalb']);
      expect(editor.getText()).toBe('one\ntwo\nthree\n');

      findButton('Allow').focus();
      findButton('Allow').click();
      await until('it is done', isReady);
      expect(chat().composer.element.contains(document.activeElement)).toBe(
        true,
      );
      await until(
        'the editor shows it',
        () => editor.getText() === 'one\nzwei\nzweieinhalb\nthree\n',
      );
      expect(getLast('answer').behavior).toBe('allow');
      expect(find('.agent-chat-tool-counts').textContent).toBe('+2−1');
      expect(find('.agent-chat-request').textContent).toContain('Allowed');
      expect(findButton('Allow')).toBeUndefined();
    });

    it('can allow all edits from then on', async () => {
      await open();
      type('edit');
      await until('it asks', () => findButton('Allow all edits'));
      findButton('Allow all edits').click();
      await until('it is done', isReady);
      expect(getLast('answer').updatedPermissions[0].mode).toBe('acceptEdits');
    });

    it('does not change anything if that is not allowed', async () => {
      await open();
      type('edit');
      await until('it asks', () => findButton('Deny'));
      findButton('Deny').click();
      await until('it is done', isReady);
      expect(fs.readFileSync(path.join(directory, 'file.txt'), 'utf8')).toBe(
        'one\ntwo\nthree\n',
      );
      expect(findAll('.agent-chat-tool-status.failed').length).toBe(1);
    });

    it('says so if the open file has unsaved changes', async () => {
      const editor = await atom.workspace.open(
        path.join(directory, 'file.txt'),
      );
      editor.insertText('mine');
      await open();
      type('edit');
      await until('it asks', () => findButton('Allow'));
      findButton('Allow').click();
      await until('it is done', isReady);
      await until('it warns', () =>
        find('.agent-chat-tool .agent-chat-warning'),
      );
      expect(editor.getText()).toContain('mine');
    });
  });

  describe('while and after it works', () => {
    it('shows a spinner that keeps going', async () => {
      await open();
      expect(find('.agent-chat-status').hidden).toBe(true);
      type('wait');
      await until('it runs', () => find('.agent-chat-tool-status.running'));
      const [step, status] = findAll('.agent-chat-spinner');
      expect(step.closest('.agent-chat-tool-status')).toExist();
      expect(status.closest('.agent-chat-status')).toExist();

      chat().session.setState({ activity: 'Something else' });
      expect(find('.agent-chat-status').textContent).toBe('Something else');
      expect(find('.agent-chat-status .agent-chat-spinner')).toBe(status);

      chat().session.interrupt();
      await until('it stopped', isReady);
      expect(find('.agent-chat-tool-status .agent-chat-spinner')).not.toExist();
      expect(find('.agent-chat-status').hidden).toBe(true);
    });

    it('makes the files glow that it has changed', async () => {
      for (const name of ['longer.txt', 'shorter.txt', 'old.txt', 'same.txt']) {
        fs.writeFileSync(path.join(directory, name), 'a');
      }
      fs.mkdirSync(path.join(directory, 'old'));
      fs.writeFileSync(path.join(directory, 'old', 'x'), '');
      const { mainModule } = await atom.packages.activatePackage('tree-view');
      await mainModule.treeViewOpenPromise;
      await open();
      const glowing = () =>
        [...workspaceElement.querySelectorAll('.tree-view .agent-file-glow')]
          .map((glow) => {
            const name = path.basename(glow.parentElement.getPath());
            return `${name} ${glow.classList[1]}`;
          })
          // Written by the stand-in for these specs.
          .filter((name) => !name.startsWith('log'))
          .sort();

      type('tidy');
      await until('it is done', isReady);
      await until('files glow', () => glowing().length > 0);
      expect(glowing()).toEqual([
        'longer.txt added',
        'new.txt added',
        'old removed',
        'old.txt removed',
        'shorter.txt removed',
      ]);
      await atom.packages.deactivatePackage('tree-view');
    });
  });

  describe('requests', () => {
    it('offers to always allow a command', async () => {
      await open();
      type('run');
      await until('it asks', () => findButton('Always allow npm test:*'));
      expect(find('.agent-chat-request').textContent).toContain('npm test');
      findButton('Always allow npm test:*').click();
      await until('it is done', isReady);
      expect(getLast('answer').updatedPermissions[0].type).toBe('addRules');
    });

    it('lets the user answer a question', async () => {
      await open();
      type('question');
      await until('it asks', () => findButton('Answer'));
      expect(findButton('Answer').disabled).toBe(true);
      const [red, blue] = findAll('.agent-chat-option');
      red.click();
      blue.click();
      expect(red.getAttribute('aria-pressed')).toBe('false');
      findButton('Answer').click();
      await until('it is done', isReady);
      expect(getLast('answer').updatedInput.answers).toEqual({
        'Which color?': 'Blue',
      });
    });

    it('shows a plan and lets the user accept it', async () => {
      await open();
      type('plan');
      await until('it asks', () => findButton('Accept and ask before edits'));
      expect(find('.agent-chat-plan em').textContent).toBe('it');
      findButton('Accept and ask before edits').click();
      await until('it is done', isReady);
      expect(getLast('answer').behavior).toBe('allow');
    });
  });

  describe('OpenCode', () => {
    const menus = () => [
      ...workspaceElement.querySelectorAll('.agent-sidecar-menu'),
    ];
    const items = (menu) => [...menu.querySelectorAll('button')];
    const getLabel = (item) =>
      (item.querySelector('span > span') || item).textContent;
    // Go through the submenus to an item.
    const choose = async (...labels) => {
      find('.model').click();
      for (const [level, label] of labels.entries()) {
        const findItem = () =>
          menus()[level] &&
          items(menus()[level]).find((item) => getLabel(item) === label);
        await until(`${label} is shown`, findItem);
        findItem().click();
      }
    };
    const dialog = () =>
      workspaceElement.querySelector('.agent-sidecar-dialog');
    const openOpenCode = async () => {
      await open();
      await choose('OpenCode', 'opencode', 'Big Pickle');
      findButton('I like to live dangerously', dialog()).click();
      await until(
        'it is ready',
        () => chat().agent.id === 'opencode' && isReady(),
      );
    };
    const starts = () => getLog().filter(({ args }) => args);
    const requests = (method) =>
      getLog()
        .filter(({ request }) => request && request.method === method)
        .map(({ request }) => request.params);

    it('is listed next to Claude, each with its models', async () => {
      await open();
      find('.model').click();
      expect(items(menus()[0]).map(getLabel)).toEqual(['Claude', 'OpenCode']);
      expect(items(menus()[1]).map(getLabel)).toEqual([
        'Default',
        'Big (1M context)',
        'Small',
      ]);

      items(menus()[0])[1].click();
      await until('the models are known', () => items(menus()[1]).length === 2);
      expect(items(menus()[1]).map(getLabel)).toEqual(['opencode', 'other']);
      items(menus()[1])[0].click();
      expect(items(menus()[2]).map(getLabel)).toEqual([
        'Big Pickle',
        'Tiny Free',
      ]);
    });

    it('says if it is not installed', async () => {
      spyOn(require('../lib/opencode-session'), 'getCommand').andReturn(
        undefined,
      );
      await open();
      find('.model').click();
      const item = items(menus()[0])[1];
      expect(item.disabled).toBe(true);
      expect(item.textContent).toContain('Not installed');
    });

    it('comes with a warning', async () => {
      await open();
      find('.model').click();
      items(menus()[0])[1].click();
      await until('the models are known', () => items(menus()[1]).length === 2);
      items(menus()[1])[0].click();
      items(menus()[2])[0].click();
      expect(dialog().textContent).toContain("You're on your own");
      expect(dialog().textContent).toContain('accepted automatically');
      expect(chat().agent.id).toBe('claude');

      findButton('Never mind', dialog()).click();
      expect(dialog()).toBe(null);
      expect(chat().agent.id).toBe('claude');
      expect(find('.model').textContent).toContain('Claude');
    });

    it('starts once the user has been warned, and is remembered', async () => {
      await openOpenCode();
      expect(starts().pop().args).toEqual(['acp']);
      expect(starts().pop().cwd).toBe(directory);
      expect(starts().pop().apiKey).toBe(null);
      expect(find('.model').textContent).toBe('Big Pickle');
      expect(find('.mode').textContent).toBe('Build');

      sidecar.endSession(sidecar.getActiveTool());
      await open({ trust: false });
      await until('it is ready', isReady);
      expect(chat().agent.id).toBe('opencode');
      expect(dialog()).toBe(null);
    });

    it('asks before it leaves a conversation behind', async () => {
      await openOpenCode();
      await send('hello');
      await choose('Claude', 'Small');
      expect(dialog().textContent).toContain('Start a new chat with Claude?');
      findButton('Start a new chat', dialog()).click();
      await until(
        'it is ready',
        () => chat().agent.id === 'claude' && isReady(),
      );
      expect(findAll('.agent-chat-user').length).toBe(0);
      const { args } = starts().pop();
      expect(args[args.indexOf('--model') + 1]).toBe('small');
    });

    it('shows messages and what is in the context', async () => {
      await openOpenCode();
      await send('hello');
      expect(find('.agent-chat-item.agent-chat-text strong').textContent).toBe(
        'there',
      );
      expect(find('.agent-chat-thinking').textContent).toContain(
        'They greet me.',
      );
      expect(find('.context').textContent).toBe('4% used');
      find('.context').click();
      await until('it is counted', () => find('.agent-chat-context-total'));
      expect(find('.agent-chat-context-total').textContent).toContain(
        '7k of 200k',
      );
      findButton('Summarize now').click();
      await until('it is done', () => text().includes('summarized'));
    });

    it('shows its edits in the editor', async () => {
      const editor = await atom.workspace.open(
        path.join(directory, 'file.txt'),
      );
      await openOpenCode();
      await send('edit');
      expect(find('.agent-chat-file').textContent).toBe('file.txt');
      expect(find('.agent-chat-tool-counts').textContent).toBe('+2−1');
      await until(
        'the editor shows it',
        () => editor.getText() === 'one\nzwei\nzweieinhalb\nthree\n',
      );
      await send('write');
      const [, written] = findAll('.agent-chat-tool');
      expect(written.querySelector('.agent-chat-tool-counts').textContent).toBe(
        '+2',
      );
      expect(written.querySelectorAll('.agent-chat-line.added').length).toBe(2);
    });

    it('lets the user decide if its configuration says so', async () => {
      await openOpenCode();
      for (const [label, optionId] of [
        ['Allow', 'once'],
        ['Always allow', 'always'],
        ['Deny', 'reject'],
      ]) {
        type('ask');
        await until('it asks', () => findButton(label));
        expect(findAll('.agent-chat-request').pop().textContent).toContain(
          'npm test',
        );
        findButton(label).click();
        await until('it is done', isReady);
        expect(getLast('answer')).toEqual({
          outcome: { outcome: 'selected', optionId },
        });
      }
      expect(text()).toContain('that was not allowed');
    });

    it('lets the user answer questions', async () => {
      await openOpenCode();
      type('question');
      await until('it asks', () => findButton('Answer'));
      const [tabs, , red, blue] = findAll('.agent-chat-option');
      tabs.click();
      red.click();
      blue.click();
      const [other] = findAll('.agent-chat-question input');
      other.value = 'both';
      other.dispatchEvent(new Event('input'));
      findButton('Answer').click();
      await until('it is done', isReady);
      expect(getLast('answer')).toEqual({
        action: 'accept',
        content: { q0: 'tabs', q0_custom: 'both', q1: ['red', 'blue'] },
      });
    });

    it('shows the progress of plans and other agents', async () => {
      await openOpenCode();
      await send('subagent');
      expect(find('.agent-chat-tool').textContent).toContain('2 steps');
      expect(text()).not.toContain('Not for the chat');
      await send('plan');
      expect(findAll('.agent-chat-todos').length).toBe(1);
      expect(find('.agent-chat-todos .completed').textContent).toBe('First');
    });

    it('answers messages one after the other and can be stopped', async () => {
      await openOpenCode();
      type('wait');
      await until('it works', () => text().includes('One'));
      type('next');
      atom.commands.dispatch(element(), 'agent-sidecar-chat:stop');
      await until('it stopped', isReady);
      expect(text()).toContain('Stopped.');
      expect(requests('session/prompt').length).toBe(1);

      type('first');
      type('second');
      await until('both are answered', () =>
        text().includes('You said: second'),
      );
      expect(text().indexOf('You said: first')).toBeLessThan(
        text().indexOf('You said: second'),
      );
    });

    it('changes the model, effort and mode', async () => {
      await openOpenCode();
      type('/settings');
      await until('they are open', () => find('.agent-chat-settings'));
      expect(
        findAll('.agent-chat-setting').map((e) => e.firstChild.textContent),
      ).toEqual(['Model', 'Mode']);
      type('/settings');
      await until('they are closed', () => !find('.agent-chat-settings'));
      await choose('OpenCode', 'other', 'Large');
      expect(dialog()).toBe(null);
      await until('it is set', () => find('.model').textContent === 'Large');
      type('/settings');
      await until('they are open', () => find('.agent-chat-settings'));
      const settings = Object.fromEntries(
        findAll('.agent-chat-setting').map((e) => [
          e.firstChild.textContent,
          e.querySelector('select'),
        ]),
      );
      expect(Object.keys(settings)).toEqual(['Model', 'Effort', 'Mode']);
      expect(settings.Effort.value).toBe('low');
      settings.Effort.value = 'high';
      settings.Effort.dispatchEvent(new Event('change'));
      await until('it is set', () => state().effort === 'high');

      await chat().session.restart();
      expect(state().model).toBe('other/large');
      expect(state().effort).toBe('high');
    });

    it('says why a model can not be used', async () => {
      await openOpenCode();
      await choose('OpenCode', 'opencode', 'Tiny Free');
      await until('it says so', () => text().includes('model not found'));
      expect(state().model).toBe('opencode/big-pickle');
    });

    it('goes on with a conversation, or says that it can not', async () => {
      await openOpenCode();
      await send('hello');
      await chat().session.restart();
      expect(requests('session/resume').length).toBe(1);
      expect(text()).not.toContain('forgotten');

      chat().session.sessionId = 'ses_gone';
      await chat().session.restart();
      await until('it says so', () => text().includes('forgotten'));
      await send('hello');
      expect(findAll('.agent-chat-user').length).toBe(2);
    });

    it('does not leave empty sessions behind', async () => {
      await openOpenCode();
      chat().newChat();
      await until(
        'it is deleted',
        () => requests('session/delete').length === 1,
      );
      await until('it is ready', isReady);
      await send('hello');
      chat().newChat();
      await until('it is ready', isReady);
      expect(requests('session/delete').length).toBe(1);
    });

    it('lists and adds MCP servers', async () => {
      await openOpenCode();
      type('/mcp');
      await until(
        'they are listed',
        () => findAll('.agent-chat-server').length === 4,
      );
      const [files, web, slow, mail] = findAll('.agent-chat-server');
      expect(files.textContent).toContain('Connected');
      expect(web.textContent).toContain('Connection refused');
      expect(slow.textContent).toContain('Off');
      expect(mail.textContent).toContain('opencode mcp auth mail');
      expect(find('.agent-chat-server button')).toBe(null);

      const [name, target] = findAll('.agent-chat-server-form input');
      const added = () =>
        starts()
          .map(({ args }) => args)
          .filter((args) => args[1] === 'add');
      name.value = 'new';
      target.value = 'npx "my server"';
      target.dispatchEvent(new Event('input'));
      find('.agent-chat-server-form select').value = 'global';
      findButton('Add server').click();
      await until('it was added', () => added().length === 1 && isReady());
      expect(added()[0]).toEqual([
        'mcp',
        'add',
        'new',
        '--global',
        '--',
        'npx',
        'my server',
      ]);
    });
  });

  describe('the field for messages', () => {
    it('wraps long lines and grows, whatever the settings for code are', async () => {
      atom.config.set('editor.softWrap', false);
      atom.config.set('editor.scrollPastEnd', true);
      await open();
      const { editor } = chat().composer;
      const height = () => editor.getElement().offsetHeight;
      const line = 'Some words that do not fit into a single line of it. ';
      const initial = height();

      editor.insertText(line.repeat(5));
      await until('it has grown', () => height() > initial);
      expect(editor.getLineCount()).toBe(1);
      expect(editor.getScreenLineCount()).toBeGreaterThan(2);
      expect(editor.getElement().getScrollLeft()).toBe(0);

      // It stops growing and scrolls instead.
      editor.insertText(line.repeat(40));
      await until(
        'it has its full height',
        () => height() === 10 * editor.getLineHeightInPixels(),
      );
      expect(editor.getScreenLineCount()).toBeGreaterThan(10);

      editor.setText('');
      await until('it has shrunk', () => height() === initial);
    });
  });

  describe('slash commands', () => {
    const suggestions = () =>
      findAll('.agent-chat-suggestion-name').map((e) => e.textContent);
    const run = (command) =>
      atom.commands.dispatch(chat().composer.editor.getElement(), command);

    it('suggests commands while their name is typed', async () => {
      await open();
      const { editor } = chat().composer;
      editor.insertText('/');
      expect(suggestions()).toContain('/compact');
      expect(suggestions().filter((name) => name === '/clear').length).toBe(1);
      editor.insertText('rev');
      expect(suggestions()).toEqual(['/review <file>']);

      run('agent-sidecar-chat:accept-suggestion');
      expect(editor.getText()).toBe('/review ');
      expect(find('.agent-chat-suggestions').hidden).toBe(true);
    });

    it('sends commands without an argument right away', async () => {
      await open();
      chat().composer.editor.insertText('/comp');
      run('agent-sidecar-chat:accept-suggestion');
      await until('it is done', () => text().includes('You said: /compact'));
    });

    it('can be chosen with the keyboard', async () => {
      await open();
      chat().composer.editor.insertText('/c');
      const selected = () =>
        find('.agent-chat-suggestion.selected .agent-chat-suggestion-name')
          .textContent;
      const first = selected();
      run('agent-sidecar-chat:next-suggestion');
      expect(selected()).not.toBe(first);
      run('agent-sidecar-chat:previous-suggestion');
      expect(selected()).toBe(first);
      run('agent-sidecar-chat:hide-suggestions');
      expect(suggestions()).toEqual([]);
    });
  });

  describe('models and settings', () => {
    const choose = (label) =>
      [...workspaceElement.querySelectorAll('.agent-sidecar-menu-item')]
        .find((item) => item.textContent.startsWith(label))
        .click();
    const select = (label) =>
      findAll('.agent-chat-setting')
        .find((e) => e.firstChild.textContent === label)
        .querySelector('select');
    const set = (label, value) => {
      const element = select(label);
      element.value = value;
      element.dispatchEvent(new Event('change'));
    };
    const requests = (subtype) =>
      getLog()
        .map(({ request }) => request)
        .filter((request) => request && request.subtype === subtype);

    it('changes the model and remembers it', async () => {
      await open();
      find('.model').click();
      choose('Big (1M context)');
      expect(find('.model').textContent).toBe('Big (1M context)');
      await until('it is set', () => requests('set_model').length === 1);
      expect(requests('set_model')[0].model).toBe('big[1m]');

      await chat().session.restart();
      const { args } = getLog()
        .filter(({ args }) => args)
        .pop();
      expect(args[args.indexOf('--model') + 1]).toBe('big[1m]');
    });

    it('changes the permission mode', async () => {
      await open();
      find('.mode').click();
      choose('Plan');
      await until(
        'it is set',
        () => requests('set_permission_mode').length === 1,
      );
      expect(find('.mode').textContent).toBe('Plan');
    });

    it('shows how full the context is', async () => {
      await open();
      await send('hello');
      expect(find('.context').textContent).toBe('25% used');
      find('.context').click();
      await until('it is counted', () => find('.agent-chat-context-total'));
      expect(find('.agent-chat-context-total').textContent).toBe(
        '50k of 200k tokens (25%)',
      );
      expect(findAll('.agent-chat-context-category').length).toBe(2);
    });

    it('changes the effort and the size of the context', async () => {
      await open();
      await send('hello');
      type('/settings');
      await until('they are open', () => find('.agent-chat-settings'));
      expect([...select('Effort').options].map((o) => o.value)).toEqual([
        '',
        'low',
        'high',
      ]);
      set('Effort', 'high');
      set('Context size', '200000');
      await until(
        'they are set',
        () => requests('apply_flag_settings').length === 2,
      );
      expect(requests('apply_flag_settings').map((r) => r.settings)).toEqual([
        { effortLevel: 'high' },
        { autoCompactWindow: 200000 },
      ]);
      expect(element().textContent).toContain('someone@example.com');

      await chat().session.restart();
      const { args } = getLog()
        .filter(({ args }) => args)
        .pop();
      expect(JSON.parse(args[args.indexOf('--settings') + 1])).toEqual({
        effortLevel: 'high',
        autoCompactWindow: 200000,
      });
    });

    it('manages MCP servers', async () => {
      await open();
      type('/mcp');
      await until(
        'they are listed',
        () => findAll('.agent-chat-server').length === 3,
      );
      const [files, broken, mail] = findAll('.agent-chat-server');
      expect(files.textContent).toContain('2 tools');
      expect(broken.textContent).toContain('Connection refused');
      expect(mail.textContent).toContain('Needs sign-in');

      files.querySelector('input').click();
      await until('it is off', () =>
        findAll('.agent-chat-server')[0].textContent.includes('Off'),
      );
      expect(requests('mcp_toggle')[0]).toEqual({
        subtype: 'mcp_toggle',
        serverName: 'files',
        enabled: false,
      });
    });

    it('adds and removes MCP servers', async () => {
      await open();
      type('/mcp');
      await until(
        'they are listed',
        () => findAll('.agent-chat-server').length === 3,
      );
      const [name, target] = findAll('.agent-chat-server-form input');
      const commands = () =>
        getLog()
          .map(({ args }) => args)
          .filter((args) => args && args[0] === 'mcp');
      const add = async (newName, newTarget) => {
        name.value = newName;
        target.value = newTarget;
        target.dispatchEvent(new Event('input'));
        const { length } = commands();
        findButton('Add server').click();
        await until(
          'it was added',
          () => commands().length > length && isReady(),
        );
      };

      await add('web', 'https://example.com/mcp');
      await add('tool', 'npx "my server" --flag');
      expect(commands()).toEqual([
        [
          'mcp',
          'add',
          '--scope',
          'local',
          '--transport',
          'http',
          'web',
          'https://example.com/mcp',
        ],
        [
          'mcp',
          'add',
          '--scope',
          'local',
          'tool',
          '--',
          'npx',
          'my server',
          '--flag',
        ],
      ]);

      await add('broken', 'x');
      await until('it says why', () =>
        find('.agent-chat-settings > .agent-chat-warning').textContent.includes(
          'can not be added',
        ),
      );

      spyOn(atom, 'confirm').andCallFake((options, callback) => callback(0));
      find('[aria-label="Remove files"]').click();
      await until('it is gone', () => commands().length === 4);
      expect(commands()[3]).toEqual([
        'mcp',
        'remove',
        'files',
        '--scope',
        'user',
      ]);
    });
  });
});
