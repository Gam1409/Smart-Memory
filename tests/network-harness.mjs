// SPDX-License-Identifier: AGPL-3.0-or-later
import http from 'node:http';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import nodeFetch from 'node-fetch';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const russian = 'Марина положила рюкзак под сиденье. Лера закрыла окно.';
export const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function makeBrowserRuntime({ fetchImpl, settings = {}, csrf = 'csrf-test' } = {}) {
  const state = {
    settings: { source: 'openai_compatible', generation_budget: 500, embedding_enabled: true,
      embedding_source: 'openai_compatible', embedding_model: 'embed-ru', embedding_url: 'http://127.0.0.1:7777',
      ollama_url: 'http://127.0.0.1:7777', ollama_model: 'ollama-ru', openai_compat_url: 'http://127.0.0.1:7777/v1',
      openai_compat_model: 'llm-ru', ...settings },
    context: { chat: [], getRequestHeaders: () => ({ 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }) },
    calls: [], warnings: [], logs: [],
  };
  const browserFetch = async (url, options = {}) => {
    state.calls.push({ url: String(url), options });
    return fetchImpl(url, options);
  };
  const context = createContext({ fetch: browserFetch, TextEncoder, TextDecoder, URL, Headers, Request, Response,
    AbortController, DOMException, ReadableStream, structuredClone, setTimeout, clearTimeout,
    location: { origin: 'https://phone.example.invalid', hostname: 'phone.example.invalid' },
    SillyTavern: { getContext: () => state.context },
    console: { log: (...args) => state.logs.push(args), warn: (...args) => state.logs.push(args), error: (...args) => state.logs.push(args) },
    toastr: { warning: (...args) => state.warnings.push(args) },
  });
  const native = async () => russian;
  const stubs = {
    'script.js': { generateRaw: native, generateQuietPrompt: native, getMaxContextSize: () => 8192,
      getRequestHeaders: state.context.getRequestHeaders, saveSettingsDebounced: () => {} },
    'extensions.js': { extension_settings: { smart_memory: state.settings }, getContext: () => state.context },
    'reasoning.js': { reasoning_templates: [], parseReasoningFromString: () => null },
    'shared.js': { isWebLlmSupported: () => true, generateWebLlmChatPrompt: native,
      ConnectionManagerRequestService: { sendRequest: async () => ({ content: russian }) } },
  };
  const root = path.resolve(here, '..'), cache = new Map();
  function getModule(filename) {
    if (cache.has(filename)) return cache.get(filename);
    const stub = stubs[path.basename(filename)];
    const mod = stub
      ? new SyntheticModule(Object.keys(stub), function () { for (const [k,v] of Object.entries(stub)) this.setExport(k,v); }, { identifier: filename, context })
      : new SourceTextModule(readFileSync(filename, 'utf8'), { identifier: filename, context });
    cache.set(filename, mod);
    return mod;
  }
  const entry = new SourceTextModule("import * as generate from './generate.js'; import * as embeddings from './embeddings.js'; export {generate, embeddings};", { identifier: path.join(root, '__network__.js'), context });
  await entry.link((spec, referencing) => getModule(path.resolve(path.dirname(referencing.identifier), spec)));
  await entry.evaluate();
  state.api = { generate: entry.namespace.generate, embeddings: entry.namespace.embeddings };
  return state;
}

export async function loadRelayModule() {
  const context = createContext({ console: { warn() {}, error() {}, info() {}, log() {} }, JSON, URL, Headers,
    AbortController, setTimeout, clearTimeout, Buffer, process });
  const main = new SourceTextModule(readFileSync(path.join(here, '../server/smart-memory-ru-transport/index.mjs'), 'utf8'), { context });
  await main.link(async spec => {
    const values = spec === 'node-fetch' ? { default: nodeFetch } : await import(spec);
    return new SyntheticModule(Object.keys(values), function () { for (const [k,v] of Object.entries(values)) this.setExport(k,v); }, { context });
  });
  await main.evaluate();
  return main.namespace;
}

