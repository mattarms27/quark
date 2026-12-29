const { spawn } = require('child_process');
const { once } = require('events');
const fs = require('fs');
const { assert } = require('chai');

const TEMPORARY_PROFILE =
  require.resolve('../../src/larp-mode/temporary-profile.js');

describe('the temporary profile of LARP mode', function () {
  this.timeout(20 * 1000);

  it('is removed once the app is gone, even if it crashes', async () => {
    const script = `
      const { create } = require(${JSON.stringify(TEMPORARY_PROFILE)});
      process.stdout.write(create());
      setInterval(() => {}, 1000);
    `;
    const app = spawn(process.execPath, ['-e', script], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const [output] = await once(app.stdout, 'data');
    const folder = output.toString();
    fs.writeFileSync(`${folder}/data`, 'data');
    await new Promise((resolve) => setTimeout(resolve, 1000));
    assert.isTrue(fs.existsSync(`${folder}/data`));

    app.kill('SIGKILL');
    await once(app, 'exit');
    while (fs.existsSync(folder)) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  });
});
