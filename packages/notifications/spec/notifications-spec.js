const fs = require('fs-plus');
const path = require('path');
const temp = require('temp').track();
const { Notification } = require('atom');
const NotificationElement = require('../lib/notification-element');
const { generateException } = require('./helper');

describe('Notifications', function () {
  let [workspaceElement, activationPromise] = Array.from([]);

  beforeEach(function () {
    workspaceElement = atom.views.getView(atom.workspace);
    atom.notifications.clear();
    activationPromise = atom.packages.activatePackage('notifications');

    return waitsForPromise(() => activationPromise);
  });

  describe('when the package is activated', () =>
    it('attaches an atom-notifications element to the dom', () =>
      expect(
        workspaceElement.querySelector('atom-notifications'),
      ).toBeDefined()));

  describe('when there are notifications before activation', function () {
    beforeEach(() =>
      waitsForPromise(() =>
        // Wrapped in Promise.resolve so this test continues to work on earlier versions of Atom
        Promise.resolve(atom.packages.deactivatePackage('notifications')),
      ),
    );

    return it('displays all non displayed notifications', function () {
      const warning = new Notification('warning', 'Un-displayed warning');
      const error = new Notification('error', 'Displayed error');
      error.setDisplayed(true);

      atom.notifications.addNotification(error);
      atom.notifications.addNotification(warning);

      activationPromise = atom.packages.activatePackage('notifications');
      waitsForPromise(() => activationPromise);

      return runs(function () {
        const notificationContainer =
          workspaceElement.querySelector('atom-notifications');
        let notification = notificationContainer.querySelector(
          'atom-notification.warning',
        );
        expect(notification).toExist();
        notification = notificationContainer.querySelector(
          'atom-notification.error',
        );
        return expect(notification).not.toExist();
      });
    });
  });

  return describe('when notifications are added to atom.notifications', function () {
    let notificationContainer = null;
    beforeEach(function () {
      const enableInitNotification = atom.notifications.addSuccess(
        'A message to trigger initialization',
        { dismissable: true },
      );
      enableInitNotification.dismiss();
      advanceClock(NotificationElement.prototype.visibilityDuration);
      advanceClock(NotificationElement.prototype.animationDuration);

      notificationContainer =
        workspaceElement.querySelector('atom-notifications');
      jasmine.attachToDOM(workspaceElement);
    });

    it('adds an atom-notification element to the container with a class corresponding to the type', function () {
      expect(notificationContainer.childNodes.length).toBe(0);

      atom.notifications.addSuccess('A message');
      const notification = notificationContainer.querySelector(
        'atom-notification.success',
      );
      expect(notificationContainer.childNodes.length).toBe(1);
      expect(notification).toHaveClass('success');
      expect(notification.querySelector('.message').textContent.trim()).toBe(
        'A message',
      );
      expect(notification.querySelector('.meta')).not.toBeVisible();

      atom.notifications.addInfo('A message');
      expect(notificationContainer.childNodes.length).toBe(2);
      expect(
        notificationContainer.querySelector('atom-notification.info'),
      ).toBeDefined();

      atom.notifications.addWarning('A message');
      expect(notificationContainer.childNodes.length).toBe(3);
      expect(
        notificationContainer.querySelector('atom-notification.warning'),
      ).toBeDefined();

      atom.notifications.addError('A message');
      expect(notificationContainer.childNodes.length).toBe(4);
      expect(
        notificationContainer.querySelector('atom-notification.error'),
      ).toBeDefined();

      atom.notifications.addFatalError('A message');
      expect(notificationContainer.childNodes.length).toBe(5);
      return expect(
        notificationContainer.querySelector('atom-notification.fatal'),
      ).toBeDefined();
    });

    it('displays notification with a detail when a detail is specified', function () {
      atom.notifications.addInfo('A message', { detail: 'Some detail' });
      let notification = notificationContainer.childNodes[0];
      expect(notification.querySelector('.detail').textContent).toContain(
        'Some detail',
      );

      atom.notifications.addInfo('A message', { detail: null });
      notification = notificationContainer.childNodes[1];
      expect(notification.querySelector('.detail')).not.toBeVisible();

      atom.notifications.addInfo('A message', { detail: 1 });
      notification = notificationContainer.childNodes[2];
      expect(notification.querySelector('.detail').textContent).toContain('1');

      atom.notifications.addInfo('A message', { detail: { something: 'ok' } });
      notification = notificationContainer.childNodes[3];
      expect(notification.querySelector('.detail').textContent).toContain(
        'Object',
      );

      atom.notifications.addInfo('A message', { detail: ['cats', 'ok'] });
      notification = notificationContainer.childNodes[4];
      return expect(
        notification.querySelector('.detail').textContent,
      ).toContain('cats,ok');
    });

    it('does not add the has-stack class if a stack is provided without any detail', function () {
      atom.notifications.addInfo('A message', { stack: 'Some stack' });
      const notification = notificationContainer.childNodes[0];
      const notificationElement = notificationContainer.querySelector(
        'atom-notification.info',
      );
      return expect(notificationElement).not.toHaveClass('has-stack');
    });

    it('renders the message as sanitized markdown', function () {
      atom.notifications.addInfo(
        'test <b>html</b> <span onclick="alert(1)">but sanitized</span>',
      );
      const notification = notificationContainer.childNodes[0];
      return expect(notification.querySelector('.message').innerHTML).toContain(
        'test <b>html</b> <span>but sanitized</span>',
      );
    });

    describe('when a dismissable notification is added', function () {
      it('is removed when Notification::dismiss() is called', function () {
        const notification = atom.notifications.addSuccess('A message', {
          dismissable: true,
        });
        const notificationElement = notificationContainer.querySelector(
          'atom-notification.success',
        );

        expect(notificationContainer.childNodes.length).toBe(1);

        notification.dismiss();

        advanceClock(NotificationElement.prototype.visibilityDuration);
        expect(notificationElement).toHaveClass('remove');

        advanceClock(NotificationElement.prototype.animationDuration);
        return expect(notificationContainer.childNodes.length).toBe(0);
      });

      it('is removed when the close icon is clicked', function () {
        jasmine.attachToDOM(workspaceElement);

        waitsForPromise(() => atom.workspace.open());

        return runs(function () {
          const notification = atom.notifications.addSuccess('A message', {
            dismissable: true,
          });
          const notificationElement = notificationContainer.querySelector(
            'atom-notification.success',
          );

          expect(notificationContainer.childNodes.length).toBe(1);

          notificationElement.focus();
          notificationElement.querySelector('.close.icon').click();

          advanceClock(NotificationElement.prototype.visibilityDuration);
          expect(notificationElement).toHaveClass('remove');

          advanceClock(NotificationElement.prototype.animationDuration);
          return expect(notificationContainer.childNodes.length).toBe(0);
        });
      });

      it('is removed when core:cancel is triggered', function () {
        const notification = atom.notifications.addSuccess('A message', {
          dismissable: true,
        });
        const notificationElement = notificationContainer.querySelector(
          'atom-notification.success',
        );

        expect(notificationContainer.childNodes.length).toBe(1);

        atom.commands.dispatch(workspaceElement, 'core:cancel');

        advanceClock(NotificationElement.prototype.visibilityDuration * 3);
        expect(notificationElement).toHaveClass('remove');

        advanceClock(NotificationElement.prototype.animationDuration * 3);
        return expect(notificationContainer.childNodes.length).toBe(0);
      });

      return it('focuses the active pane only if the dismissed notification has focus', function () {
        jasmine.attachToDOM(workspaceElement);

        waitsForPromise(() => atom.workspace.open());

        return runs(function () {
          const notification1 = atom.notifications.addSuccess('First message', {
            dismissable: true,
          });
          const notification2 = atom.notifications.addError('Second message', {
            dismissable: true,
          });
          const notificationElement1 = notificationContainer.querySelector(
            'atom-notification.success',
          );
          const notificationElement2 = notificationContainer.querySelector(
            'atom-notification.error',
          );

          expect(notificationContainer.childNodes.length).toBe(2);

          notificationElement2.focus();

          notification1.dismiss();

          advanceClock(NotificationElement.prototype.visibilityDuration);
          advanceClock(NotificationElement.prototype.animationDuration);
          expect(notificationContainer.childNodes.length).toBe(1);
          expect(notificationElement2).toHaveFocus();

          notificationElement2.querySelector('.close.icon').click();

          advanceClock(NotificationElement.prototype.visibilityDuration);
          advanceClock(NotificationElement.prototype.animationDuration);
          expect(notificationContainer.childNodes.length).toBe(0);
          return expect(
            atom.views.getView(atom.workspace.getActiveTextEditor()),
          ).toHaveFocus();
        });
      });
    });

    describe('when an autoclose notification is added', function () {
      let [notification, model] = Array.from([]);

      beforeEach(function () {
        model = atom.notifications.addSuccess('A message');
        return (notification = notificationContainer.querySelector(
          'atom-notification.success',
        ));
      });

      it('closes and removes the message after a given amount of time', function () {
        expect(notification).not.toHaveClass('remove');

        advanceClock(NotificationElement.prototype.visibilityDuration);
        expect(notification).toHaveClass('remove');
        expect(notificationContainer.childNodes.length).toBe(1);

        advanceClock(NotificationElement.prototype.animationDuration);
        return expect(notificationContainer.childNodes.length).toBe(0);
      });

      return describe('when the notification is clicked', function () {
        beforeEach(() => notification.click());

        it('makes the notification dismissable', function () {
          expect(notification).toHaveClass('has-close');

          advanceClock(NotificationElement.prototype.visibilityDuration);
          return expect(notification).not.toHaveClass('remove');
        });

        return it('removes the notification when dismissed', function () {
          model.dismiss();
          return expect(notification).toHaveClass('remove');
        });
      });
    });

    describe('when the default timeout setting is changed', function () {
      let [notification] = Array.from([]);

      beforeEach(function () {
        atom.config.set('notifications.defaultTimeout', 1000);
        atom.notifications.addSuccess('A message');
        return (notification = notificationContainer.querySelector(
          'atom-notification.success',
        ));
      });

      return it('uses the setting value for the autoclose timeout', function () {
        expect(notification).not.toHaveClass('remove');
        advanceClock(1000);
        return expect(notification).toHaveClass('remove');
      });
    });

    describe('when the `description` option is used', () =>
      it('displays the description text in the .description element', function () {
        atom.notifications.addSuccess('A message', {
          description: 'This is [a link](http://atom.io)',
        });
        const notification = notificationContainer.querySelector(
          'atom-notification.success',
        );
        expect(notification).toHaveClass('has-description');
        expect(notification.querySelector('.meta')).toBeVisible();
        expect(
          notification.querySelector('.description').textContent.trim(),
        ).toBe('This is a link');
        return expect(notification.querySelector('.description a').href).toBe(
          'http://atom.io/',
        );
      }));

    describe('when the `buttons` options is used', () =>
      it('displays the buttons in the .description element', function () {
        const clicked = [];
        atom.notifications.addSuccess('A message', {
          buttons: [
            {
              text: 'Button One',
              className: 'btn-one',
              onDidClick() {
                return clicked.push('one');
              },
            },
            {
              text: 'Button Two',
              className: 'btn-two',
              onDidClick() {
                return clicked.push('two');
              },
            },
          ],
        });

        const notification = notificationContainer.querySelector(
          'atom-notification.success',
        );
        expect(notification).toHaveClass('has-buttons');
        expect(notification.querySelector('.meta')).toBeVisible();

        const btnOne = notification.querySelector('.btn-one');
        const btnTwo = notification.querySelector('.btn-two');

        expect(btnOne).toHaveClass('btn-success');
        expect(btnOne.textContent).toBe('Button One');
        expect(btnTwo).toHaveClass('btn-success');
        expect(btnTwo.textContent).toBe('Button Two');

        btnTwo.click();
        btnOne.click();

        return expect(clicked).toEqual(['two', 'one']);
      }));

    return describe('when an exception is thrown', function () {
      let fatalError;
      describe('when the editor is in dev mode', function () {
        beforeEach(function () {
          spyOn(atom, 'inDevMode').andReturn(true);
          generateException();
          notificationContainer =
            workspaceElement.querySelector('atom-notifications');
          return (fatalError = notificationContainer.querySelector(
            'atom-notification.fatal',
          ));
        });

        return it('does not display a notification', function () {
          expect(notificationContainer.childNodes.length).toBe(0);
          return expect(fatalError).toBe(null);
        });
      });

      describe('when the exception has no core or package paths in the stack trace', () =>
        it('does not display a notification', function () {
          atom.notifications.clear();
          spyOn(atom, 'inDevMode').andReturn(false);
          const handler = jasmine.createSpy('onWillThrowErrorHandler');
          atom.onWillThrowError(handler);

          // Fake an unhandled error with a call stack located outside of the source
          // of Atom or an Atom package
          fs.readFile(__dirname, function () {
            const err = new Error();
            err.stack =
              'FakeError: foo is not bar\n    at blah.fakeFunc (directory/fakefile.js:1:25)';
            throw err;
          });

          waitsFor(() => handler.callCount === 1);

          return runs(() =>
            expect(atom.notifications.getNotifications().length).toBe(0),
          );
        }));

      describe('when an exception is thrown from a package', function () {
        beforeEach(function () {
          spyOn(atom, 'inDevMode').andReturn(false);
          generateException();
          fatalError = workspaceElement.querySelector(
            'atom-notifications atom-notification.fatal',
          );
        });

        it('names the package', function () {
          expect(fatalError).toHaveClass('has-close');
          expect(fatalError.innerHTML).toContain(
            'ReferenceError: a is not defined',
          );
          expect(
            fatalError.querySelector('.fatal-notification').textContent,
          ).toBe('The error was thrown from the notifications package.');
        });

        it('copies a report of the error', function () {
          fatalError.querySelector('.btn-copy-report').click();
          expect(atom.clipboard.read()).toContain(
            'ReferenceError: a is not defined',
          );
          expect(atom.clipboard.read()).toContain(
            'Thrown from: notifications package',
          );
        });
      });

      describe('when a BufferedProcessError is thrown', () =>
        it('adds an error to the notifications', function () {
          expect(
            notificationContainer.querySelector('atom-notification.error'),
          ).not.toExist();

          window.onerror(
            'Uncaught BufferedProcessError: Failed to spawn command `bad-command`',
            'abc',
            2,
            3,
            { name: 'BufferedProcessError' },
          );

          const error = notificationContainer.querySelector(
            'atom-notification.error',
          );
          expect(error).toExist();
          expect(error.innerHTML).toContain('Failed to spawn command');
          return expect(error.innerHTML).not.toContain('BufferedProcessError');
        }));

      return describe('when a spawn ENOENT error is thrown', function () {
        beforeEach(() => spyOn(atom, 'inDevMode').andReturn(false));

        describe('when the binary has no path', function () {
          beforeEach(function () {
            const error = new Error('Error: spawn some_binary ENOENT');
            error.code = 'ENOENT';
            return window.onerror.call(
              window,
              error.message,
              'abc',
              2,
              3,
              error,
            );
          });

          return it('displays a dismissable error without the stack trace', function () {
            notificationContainer =
              workspaceElement.querySelector('atom-notifications');
            const error = notificationContainer.querySelector(
              'atom-notification.error',
            );
            return expect(error.textContent).toContain(
              "'some_binary' could not be spawned",
            );
          });
        });

        return describe('when the binary has /atom in the path', function () {
          beforeEach(function () {
            try {
              return a + 1;
            } catch (e) {
              e.code = 'ENOENT';
              const message =
                'Error: spawn /opt/atom/Atom Helper (deleted) ENOENT';
              return window.onerror.call(window, message, 'abc', 2, 3, e);
            }
          });

          return it('displays a fatal error', function () {
            notificationContainer =
              workspaceElement.querySelector('atom-notifications');
            const error = notificationContainer.querySelector(
              'atom-notification.fatal',
            );
            return expect(error).toExist();
          });
        });
      });
    });
  });
});
