const parsePartialStrings = require('../lib/partial-json');

describe('parsePartialStrings', () => {
  it('never fails and gets closer to the result with every character', () => {
    const input = {
      file_path: '/a/"b"\\c.js',
      replace_all: true,
      new_string: 'line\n\ttab \u00e9 \\ end',
    };
    const json = JSON.stringify(input).replace('é', '\\u00e9');
    for (let length = 0; length <= json.length; length++) {
      const result = parsePartialStrings(json.slice(0, length));
      expect(input.file_path.startsWith(result.file_path || '')).toBe(true);
      expect(input.new_string.startsWith(result.new_string || '')).toBe(true);
    }
    expect(parsePartialStrings(json).new_string).toBe(input.new_string);
    expect(parsePartialStrings(json).file_path).toBe(input.file_path);
  });

  it('stops at values that are not strings', () => {
    expect(parsePartialStrings('{"a": "b", "c": [1, 2], "d": "e"}')).toEqual({
      a: 'b',
    });
  });
});
