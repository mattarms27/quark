const { toggleMenu } = require('./menu');
const Sidecar = require('./sidecar');

module.exports = {
  activate(state) {
    this.sidecar = new Sidecar(state);
  },

  deactivate() {
    this.sidecar.destroy();
    this.sidecar = null;
  },

  serialize() {
    return this.sidecar.serialize();
  },

  provideSidecar() {
    return {
      addTool: tool => this.sidecar.addTool(tool),
      confirm: options => this.sidecar.confirm(options),
      toggleMenu
    };
  }
};
