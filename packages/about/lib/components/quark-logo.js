const fs = require('fs');
const path = require('path');
const etch = require('etch');
const EtchComponent = require('../etch-component');

const $ = etch.dom;

module.exports = class QuarkLogo extends EtchComponent {
  render() {
    const { resourcePath } = atom.getLoadSettings();
    // Part of the document, so that it has the color of the text around it.
    return $.div({
      className: 'about-logo',
      attributes: { role: 'img', 'aria-label': 'Quark' },
      innerHTML: fs.readFileSync(
        path.join(resourcePath, 'static', 'images', 'quark-lockup.svg'),
        'utf8',
      ),
    });
  }
};
