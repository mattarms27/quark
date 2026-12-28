/** @babel */
/** @jsx etch.dom */

import etch from 'etch';

export default class ErrorView {
  constructor(packageManager, { message, stderr }) {
    etch.initialize(this);

    this.isOutputHidden = true;
    this.refs.detailsArea.style.display = 'none';
    this.refs.details.textContent = stderr;
    this.refs.message.textContent = message;
  }

  update() {}

  destroy() {
    return etch.destroy(this);
  }

  render() {
    return (
      <div className="error-message">
        <div
          ref="alert"
          className="alert alert-danger alert-dismissable native-key-bindings"
          tabIndex="-1"
        >
          <button
            ref="close"
            className="close icon icon-x"
            onclick={() => this.destroy()}
          />
          <span ref="message" className="native-key-bindings" />
          <a
            ref="detailsLink"
            className="alert-link error-link"
            onclick={() => this.toggleOutput()}
          >
            {'Show output\u2026'}
          </a>
          <div ref="detailsArea" className="padded">
            <pre ref="details" className="error-details text" />
          </div>
        </div>
      </div>
    );
  }

  toggleOutput() {
    if (this.isOutputHidden) {
      this.isOutputHidden = false;
      this.refs.detailsArea.style.display = '';
      this.refs.detailsLink.textContent = 'Hide output\u2026';
    } else {
      this.isOutputHidden = true;
      this.refs.detailsArea.style.display = 'none';
      this.refs.detailsLink.textContent = 'Show output\u2026';
    }
  }
}
