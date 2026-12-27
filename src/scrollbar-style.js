const { Disposable } = require('event-kit');

// Returns 'overlay' when scrollbars are drawn on top of the content and only
// appear while scrolling, or 'legacy' when they always take up space.
function getPreferredScrollbarStyle() {
  // Stylesheets don't reach into shadow roots, so this measures what the
  // operating system prefers rather than what a theme does.
  const host = document.createElement('div');
  const scroller = document.createElement('div');
  scroller.style.cssText =
    'position: absolute; visibility: hidden; width: 50px; height: 50px; overflow: scroll;';
  host.attachShadow({ mode: 'open' }).appendChild(scroller);
  document.body.appendChild(host);
  const takesUpSpace = scroller.offsetWidth > scroller.clientWidth;
  host.remove();
  return takesUpSpace ? 'legacy' : 'overlay';
}

// Calls `callback` with the current style and again whenever it has changed. The
// preference can only be changed outside of the window, so it is enough to check
// when the window gets focus.
function observePreferredScrollbarStyle(callback) {
  let currentStyle = getPreferredScrollbarStyle();
  callback(currentStyle);

  const handleFocus = () => {
    const style = getPreferredScrollbarStyle();
    if (style !== currentStyle) {
      currentStyle = style;
      callback(style);
    }
  };
  window.addEventListener('focus', handleFocus);
  return new Disposable(() =>
    window.removeEventListener('focus', handleFocus)
  );
}

module.exports = { getPreferredScrollbarStyle, observePreferredScrollbarStyle };
