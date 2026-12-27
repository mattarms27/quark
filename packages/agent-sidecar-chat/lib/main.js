const os = require('os');
const { CompositeDisposable } = require('atom');
const ChatView = require('./chat-view');

module.exports = {
  activate(state) {
    this.subscriptions = new CompositeDisposable();
    this.state = (state && state.chat) || null;
    this.view = null;
  },

  deactivate() {
    this.subscriptions.dispose();
  },

  // Remember the conversation, so that it can go on after the window was reloaded.
  serialize() {
    return { chat: this.view ? this.view.serialize() : this.state };
  },

  consumeSidecar(sidecar) {
    const tool = sidecar.addTool({
      id: 'chat',
      name: 'AI Chat',
      icon: 'comment-discussion',
      killWarning:
        'The agent will stop working, and this chat will be closed. Changes that it has made to files stay.',
      createView: () => this.createView(sidecar)
    });
    this.subscriptions.add(tool);
    return tool;
  },

  createView({ toggleMenu }) {
    const view = new ChatView({
      cwd: getWorkingDirectory(),
      state: this.state,
      toggleMenu
    });
    this.state = null;
    this.view = view;

    const destroy = view.destroy.bind(view);
    view.destroy = () => {
      if (this.view === view) this.view = null;
      destroy();
    };
    return view;
  }
};

// The project folder of the current file, or else the first one.
function getWorkingDirectory() {
  const editor = atom.workspace.getActiveTextEditor();
  const [projectPath] = atom.project.relativizePath(
    (editor && editor.getPath()) || ''
  );
  return projectPath || atom.project.getPaths()[0] || os.homedir();
}
