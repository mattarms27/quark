/*
A collection of methods for retrieving information about the user's system for
bug report purposes.
*/

module.exports = {
  generateException() {
    try {
      return a + 1;
    } catch (e) {
      const errMsg = `${e.toString()} in ${process.env.ATOM_HOME}/somewhere`;
      return window.onerror.call(window, errMsg, '/dev/null', 2, 3, e);
    }
  },

  // shortenerResponse
  // packageResponse
  // issuesResponse
  generateFakeFetchResponses(options) {
    if (!window.fetch.isSpy) {
      spyOn(window, 'fetch');
    }

    return fetch.andCallFake(function (url) {
      if (url.indexOf('is.gd') > -1) {
        return textPromise(
          options?.shortenerResponse != null
            ? options?.shortenerResponse
            : 'http://is.gd/cats',
        );
      }

      if (url.indexOf('atom.io/api/packages') > -1) {
        return jsonPromise(
          options?.packageResponse != null
            ? options?.packageResponse
            : {
                repository: { url: 'https://github.com/atom/notifications' },
                releases: { latest: '0.0.0' },
              },
        );
      }

      if (url.indexOf('atom.io/api/updates') > -1) {
        return jsonPromise(
          options?.atomResponse != null
            ? options?.atomResponse
            : { name: atom.getVersion() },
        );
      }

      if (options?.issuesErrorResponse != null) {
        return Promise.reject(options?.issuesErrorResponse);
      }

      return jsonPromise(
        options?.issuesResponse != null
          ? options?.issuesResponse
          : { items: [] },
      );
    });
  },
};

var jsonPromise = (object) =>
  Promise.resolve({
    ok: true,
    json() {
      return Promise.resolve(object);
    },
  });
var textPromise = (text) =>
  Promise.resolve({
    ok: true,
    text() {
      return Promise.resolve(text);
    },
  });
