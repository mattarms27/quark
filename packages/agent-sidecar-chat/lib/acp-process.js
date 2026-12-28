const JsonProcess = require('./json-process');

// Runs an agent that speaks the Agent Client Protocol, which is JSON-RPC.
//
// See https://agentclientprotocol.com.
module.exports = class AcpProcess extends JsonProcess {
  receive(message) {
    const { id, method, params, result, error } = message;
    if (method === '$/cancel_request') {
      this.emitter.emit('cancel-request', params.requestId);
    } else if (method && id !== undefined) {
      this.emitter.emit('request', { id, method, params });
    } else if (method) {
      this.emitter.emit('message', { method, params });
    } else {
      const request = this.requests.get(id);
      if (!request) return;
      this.requests.delete(id);
      if (error) {
        request.reject(
          Object.assign(new Error(error.message), { code: error.code }),
        );
      } else {
        request.resolve(result || {});
      }
    }
  }

  // Returns a {Promise} for the result.
  request(method, params) {
    return this.sendRequest((id) => ({ jsonrpc: '2.0', id, method, params }));
  }

  notify(method, params) {
    this.send({ jsonrpc: '2.0', method, params });
  }

  respond(id, result) {
    this.send({ jsonrpc: '2.0', id, result });
  }

  respondWithError(id, message) {
    this.send({ jsonrpc: '2.0', id, error: { code: -32601, message } });
  }
};
