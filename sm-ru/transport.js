// SPDX-License-Identifier: AGPL-3.0-or-later
// RU Scene 0.2.2. All external API requests originate on the SillyTavern server.
import { getRequestHeaders } from '../../../../../script.js';

const endpoint = '/api/plugins/smart-memory-ru-transport/request';
const kinds = new Set(['embeddings-openai', 'embeddings-ollama', 'models-ollama', 'chat-openai', 'chat-ollama']);
const codes = new Set(['UPSTREAM_UNREACHABLE', 'INVALID_REQUEST', 'FORBIDDEN_TARGET', 'UPSTREAM_ERROR', 'TIMEOUT', 'AUTH_REQUIRED', 'INVALID_RESPONSE']);

export class SmartMemoryTransportError extends Error {
  constructor(message, { code = 'TRANSPORT_ERROR', status = 0, upstreamStatus = 0, retryable = false } = {}) {
    super(message);
    this.name = 'SmartMemoryTransportError';
    this.code = code;
    this.status = status;
    this.upstreamStatus = upstreamStatus;
    this.retryable = retryable;
  }
}

/** Only locally-authored messages are safe for the UI: backend error bodies can contain secrets. */
export function transportErrorMessage(error, fallback = 'Не удалось получить корректный ответ от сервера модели.') {
  return error instanceof SmartMemoryTransportError ? error.message : fallback;
}

function badRequest(message) {
  return new SmartMemoryTransportError(message, { code: 'INVALID_REQUEST' });
}

function validate(kind, baseUrl, apiKey) {
  if (!kinds.has(kind)) throw badRequest('Неизвестный тип запроса Smart Memory.');
  let url;
  try { url = new URL(String(baseUrl ?? '').trim()); } catch {
    throw badRequest('Укажи полный адрес API, доступный серверу SillyTavern: http:// или https://.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw badRequest('Адрес API должен быть http:// или https:// без логина, пароля, параметров запроса и #фрагмента. Ключ указывается отдельно.');
  }
  if (typeof apiKey !== 'string' || /[\r\n]/u.test(apiKey)) throw badRequest('API-ключ содержит недопустимые символы.');
  return url.href.replace(/\/$/u, '');
}

async function errorCode(response) {
  try {
    let data;
    if (response.body?.getReader) {
      const reader = response.body.getReader(), decoder = new TextDecoder();
      let text = '', size = 0;
      try {
        while (size < 4096) {
          const { done, value } = await reader.read();
          if (done) break;
          const limited = value.subarray(0, 4096 - size);
          size += limited.length;
          text += decoder.decode(limited, { stream: true });
        }
        text += decoder.decode();
      } finally {
        // A reverse proxy can return an arbitrarily large error page. Do not retain it.
        void reader.cancel().catch(() => {});
      }
      data = JSON.parse(text);
    } else if (typeof response.json === 'function') {
      data = await response.json();
    }
    const code = data?.error?.code ?? data?.code;
    return codes.has(code) ? code : '';
  } catch { return ''; }
}

async function responseError(response) {
  const status = Number(response.status) || 0;
  const rawUpstream = response.headers?.get?.('X-Smart-Memory-Upstream-Status');
  const parsedUpstream = Number(rawUpstream);
  const upstreamStatus = Number.isInteger(parsedUpstream) && parsedUpstream >= 100 && parsedUpstream <= 599 ? parsedUpstream : 0;
  const serverCode = await errorCode(response);
  let code = serverCode || 'HTTP_ERROR', message, retryable = false;
  if (serverCode === 'INVALID_RESPONSE') {
    message = 'Сервер модели вернул неподходящий формат ответа. Проверь адрес API и выбранный источник.';
  } else if (serverCode === 'AUTH_REQUIRED') {
    message = 'Серверный модуль требует входа в аккаунт SillyTavern. Войди и обнови страницу.';
  } else if (serverCode === 'FORBIDDEN_TARGET') {
    message = 'Серверный модуль отклонил формат адреса API. Используй http:// или https:// без логина, пароля, параметров запроса и #фрагмента.';
  } else if (serverCode === 'INVALID_REQUEST') {
    message = 'Серверный модуль отклонил параметры. Проверь источник и адрес API; версии клиентского и серверного модуля должны совпадать.';
  } else if (upstreamStatus) {
    if ([401, 403].includes(upstreamStatus)) {
      message = `Сервер модели отклонил доступ (HTTP ${upstreamStatus}). Проверь API-ключ и права доступа.`;
    } else if (upstreamStatus === 404) {
      message = 'Сервер модели вернул HTTP 404. Проверь адрес API, выбранный источник и имя модели.';
    } else if (upstreamStatus === 429) {
      message = 'Сервер модели ограничил число запросов (HTTP 429). Повтори попытку позже.';
      retryable = true;
    } else if (upstreamStatus >= 500) {
      message = `Ошибка сервера модели (HTTP ${upstreamStatus}). Проверь состояние модели и SSH-туннеля на ПК.`;
      retryable = true;
    } else {
      message = `Сервер модели вернул HTTP ${upstreamStatus}. Проверь адрес API, имя модели и параметры запроса.`;
    }
  } else if (status === 404) {
    code = 'RELAY_MISSING';
    message = 'Серверный модуль Smart Memory не загружен. Установи модуль из патча, включи enableServerPlugins и перезапусти SillyTavern.';
  } else if (status === 401) {
    code = 'ST_AUTH';
    message = 'SillyTavern отклонил запрос (HTTP 401). Войди в свой аккаунт и обнови страницу.';
  } else if (status === 403) {
    code = 'ST_FORBIDDEN';
    message = 'SillyTavern отклонил запрос (HTTP 403). Обнови страницу для восстановления сеанса/CSRF и проверь доступ к серверу.';
  } else if (serverCode === 'TIMEOUT' || status === 504) {
    message = 'Сервер модели не ответил вовремя. Проверь SSH-туннель и загрузку модели на сервере.';
    retryable = true;
  } else if (serverCode === 'UPSTREAM_UNREACHABLE' || status >= 500) {
    message = `SillyTavern не смог получить ответ от модели${status ? ` (HTTP ${status})` : ''}. Проверь SSH-туннель и адрес API со стороны ПК.`;
    retryable = true;
  } else {
    message = `Серверный запрос Smart Memory отклонён${status ? ` (HTTP ${status})` : ''}. Проверь настройки подключения.`;
  }
  return new SmartMemoryTransportError(message, { code, status, upstreamStatus, retryable });
}

/**
 * Sends a narrowly-scoped request to the server plugin. Backend credentials go
 * in JSON, never in the browser's Authorization header used to access ST.
 * Successful JSON/SSE/NDJSON responses are returned unchanged for existing parsers.
 */
export async function fetchViaServer(kind, baseUrl, { apiKey = '', payload, signal } = {}) {
  const url = validate(kind, baseUrl, apiKey);
  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: getRequestHeaders(),
      credentials: 'same-origin',
      mode: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      body: JSON.stringify({ kind, baseUrl: url, apiKey, ...(payload === undefined ? {} : { payload }) }),
      signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new SmartMemoryTransportError('Не удалось связаться с сервером SillyTavern. Проверь соединение и обнови страницу.', { code: 'ST_UNREACHABLE', retryable: true });
  }
  if (!response.ok) throw await responseError(response);
  return response;
}
