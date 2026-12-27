let Model;
let nextInstanceId = 1;

module.exports = Model = (function () {
  Model = class Model {
    static initClass() {
      this.prototype.alive = true;
    }
    static resetNextInstanceId() {
      return (nextInstanceId = 1);
    }

    constructor(params) {
      this.assignId(params?.id);
    }

    assignId(id) {
      if (this.id == null) {
        this.id = id != null ? id : nextInstanceId++;
      }
      if (id >= nextInstanceId) {
        return (nextInstanceId = id + 1);
      }
    }

    destroy() {
      if (!this.isAlive()) {
        return;
      }
      this.alive = false;
      return this.destroyed?.();
    }

    isAlive() {
      return this.alive;
    }

    isDestroyed() {
      return !this.isAlive();
    }
  };
  Model.initClass();
  return Model;
})();
