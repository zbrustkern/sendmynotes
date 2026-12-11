// Preload with NODE_OPTIONS=--require to deny SDK transports, not just fetch.
// Local emulator/test endpoints remain available on loopback.
const net = require('node:net');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const https = require('node:https');
const tls = require('node:tls');

function hostOf(input) {
  if (typeof input === 'string') {
    try { return new URL(input).hostname; } catch { return input; }
  }
  if (input && typeof input === 'object') {
    return input.hostname || input.host || input.servername || '';
  }
  return '';
}
function allowed(input) {
  const host = String(hostOf(input)).replace(/^\[|\]$/g, '').toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.localhost');
}
function denied(input, method) {
  const error = new Error(`[network-guard] blocked ${method} to ${hostOf(input) || 'unknown host'}`);
  error.code = 'EXTERNAL_NETWORK_DENIED';
  return error;
}
for (const mod of [http, https]) {
  for (const method of ['request', 'get']) {
    const original = mod[method];
    mod[method] = function guarded(input, ...args) {
      if (!allowed(input)) throw denied(input, `${mod === https ? 'https' : 'http'}.${method}`);
      return original.call(this, input, ...args);
    };
  }
}
for (const mod of [net, tls]) {
  const original = mod.connect;
  mod.connect = function guarded(options, ...args) {
    const target = typeof options === 'number' && typeof args[0] === 'string' ? { host: args[0] } : options;
    if (!allowed(target)) throw denied(target, `${mod === tls ? 'tls' : 'net'}.connect`);
    return original.call(this, options, ...args);
  };
}

// Undici/native fetch and SDK socket creation can bypass module-level connect.
const originalFetch = globalThis.fetch;
if (originalFetch) globalThis.fetch = async function guardedFetch(input, init) {
  const target = typeof input === 'string' || input instanceof URL ? String(input) : input.url;
  if (!allowed(target)) throw denied(target, 'fetch');
  return originalFetch.call(this, input, init);
};
const socketConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function guardedSocket(...args) {
  const normalized = Array.isArray(args[0]) ? args[0] : args;
  const target = typeof normalized[0] === 'number' ? {host: typeof normalized[1] === 'string' ? normalized[1] : 'localhost'} : normalized[0];
  // The tsx CLI communicates with its child over a local, per-user IPC socket.
  const socketPath = typeof target === 'string' ? target : target?.path;
  if (typeof socketPath === 'string' && !target?.port && typeof process.getuid === 'function' &&
      path.dirname(socketPath) === path.join(os.tmpdir(), 'tsx-' + process.getuid()) &&
      /^\d+\.pipe$/.test(path.basename(socketPath))) return socketConnect.apply(this, args);
  if (!allowed(target)) throw denied(target, 'socket.connect');
  return socketConnect.apply(this, args);
};
