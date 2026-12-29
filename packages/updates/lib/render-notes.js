const createDOMPurify = require('dompurify');
const { marked } = require('marked');

let purify = null;

// Render the notes of a release. They come from the web, so nothing in them can
// run, load something or change how the app looks.
module.exports = function renderNotes(text) {
  if (!purify) purify = createDOMPurify();
  return purify.sanitize(marked.parse(text, { gfm: true }), {
    RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS: [
      'audio',
      'button',
      'form',
      'img',
      'input',
      'picture',
      'style',
      'svg',
      'video',
    ],
    FORBID_ATTR: ['background', 'class', 'id', 'style'],
  });
};
