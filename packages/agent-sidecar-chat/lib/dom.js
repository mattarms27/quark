// Create an element.
//
// * `selector` The name of the element, followed by its classes: `'div.a.b'`.
// * `properties` (optional) Properties to set. Names with a dash are attributes
//   and functions that begin with `on` are event listeners.
// * `children` Elements and strings. Anything falsy is left out.
module.exports = function h(selector, properties, ...children) {
  const [name, ...classes] = selector.split('.');
  const element = document.createElement(name);
  element.classList.add(...classes);
  for (const [key, value] of Object.entries(properties || {})) {
    if (value == null) continue;
    if (key.startsWith('on')) {
      element.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key.includes('-') || key === 'role') {
      element.setAttribute(key, value);
    } else {
      element[key] = value;
    }
  }
  element.append(...children.flat().filter(Boolean));
  return element;
};
