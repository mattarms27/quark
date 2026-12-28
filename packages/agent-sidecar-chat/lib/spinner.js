const NAMESPACE = 'http://www.w3.org/2000/svg';

// The arc that goes around while it grows and shrinks, as in Chrome.
//
// Keep the element for as long as something is loading, since it starts over when it
// is added to the document again.
module.exports = function buildSpinner() {
  const spinner = document.createElementNS(NAMESPACE, 'svg');
  spinner.setAttribute('viewBox', '0 0 48 48');
  spinner.setAttribute('aria-hidden', 'true');
  spinner.classList.add('agent-chat-spinner');

  const arc = document.createElementNS(NAMESPACE, 'circle');
  arc.setAttribute('cx', '24');
  arc.setAttribute('cy', '24');
  arc.setAttribute('r', '20');
  spinner.append(arc);
  return spinner;
};
