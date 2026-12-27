let NotificationElement;
const createDOMPurify = require('dompurify');
const fs = require('fs-plus');
const path = require('path');
const { marked } = require('marked');

const ErrorReport = require('./error-report');
const TemplateHelper = require('./template-helper');

let DOMPurify = null;

const NotificationTemplate = `\
<div class="content">
  <div class="message item"></div>
  <div class="detail item">
    <div class="detail-content"></div>
    <a href="#" class="stack-toggle"></a>
    <div class="stack-container"></div>
  </div>
  <div class="meta item"></div>
</div>
<div class="close icon icon-x"></div>
<div class="close-all btn btn-error">Close All</div>\
`;

const FatalMetaNotificationTemplate = `\
<div class="description fatal-notification"></div>
<div class="btn-toolbar">
  <a href="#" class="btn-copy-report btn btn-error icon icon-clippy">Copy error report</a>
</div>\
`;

const MetaNotificationTemplate = `\
<div class="description"></div>\
`;

const ButtonListTemplate = `\
<div class="btn-toolbar"></div>\
`;

const ButtonTemplate = `\
<a href="#" class="btn"></a>\
`;

module.exports = NotificationElement = (function () {
  NotificationElement = class NotificationElement {
    static initClass() {
      this.prototype.animationDuration = 360;
      this.prototype.visibilityDuration = 5000;
      this.prototype.autohideTimeout = null;
    }

    constructor(model, visibilityDuration) {
      this.model = model;
      this.visibilityDuration = visibilityDuration;
      this.fatalTemplate = TemplateHelper.create(FatalMetaNotificationTemplate);
      this.metaTemplate = TemplateHelper.create(MetaNotificationTemplate);
      this.buttonListTemplate = TemplateHelper.create(ButtonListTemplate);
      this.buttonTemplate = TemplateHelper.create(ButtonTemplate);

      this.element = document.createElement('atom-notification');
      this.render();

      this.model.onDidDismiss(() => this.removeNotification());

      if (!this.model.isDismissable()) {
        this.autohide();
        this.element.addEventListener(
          'click',
          this.makeDismissable.bind(this),
          { once: true },
        );
      }

    }

    getModel() {
      return this.model;
    }

    render() {
      let detail, metaContainer, metaContent;
      this.element.classList.add(`${this.model.getType()}`);
      this.element.classList.add(
        'icon',
        `icon-${this.model.getIcon()}`,
        'native-key-bindings',
      );

      if ((detail = this.model.getDetail())) {
        this.element.classList.add('has-detail');
      }
      if (this.model.isDismissable()) {
        this.element.classList.add('has-close');
      }
      if (detail && this.model.getOptions().stack != null) {
        this.element.classList.add('has-stack');
      }

      this.element.setAttribute('tabindex', '-1');

      this.element.innerHTML = NotificationTemplate;

      const options = this.model.getOptions();

      const notificationContainer = this.element.querySelector('.message');

      if (DOMPurify === null) {
        DOMPurify = createDOMPurify();
      }
      notificationContainer.innerHTML = DOMPurify.sanitize(
        marked.parse(this.model.getMessage()),
      );

      if ((detail = this.model.getDetail())) {
        let stack;
        addSplitLinesToContainer(
          this.element.querySelector('.detail-content'),
          detail,
        );

        if ((stack = options.stack)) {
          const stackToggle = this.element.querySelector('.stack-toggle');
          const stackContainer = this.element.querySelector('.stack-container');

          addSplitLinesToContainer(stackContainer, stack);

          stackToggle.addEventListener('click', (e) =>
            this.handleStackTraceToggleClick(e, stackContainer),
          );
          this.handleStackTraceToggleClick(
            { currentTarget: stackToggle },
            stackContainer,
          );
        }
      }

      if ((metaContent = options.description)) {
        this.element.classList.add('has-description');
        metaContainer = this.element.querySelector('.meta');
        metaContainer.appendChild(TemplateHelper.render(this.metaTemplate));
        const description = this.element.querySelector('.description');
        description.innerHTML = DOMPurify.sanitize(
          marked.parse(metaContent),
        );
      }

      if (options.buttons && options.buttons.length > 0) {
        this.element.classList.add('has-buttons');
        metaContainer = this.element.querySelector('.meta');
        metaContainer.appendChild(
          TemplateHelper.render(this.buttonListTemplate),
        );
        const toolbar = this.element.querySelector('.btn-toolbar');
        let buttonClass = this.model.getType();
        if (buttonClass === 'fatal') {
          buttonClass = 'error';
        }
        buttonClass = `btn-${buttonClass}`;
        options.buttons.forEach((button) => {
          toolbar.appendChild(TemplateHelper.render(this.buttonTemplate));
          const buttonEl = toolbar.childNodes[toolbar.childNodes.length - 1];
          buttonEl.textContent = button.text;
          buttonEl.classList.add(buttonClass);
          if (button.className != null) {
            buttonEl.classList.add.apply(
              buttonEl.classList,
              button.className.split(' '),
            );
          }
          if (button.onDidClick != null) {
            return buttonEl.addEventListener('click', (e) => {
              return button.onDidClick.call(this, e);
            });
          }
        });
      }

      const closeButton = this.element.querySelector('.close');
      closeButton.addEventListener('click', () =>
        this.handleRemoveNotificationClick(),
      );

      const closeAllButton = this.element.querySelector('.close-all');
      closeAllButton.classList.add(this.getButtonClass());
      closeAllButton.addEventListener('click', () =>
        this.handleRemoveAllNotificationsClick(),
      );

      if (this.model.getType() === 'fatal') {
        this.renderFatalError();
      }
    }

    renderFatalError() {
      const report = new ErrorReport(this.model);
      const packageName = report.getPackageName();

      const fatalContainer = this.element.querySelector('.meta');
      fatalContainer.appendChild(TemplateHelper.render(this.fatalTemplate));
      this.element.querySelector('.fatal-notification').textContent =
        packageName != null
          ? `The error was thrown from the ${packageName} package.`
          : 'This is likely a bug in the editor.';

      fatalContainer
        .querySelector('.btn-copy-report')
        .addEventListener('click', (e) => {
          e.preventDefault();
          atom.clipboard.write(report.getText());
        });
    }

    makeDismissable() {
      if (!this.model.isDismissable()) {
        clearTimeout(this.autohideTimeout);
        this.model.options.dismissable = true;
        this.model.dismissed = false;
        return this.element.classList.add('has-close');
      }
    }

    removeNotification() {
      if (!this.element.classList.contains('remove')) {
        this.element.classList.add('remove');
        return this.removeNotificationAfterTimeout();
      }
    }

    handleRemoveNotificationClick() {
      this.removeNotification();
      return this.model.dismiss();
    }

    handleRemoveAllNotificationsClick() {
      const notifications = atom.notifications.getNotifications();
      for (var notification of notifications) {
        atom.views.getView(notification).removeNotification();
        if (notification.isDismissable() && !notification.isDismissed()) {
          notification.dismiss();
        }
      }
    }

    handleStackTraceToggleClick(e, container) {
      e.preventDefault?.();
      if (container.style.display === 'none') {
        e.currentTarget.innerHTML =
          '<span class="icon icon-dash"></span>Hide Stack Trace';
        return (container.style.display = 'block');
      } else {
        e.currentTarget.innerHTML =
          '<span class="icon icon-plus"></span>Show Stack Trace';
        return (container.style.display = 'none');
      }
    }

    autohide() {
      return (this.autohideTimeout = setTimeout(() => {
        return this.removeNotification();
      }, this.visibilityDuration));
    }

    removeNotificationAfterTimeout() {
      if (this.element === document.activeElement) {
        atom.workspace.getActivePane().activate();
      }

      return setTimeout(() => {
        return this.element.remove();
      }, this.animationDuration); // keep in sync with CSS animation
    }

    getButtonClass() {
      const type = `btn-${this.model.getType()}`;
      if (type === 'btn-fatal') {
        return 'btn-error';
      } else {
        return type;
      }
    }
  };
  NotificationElement.initClass();
  return NotificationElement;
})();

var addSplitLinesToContainer = function (container, content) {
  if (typeof content !== 'string') {
    content = content.toString();
  }
  for (var line of content.split('\n')) {
    var div = document.createElement('div');
    div.classList.add('line');
    div.textContent = line;
    container.appendChild(div);
  }
};
