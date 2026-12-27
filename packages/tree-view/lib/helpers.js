const path = require('path');

module.exports = {
  repoForPath(goalPath) {
    const iterable = atom.project.getPaths();
    for (let i = 0; i < iterable.length; i++) {
      var projectPath = iterable[i];
      if (
        goalPath === projectPath ||
        goalPath.indexOf(projectPath + path.sep) === 0
      ) {
        return atom.project.getRepositories()[i];
      }
    }
    return null;
  },

  // Copies the computed style of one element to another.
  copyStyle(from, to) {
    const style = window.getComputedStyle(from);
    for (const property of style) {
      to.style.setProperty(property, style.getPropertyValue(property));
    }
  },

  getFullExtension(filePath) {
    const basename = path.basename(filePath);
    const position = basename.indexOf('.');
    if (position > 0) {
      return basename.slice(position);
    } else {
      return '';
    }
  },
};
