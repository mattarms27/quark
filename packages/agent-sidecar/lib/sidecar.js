const { CompositeDisposable, Disposable } = require('atom');
const Confirmation = require('./confirmation');
const ToolBar = require('./tool-bar');

const MINIMUM_WIDTH = 240;

// The panel to the right of the editor that shows one tool at a time.
//
// A tool's view is created when the tool is first opened. Closing the sidecar
// only hides the view; it is destroyed when its session ends.
module.exports = class Sidecar {
  constructor({ activeTool, width } = {}) {
    this.tools = new Map();
    this.views = new Map();
    this.activeTool = null;
    this.toolToRestore = activeTool;

    this.element = document.createElement('div');
    this.element.classList.add('agent-sidecar');
    this.element.tabIndex = -1;

    this.viewport = document.createElement('div');
    this.viewport.classList.add('agent-sidecar-viewport');

    this.toolBar = new ToolBar(this);
    this.element.append(this.buildResizeHandle(), this.viewport);
    this.setWidth(width);

    this.panel = atom.workspace.addRightPanel({
      item: this.element,
      visible: false,
    });

    const center = atom.workspace.getCenter();
    this.subscriptions = new CompositeDisposable(
      // Panes are still being rearranged when these events are emitted.
      center.onDidAddPane(() => queueMicrotask(() => this.placeToolBar())),
      center.onDidDestroyPane(() => queueMicrotask(() => this.placeToolBar())),
      atom.commands.add('atom-workspace', {
        'agent-sidecar:show-tools': () => this.toolBar.toggleMenu(),
        'agent-sidecar:close': () => this.close(),
        'agent-sidecar:kill-session': () => this.confirmKill(),
      }),
      atom.commands.add(this.element, {
        'core:close': (event) => {
          event.stopPropagation();
          this.close();
        },
      }),
    );

    this.placeToolBar();
  }

  destroy() {
    this.destroyed = true;
    this.dismissConfirmation();
    this.subscriptions.dispose();
    for (const view of this.views.values()) view.destroy();
    this.views.clear();
    this.toolBar.destroy();
    this.panel.destroy();
  }

  serialize() {
    return {
      activeTool: this.activeTool ? this.activeTool.id : this.toolToRestore,
      width: this.width,
    };
  }

  // Add a tool to the menu. The README describes what a tool looks like.
  //
  // Returns a {Disposable} that removes the tool and ends its session. It also has
  // a method `open` that shows the tool.
  addTool(tool) {
    if (this.tools.has(tool.id)) {
      throw new Error(`There already is a sidecar tool called '${tool.id}'`);
    }
    this.tools.set(tool.id, tool);

    const command = atom.commands.add('atom-workspace', {
      [`agent-sidecar:open-${tool.id}`]: () => this.open(tool),
    });

    // Reopen what was open when the window was closed or reloaded.
    if (this.toolToRestore === tool.id && !this.activeTool) {
      this.open(tool, { focus: false });
    }

    const disposable = new Disposable(() => {
      command.dispose();
      if (this.destroyed) return;
      this.endSession(tool);
      this.tools.delete(tool.id);
    });
    disposable.open = () => this.open(tool);
    return disposable;
  }

  getTools() {
    return [...this.tools.values()];
  }

  getActiveTool() {
    return this.activeTool;
  }

  hasSession(tool) {
    return this.views.has(tool.id);
  }

  open(tool, { focus = true } = {}) {
    this.toolToRestore = null;
    this.dismissConfirmation();

    let view = this.views.get(tool.id);
    if (!view) {
      view = tool.createView({ endSession: () => this.endSession(tool, view) });
      view.element.classList.add('agent-sidecar-tool');
      this.views.set(tool.id, view);
      this.viewport.append(view.element);
    }

    this.activeTool = tool;
    for (const other of this.views.values()) {
      other.element.hidden = other !== view;
    }
    this.panel.show();
    this.placeToolBar();
    if (focus) view.focus();
  }

  // Hide the sidecar. The session keeps running and is shown again by {::open}.
  close() {
    if (!this.activeTool) return;

    const hadFocus = this.element.contains(document.activeElement);
    this.dismissConfirmation();
    this.activeTool = null;
    this.panel.hide();
    this.placeToolBar();
    if (hadFocus || document.activeElement === document.body) {
      atom.workspace.getCenter().activate();
    }
  }

  // Ask before ending the session of the active tool.
  confirmKill() {
    const tool = this.activeTool;
    if (!tool) return;
    this.confirm({
      title: 'Kill session?',
      message: tool.killWarning || `${tool.name} will be closed.`,
      confirmLabel: 'Kill Session',
      onConfirm: () => this.endSession(tool),
    });
  }

  // Ask a question on top of the active tool. `confirmation.js` describes the
  // options, and `onConfirm` is called if the user agrees. Otherwise, `onCancel` is
  // called if there is one, also when the tool is closed in the meantime.
  confirm({ onConfirm, onCancel = () => {}, ...options }) {
    if (!this.activeTool) {
      onCancel();
      return;
    }

    if (!this.confirmation) {
      const view = this.views.get(this.activeTool.id);
      this.confirmation = new Confirmation({
        ...options,
        onConfirm: () => {
          this.confirmation.onDismiss = null;
          this.dismissConfirmation();
          onConfirm();
        },
        onCancel: () => {
          this.dismissConfirmation();
          view.focus();
        },
      });
      this.confirmation.onDismiss = onCancel;
      // Keep the focus out of the tool behind the confirmation.
      view.element.inert = true;
      this.viewport.append(this.confirmation.element);
    }
    this.confirmation.focus();
  }

  dismissConfirmation() {
    if (!this.confirmation) return;
    const { onDismiss } = this.confirmation;
    this.confirmation.destroy();
    this.confirmation = null;
    for (const view of this.views.values()) view.element.inert = false;
    if (onDismiss) onDismiss();
  }

  // End a tool's session and, if it is the one being shown, close the sidecar.
  //
  // Tools pass the view that ended, which may have been replaced already.
  endSession(tool, endedView) {
    const view = tool && this.views.get(tool.id);
    if (!view || (endedView && endedView !== view)) return;

    if (tool === this.activeTool) this.close();
    this.views.delete(tool.id);
    view.element.remove();
    view.destroy();
  }

  // The tool bar is part of the sidecar when that is open. Otherwise it is at the
  // end of the tab bar in the top right corner of the editor.
  placeToolBar() {
    if (this.destroyed) return;

    if (this.activeTool) {
      this.element.insertBefore(this.toolBar.element, this.viewport);
    } else {
      const paneElement = getTopRightPane().getElement();
      if (this.toolBar.element.parentElement !== paneElement) {
        paneElement.append(this.toolBar.element);
      }
    }
    this.toolBar.update();
  }

  // Set the width in pixels, or use the default from the stylesheet if it is null.
  setWidth(width) {
    this.width = width == null ? null : Math.max(MINIMUM_WIDTH, width);
    this.element.style.width = this.width == null ? '' : `${this.width}px`;
  }

  buildResizeHandle() {
    const handle = document.createElement('div');
    handle.classList.add('agent-sidecar-resize-handle');

    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      const { right } = this.element.getBoundingClientRect();
      const resize = ({ clientX }) => this.setWidth(right - clientX);
      handle.addEventListener('pointermove', resize);
      handle.addEventListener(
        'lostpointercapture',
        () => {
          handle.removeEventListener('pointermove', resize);
          // The stylesheet limits the width, so don't remember more than that.
          if (this.width != null) this.setWidth(this.element.offsetWidth);
        },
        { once: true },
      );
    });
    handle.addEventListener('dblclick', () => this.setWidth(null));

    return handle;
  }
};

function getTopRightPane() {
  let item = atom.workspace.getCenter().paneContainer.getRoot();
  while (item.children) {
    item =
      item.getOrientation() === 'horizontal'
        ? item.children[item.children.length - 1]
        : item.children[0];
  }
  return item;
}
