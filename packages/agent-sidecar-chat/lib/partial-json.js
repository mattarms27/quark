// Read the strings at the top level of a JSON object that may be incomplete.
//
// The input of a tool arrives in pieces. This makes it possible to show the path
// and the new text of an edit while it is being written.
module.exports = function parsePartialStrings(json) {
  const result = {};
  const pattern =
    /"((?:[^"\\]|\\.)*)"\s*:\s*(?:"((?:[^"\\]|\\.)*)("?)|(true|false|null|-?[\d.eE+-]+))/gsy;
  let position = json.indexOf('{') + 1;
  if (position === 0) return result;

  while (position < json.length) {
    while (/[\s,]/.test(json[position])) position++;
    pattern.lastIndex = position;
    const match = pattern.exec(json);
    // Objects and arrays aren't needed for anything that is shown early.
    if (!match) break;
    const [, key, string, , literal] = match;
    result[unescape(key)] = string === undefined ? literal : unescape(string);
    position = pattern.lastIndex;
  }
  return result;
};

function unescape(string) {
  // An escape sequence can be cut off at the end.
  const complete = string.replace(/\\(u[\da-fA-F]{0,3})?$/, (match) =>
    /^\\$/.test(match) && isEscaped(string) ? match : '',
  );
  try {
    return JSON.parse(`"${complete.replace(/[\n\r\t]/g, ' ')}"`);
  } catch (error) {
    return complete;
  }
}

// Whether the backslash at the end belongs to an escape sequence before it.
function isEscaped(string) {
  return string.match(/\\*$/)[0].length % 2 === 0;
}
