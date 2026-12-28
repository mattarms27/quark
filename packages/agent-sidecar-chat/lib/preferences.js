// Choices that are remembered for all windows.
const KEY = 'agent-sidecar-chat';

exports.get = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch (error) {
    return {};
  }
};

exports.set = (changes) => {
  localStorage.setItem(KEY, JSON.stringify({ ...exports.get(), ...changes }));
};
