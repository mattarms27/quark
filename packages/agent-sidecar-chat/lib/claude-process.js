const JsonProcess = require('./json-process');

// Runs `claude`.
//
// Besides the messages of a conversation there are control requests, which both
// sides can send and which are answered by a control response with the same id.
module.exports = class ClaudeProcess extends JsonProcess {
  constructor({ command, args, cwd }) {
    super({
      name: 'Claude Code',
      command,
      cwd,
      args: [
        '--print',
        '--input-format',
        'stream-json',
        '--output-format',
        'stream-json',
        '--include-partial-messages',
        '--verbose',
        '--permission-prompt-tool',
        'stdio',
        ...args,
      ],
    });
  }

  receive(message) {
    if (message.type === 'control_response') {
      const { request_id: id, subtype, response, error } = message.response;
      const request = this.requests.get(Number(id));
      if (!request) return;
      this.requests.delete(Number(id));
      if (subtype === 'error') {
        request.reject(new Error(error));
      } else {
        request.resolve(response || {});
      }
    } else if (message.type === 'control_request') {
      this.emitter.emit('request', {
        id: message.request_id,
        ...message.request,
      });
    } else if (message.type === 'control_cancel_request') {
      this.emitter.emit('cancel-request', message.request_id);
    } else if (message.type !== 'keep_alive') {
      this.emitter.emit('message', message);
    }
  }

  // Send a control request.
  //
  // Returns a {Promise} for the response.
  request(request) {
    return this.sendRequest((id) => ({
      type: 'control_request',
      request_id: String(id),
      request,
    }));
  }

  respond(id, response) {
    this.send({
      type: 'control_response',
      response: { subtype: 'success', request_id: id, response },
    });
  }

  respondWithError(id, error) {
    this.send({
      type: 'control_response',
      response: { subtype: 'error', request_id: id, error },
    });
  }
};
