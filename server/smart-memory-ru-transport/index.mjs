// SPDX-License-Identifier: AGPL-3.0-or-later
// Smart Memory RU 0.2.2: authenticated, same-origin transport for model APIs.
import fetch from 'node-fetch';
import { pipeline } from 'node:stream/promises';

export const info = {
    id: 'smart-memory-ru-transport',
    name: 'Smart Memory RU Transport 0.2.2',
    description: 'Routes Smart Memory model requests through the SillyTavern server.',
};

const MAX_BODY_BYTES = 8 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 10 * 60 * 1000;
const ROUTES = Object.freeze({
    'embeddings-openai': { path: '/v1/embeddings', fields: ['model', 'input', 'encoding_format', 'dimensions'] },
    'embeddings-ollama': { path: '/api/embed', fields: ['model', 'input', 'keep_alive', 'truncate', 'options'] },
    'models-ollama': { path: '/api/tags', method: 'GET', fields: [] },
    'chat-openai': { path: '/v1/chat/completions', fields: ['model', 'messages', 'max_tokens', 'stream'] },
    'chat-ollama': { path: '/api/chat', fields: ['model', 'messages', 'stream', 'options', 'keep_alive'] },
});

class RequestError extends Error {
    constructor(code = 'INVALID_REQUEST', status = 400) {
        super(code);
        this.code = code;
        this.status = status;
    }
}

function isObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Fixed model endpoints only. No caller-supplied HTTP headers or arbitrary method. */
export function parseRequest(input) {
    if (!isObject(input) || !Object.hasOwn(ROUTES, input.kind)) throw new RequestError();
    const route = ROUTES[input.kind];
    if (typeof input.baseUrl !== 'string' || input.baseUrl.length > 2048) throw new RequestError();
    let url;
    try { url = new URL(input.baseUrl.trim()); } catch { throw new RequestError(); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
        throw new RequestError('FORBIDDEN_TARGET');
    }
    let basePath = url.pathname.replace(/\/+$/, '');
    if (input.kind.endsWith('-openai')) basePath = basePath.replace(/\/v1$/, '');
    url.pathname = basePath + route.path;

    const apiKey = input.apiKey ?? '';
    if (typeof apiKey !== 'string' || apiKey.length > 8192 || /[^\x20-\x7e]/.test(apiKey)) throw new RequestError();
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream, application/x-ndjson' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const method = route.method ?? 'POST';
    let body;
    if (method === 'GET') {
        if (input.payload !== undefined && input.payload !== null &&
            (!isObject(input.payload) || Object.keys(input.payload).length)) throw new RequestError();
    } else {
        if (!isObject(input.payload) || Object.keys(input.payload).some(key => !route.fields.includes(key))) {
            throw new RequestError();
        }
        const payload = input.payload;
        if (input.kind.startsWith('embeddings-')) {
            const values = typeof payload.input === 'string' ? [payload.input] : payload.input;
            if (!Array.isArray(values) || !values.length || values.length > 4096 ||
                values.some(text => typeof text !== 'string')) throw new RequestError();
        } else if (!Array.isArray(payload.messages) || !payload.messages.length ||
            payload.messages.some(message => !isObject(message))) {
            throw new RequestError();
        }
        if (payload.model !== undefined && typeof payload.model !== 'string') throw new RequestError();
        if (payload.stream !== undefined && typeof payload.stream !== 'boolean') throw new RequestError();
        body = JSON.stringify(payload);
        if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) throw new RequestError('INVALID_REQUEST', 413);
    }
    return { url: url.href, method, headers, body };
}

function sendError(response, status, code) {
    response.set('Cache-Control', 'no-store');
    return response.status(status).json({ error: { code } });
}

/**
 * SillyTavern supplies authentication, the user object and CSRF middleware.
 * fetchImpl defaults to ST's node-fetch dependency and uses its normal network policy.
 * Incoming cookies/HTTP Basic credentials/CSRF are NEVER copied to the model API.
 */
export function createHandler({ fetchImpl = fetch, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
    const active = new Set();
    const handler = async (request, response) => {
        if (!request.user?.profile?.handle || !request.user?.directories?.root) {
            return sendError(response, 403, 'AUTH_REQUIRED');
        }
        let target;
        try { target = parseRequest(request.body); }
        catch (error) { return sendError(response, error.status ?? 400, error.code ?? 'INVALID_REQUEST'); }

        const controller = new AbortController();
        active.add(controller);
        let timedOut = false;
        const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
        timeout.unref?.();
        const onClose = () => { if (!response.writableEnded) controller.abort(); };
        const onAbort = () => controller.abort();
        response.once('close', onClose);
        request.once('aborted', onAbort);
        let upstream;
        try {
            upstream = await fetchImpl(target.url, {
                method: target.method,
                headers: target.headers,
                body: target.body,
                redirect: 'error',
                signal: controller.signal,
            });
            if (response.destroyed) return;
            response.set('Cache-Control', 'no-store');
            response.set('X-Smart-Memory-Upstream-Status', String(upstream.status));
            if (!upstream.ok) {
                upstream.body?.destroy?.();
                return sendError(response, 502, 'UPSTREAM_ERROR');
            }
            const type = upstream.headers.get('content-type') ?? 'application/json';
            if (/\btext\/html\b/i.test(type)) {
                upstream.body?.destroy?.();
                return sendError(response, 502, 'INVALID_RESPONSE');
            }
            response.status(200);
            response.set('Content-Type', type);
            // Cookies, WWW-Authenticate, Location and provider headers are not forwarded.
            if (!upstream.body) return response.end();
            await pipeline(upstream.body, response);
        } catch {
            // Do not log request content, API keys, URLs or upstream error bodies.
            if (response.destroyed) return;
            if (response.headersSent) return response.destroy();
            response.removeHeader?.('X-Smart-Memory-Upstream-Status');
            return sendError(response, timedOut ? 504 : 502, timedOut ? 'TIMEOUT' : 'UPSTREAM_UNREACHABLE');
        } finally {
            clearTimeout(timeout);
            response.off('close', onClose);
            request.off('aborted', onAbort);
            active.delete(controller);
            // A disconnected client must not keep a streamed generation alive.
            if (response.destroyed && !response.writableEnded) {
                controller.abort();
                upstream?.body?.destroy?.();
            }
        }
    };
    handler.abortAll = () => { for (const controller of active) controller.abort(); };
    return handler;
}

let installedHandler;
export async function init(router) {
    installedHandler = createHandler();
    router.post('/request', installedHandler);
}

export async function exit() {
    installedHandler?.abortAll();
}