export async function startNetwork({ timeoutMs } = {}) {
  const net = { backendCalls: [], proxyCalls: [], enabled: true, mode: 'ok', csrf: 'csrf-test', requireSession: true,
    basicAuth: false, browserBasic: '', backendCloses: 0, rejectDirect: true, browserCalls: [],
    acceptedBackendKey: '', backendFirst: null, proxyFirst: null, firstChunk: null, includeUser: true };
  function send(res, status, value, type = 'application/json') {
    res.writeHead(status, { 'content-type': type });
    res.end(typeof value === 'string' ? value : JSON.stringify(value));
  }
  async function bodyOf(req) { let body = ''; for await (const chunk of req) body += chunk; return body ? JSON.parse(body) : null; }
  const backend = http.createServer(async (req, res) => {
    try {
      const body = await bodyOf(req);
      net.backendCalls.push({ url: req.url, method: req.method, headers: { ...req.headers }, body });
      net.backendFirst?.(); net.backendFirst = null;
      res.on('close', () => { net.backendCloses++; });
      if (net.mode === 'html') return send(res, 200, '<html>Login required SECRET-BODY</html>', 'text/html');
      if (net.mode === 'unauthorized') return send(res, 401, { error: 'SECRET-BODY invalid token' });
      if (net.mode === 'badstatus') return send(res, 503, { error: 'SECRET-BODY offline' });
      if (net.mode === 'badjson') return send(res, 200, '{invalid', 'application/json');
      if (net.mode === 'badshape') return send(res, 200, { data: 'invalid' });
      if (net.mode === 'redirect') { res.writeHead(302,{Location:net.backendUrl+'/redirect-target'});res.end();return; }
      if (net.mode === 'hold-headers') { res.on('close', () => {}); return; }
      if (net.mode === 'requires-key' && req.headers.authorization !== `Bearer ${net.acceptedBackendKey}`) return send(res, 401, { error: 'key mismatch' });
      if (req.url.startsWith('/api/tags')) return send(res, 200, { models: [{ name: 'я-модель' }, { name: 'a-model' }, { name: '' }, {}] });
      if (req.url.startsWith('/v1/embeddings')) {
        const data = body.input.map((input, index) => ({ index, embedding: [index + 1, input.length + 1, 1] }));
        return send(res, 200, { data: data.reverse() });
      }
      if (req.url.startsWith('/api/embed')) return send(res, 200, { embeddings: body.input.map((input, index) => [index + 1, input.length + 1, 1]) });
      if (req.url.startsWith('/api/chat') || req.url.startsWith('/v1/chat/completions')) {
        const ollama = req.url.startsWith('/api/chat');
        if (!body.stream) return send(res, 200, ollama ? { message: { content: russian } } : { choices: [{ message: { content: russian } }] });
        res.writeHead(200, { 'Content-Type': ollama ? 'application/x-ndjson' : 'text/event-stream' });
        const packet = text => ollama ? JSON.stringify({ message: { content: text } }) + '\n' : 'data: ' + JSON.stringify({ choices: [{ delta: { content: text } }] }) + '\r\n\r\n';
        if (net.mode === 'stream-hold') {
          res.write(packet('Марина '));
          net.firstChunk?.(); net.firstChunk = null;
          const timer = setInterval(() => { if (!res.destroyed) res.write(packet('ждёт. ')); }, 100);
          res.on('close', () => clearInterval(timer));
          return;
        }
        const bytes = Buffer.from(packet(russian));
        for (const byte of bytes) res.write(Buffer.from([byte]));
        return res.end(ollama ? '' : 'data: [DONE]\r\n\r\n');
      }
      return send(res, 404, { error: 'unknown backend path' });
    } catch (error) { send(res, 500, { error: error.message }); }
  });
  backend.listen(0, '127.0.0.1'); await once(backend, 'listening');
  net.backendUrl = `http://127.0.0.1:${backend.address().port}`;
  const relayModule = await loadRelayModule();
  const relayHandler = relayModule.createHandler({ fetchImpl: nodeFetch, ...(timeoutMs === undefined ? {} : { timeoutMs }) });
  const proxy = http.createServer(async (req, res) => {
    res.status = code => { res.statusCode = code; return res; };
    res.set = (name, value) => { res.setHeader(name, value); return res; };
    res.send = value => { res.end(value); return res; };
    res.sendStatus = code => { res.statusCode = code; res.end(String(code)); return res; };
    try {
      req.body = await bodyOf(req);
      net.proxyCalls.push({ url: req.url, headers: { ...req.headers }, method: req.method, body: req.body });
      net.proxyFirst?.(); net.proxyFirst = null;
      if (net.basicAuth && req.headers.authorization !== 'Basic c3QtdXNlcjpzdC1wYXNz') {
        res.setHeader('www-authenticate', 'Basic realm="ST test"'); return send(res, 401, 'ST authentication required', 'text/plain');
      }
      if (net.requireSession && !String(req.headers.cookie || '').includes('st-session=ok')) return send(res, 403, 'ST login required', 'text/plain');
      if (req.method !== 'GET' && req.headers['x-csrf-token'] !== net.csrf) return send(res, 403, 'CSRF token invalid', 'text/plain');
      if (req.url !== '/api/plugins/smart-memory-ru-transport/request') return send(res, 404, 'Unknown ST route', 'text/plain');
      if (!net.enabled) return send(res, 404, 'Plugin route not registered', 'text/plain');
      req.protocol = 'http'; req.get = name => req.headers[name.toLowerCase()];
      if (net.includeUser) req.user = { profile: { handle: 'test-user' }, directories: { root: '/test/user' } };
      res.json = value => { if (!res.headersSent) res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(value)); return res; };
      await relayHandler(req, res);
    } catch (error) { if (!res.headersSent) send(res, 500, 'Test proxy error', 'text/plain'); else res.end(); }
  });
  proxy.listen(0, '127.0.0.1'); await once(proxy, 'listening');
  net.stUrl = `http://127.0.0.1:${proxy.address().port}`;
  net.fetch = async (url, options = {}) => {
    net.browserCalls.push({ url: String(url), options });
    if (/^https?:/i.test(String(url)) && net.rejectDirect) throw new TypeError('Simulated phone cannot reach PC loopback directly');
    const headers = new Headers(options.headers);
    if (options.credentials !== 'omit') {
      headers.set('Cookie', 'st-session=ok');
      if (net.browserBasic && !headers.has('Authorization')) headers.set('Authorization', net.browserBasic);
    }
    headers.set('Origin', net.stUrl);
    headers.set('Referer', net.stUrl + '/');
    return fetch(new URL(url, net.stUrl), { ...options, headers });
  };
  net.runtime = options => makeBrowserRuntime({ ...options, fetchImpl: net.fetch,
    settings: { embedding_url: net.backendUrl, openai_compat_url: net.backendUrl + '/v1', ollama_url: net.backendUrl, ...options?.settings } });
  net.closeBackend = () => new Promise(resolve => backend.close(resolve));
  net.close = async () => {
    backend.closeAllConnections(); proxy.closeAllConnections();
    await Promise.all([new Promise(resolve => backend.close(resolve)), new Promise(resolve => proxy.close(resolve))]);
  };
  net.settings = { embedding_url: net.backendUrl, openai_compat_url: net.backendUrl + '/v1', ollama_url: net.backendUrl };
  return net;
}
