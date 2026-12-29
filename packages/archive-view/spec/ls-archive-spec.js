const fs = require('fs');
const path = require('path');
const temp = require('temp').track();
const archive = require('../lib/ls-archive');
const { it } = require('./async-spec-helpers');

const readFile = (archivePath, filePath) =>
  new Promise((resolve, reject) => {
    archive.readFile(archivePath, filePath, (error, contents) =>
      error ? reject(error) : resolve(contents),
    );
  });

describe('ls-archive', () => {
  // Archives are read in pieces, and contents can be spread over several of them.
  for (const extension of ['.tar', '.tar.gz']) {
    it(`reads every file of a ${extension} archive that is larger than one piece`, async () => {
      const folder = temp.mkdirSync('ls-archive-');
      const names = Array.from({ length: 40 }, (_, index) => `${index}.txt`);
      const contents = names.map((name, index) =>
        `${name}\n`.repeat(index * 200),
      );
      names.forEach((name, index) =>
        fs.writeFileSync(path.join(folder, name), contents[index]),
      );
      const file = path.join(folder, `archive${extension}`);
      await require('tar').create(
        { file, cwd: folder, gzip: extension === '.tar.gz' },
        names,
      );

      for (const [index, name] of names.entries()) {
        const result = await readFile(file, name);
        expect(result.toString() === contents[index]).toBe(true);
      }
    });
  }
});
