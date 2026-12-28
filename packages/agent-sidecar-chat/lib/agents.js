const ClaudeSession = require('./claude-session');
const OpenCodeSession = require('./opencode-session');
const preferences = require('./preferences');

// The agents to choose from. `session.js` describes what each has to provide.
const agents = [ClaudeSession, OpenCodeSession];
const refreshed = new Set();

exports.all = () => agents;

exports.get = (id) => agents.find((agent) => agent.id === id) || agents[0];

exports.getPreferences = ({ id }) => {
  const { agents: all = {}, model, effort, compactAt } = preferences.get();
  // There was only one agent at first, and these were its settings.
  const old = id === 'claude' ? { model, effort, compactAt } : {};
  return { ...old, ...all[id] };
};

exports.setPreferences = ({ id }, changes) => {
  const { agents: all = {} } = preferences.get();
  preferences.set({ agents: { ...all, [id]: { ...all[id], ...changes } } });
};

// Remember the models of an agent, to show them while it isn't running.
exports.setModels = (agent, models) => {
  refreshed.add(agent.id);
  exports.setPreferences(agent, { models });
};

// Returns the models of an agent that is not running, or a {Promise} for them.
exports.getModels = (agent, { cwd }) => {
  const { models } = exports.getPreferences(agent);
  if (refreshed.has(agent.id) && models) return models;

  const promise = agent.listModels({ cwd }).then((models) => {
    exports.setModels(agent, models);
    return models;
  });
  // They rarely change, so what is known already is good enough for now.
  if (models) {
    promise.catch(() => {});
    return models;
  }
  return promise;
};
