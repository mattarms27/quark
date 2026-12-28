const h = require('./dom');

const MAXIMUM_LINES = 400;

// Show the changes of an edit. While it is being written these are the texts that
// are replaced, and afterwards the lines that did change.
module.exports = function renderDiff({ input, patch, isNew }) {
  const lines = [];
  if (patch && patch.length > 0) {
    patch.forEach((hunk, index) => {
      if (hunk.title || index > 0) lines.push(['gap', hunk.title || '⋯']);
      for (const line of hunk.lines) {
        const type = { '+': 'added', '-': 'removed' }[line[0]] || 'context';
        lines.push([type, line.slice(1)]);
      }
    });
  } else {
    const removed = isNew ? '' : input.old_string;
    const added = input.new_string || input.content || input.new_source;
    if (removed)
      removed.split('\n').forEach((line) => lines.push(['removed', line]));
    if (added) added.split('\n').forEach((line) => lines.push(['added', line]));
  }
  if (lines.length === 0) return null;

  const hidden = lines.length - MAXIMUM_LINES;
  return h(
    'div.agent-chat-diff',
    null,
    lines
      .slice(0, MAXIMUM_LINES)
      .map(([type, text]) =>
        h(`div.agent-chat-line.${type}`, null, text || ' '),
      ),
    hidden > 0 && h('div.agent-chat-line.gap', null, `${hidden} more lines`),
  );
};

module.exports.countChanges = (patch) => {
  const lines = (patch || []).flatMap((hunk) => hunk.lines);
  return {
    added: lines.filter((line) => line[0] === '+').length,
    removed: lines.filter((line) => line[0] === '-').length,
  };
};
