module.exports = {
  generateException() {
    try {
      // eslint-disable-next-line no-undef
      return a + 1;
    } catch (e) {
      const errMsg = `${e.toString()} in ${process.env.ATOM_HOME}/somewhere`;
      return window.onerror.call(window, errMsg, '/dev/null', 2, 3, e);
    }
  },
};
