const createDOMPurify = require('dompurify');
const { marked } = require('marked');

let purify = null;

// Render what an agent wrote.
//
// Images are left out because loading one from the web can give away what is in
// its address, which text that the agent has read may have told it to do.
module.exports = function renderMarkdown(text, { highlight = true } = {}) {
  if (!purify) purify = createDOMPurify();
  const fragment = purify.sanitize(marked.parse(text, { gfm: true }), {
    RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS: ['img', 'picture', 'video', 'audio', 'svg', 'style', 'form'],
    FORBID_ATTR: ['style', 'class', 'id', 'background'],
  });
  return highlight ? highlightCode(fragment, text) : fragment;
};

function highlightCode(fragment, text) {
  // Sanitizing removed the languages, so take them from the source.
  const languages = [];
  marked.walkTokens(marked.lexer(text), (token) => {
    if (token.type === 'code') languages.push(token.lang);
  });
  [...fragment.querySelectorAll('pre > code')].forEach((code, index) => {
    const grammar = getGrammar(languages[index]);
    if (!grammar || code.textContent.length > 20000) return;
    const lines = grammar.tokenizeLines(code.textContent.replace(/\n$/, ''));
    code.replaceChildren();
    lines.forEach((tokens, row) => {
      if (row > 0) code.append('\n');
      for (const { value, scopes } of tokens) {
        const span = document.createElement('span');
        span.className = scopes
          .flatMap((scope) => scope.split('.'))
          .map((name) => `syntax--${name}`)
          .join(' ');
        span.textContent = value;
        code.append(span);
      }
    });
  });
  return fragment;
}

function getGrammar(language) {
  if (!language) return null;
  const [name] = language.toLowerCase().split(/[\s,{]/);
  const extension =
    { javascript: 'js', typescript: 'ts', python: 'py', ruby: 'rb' }[name] ||
    name;
  return atom.grammars.textmateRegistry
    .getGrammars()
    .find(
      (grammar) =>
        (grammar.name || '').toLowerCase() === name ||
        (grammar.fileTypes || []).includes(extension),
    );
}
