// SPDX-License-Identifier: AGPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { bindBackupUI, createPersistence } from '../sm-ru/backup-ui.js';
import { createBackup } from '../sm-ru/backup.js';

const html = readFileSync(new URL('../settings.html', import.meta.url), 'utf8');
const clone = value => structuredClone(value);
const defaults = { enabled: true, source: 'main', ru_scene_mode: 'off', embedding_api_key: '', openai_compat_key: '' };

function fixture(t) {
  const dom = new JSDOM(html, { url: 'http://sillytavern.test' });
  const originals = Object.fromEntries(['document', 'window', 'localStorage', 'addEventListener'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.defineProperties(globalThis, {
    document: { value: dom.window.document, configurable: true },
    window: { value: dom.window, configurable: true },
    localStorage: { value: dom.window.localStorage, configurable: true },
    addEventListener: { value: dom.window.addEventListener.bind(dom.window), configurable: true },
  });
  const oldCreate = URL.createObjectURL, oldRevoke = URL.revokeObjectURL;
  const blobs = new Map(), downloads = [];
  URL.createObjectURL = blob => { const url = `blob:test-${blobs.size}`; blobs.set(url, blob); return url; };
  URL.revokeObjectURL = url => blobs.delete(url);
  dom.window.HTMLAnchorElement.prototype.click = function () { downloads.push({ href: this.href, name: this.download }); };
  const state = {
    settings: { ...defaults, enabled: true, ru_scene_scope: 'destination', openai_compat_key: 'DESTINATION-LLM', embedding_api_key: 'DESTINATION-EMBED',
      characters: { Марина: { schema_version: 9, memories: [{ id: 'm1', content: 'Марина работает в библиотеке.', type: 'fact' }] } }, group_arcs: {} },
    context: { chatId: 'проверка-1', characterId: 0, groupId: null,
      characters: [{ name: 'Марина', avatar: 'marina.png' }], groups: [{ id: 'g1' }],
      chat: [{ name: 'Олег', is_user: true, mes: 'Я вернул книгу.' }, { name: 'Марина', mes: 'Марина поставила книгу на полку.' }],
      chatMetadata: { otherExtension: { keep: true }, smartMemory: { schema_version: 9, summary: 'Книга возвращена.', summaryEnd: 1,
        sessionMemories: [{ id: 's1', content: 'Книга на полке.', type: 'detail' }], state_ledger: { 'книга|object': { location: 'на полке' } } } },
    },
    calls: [], saves: 0, metadataSaves: 0, confirms: 0, reloads: 0, beforeApply: 0, busy: false,
    confirm: () => true, rejectSave: false,
  };
  state.savedSettings = clone(state.settings);
  state.savedChat = clone(state.context.chatMetadata.smartMemory);
  state.context.isGenerating = () => false;
  state.context.saveMetadata = async () => { state.metadataSaves++; state.savedChat = clone(state.context.chatMetadata.smartMemory); };
  const host = {
    getSettings: () => state.settings, getContext: () => state.context, defaults,
    storage: dom.window.localStorage, isBusy: () => state.busy,
    beforeApply: () => { state.beforeApply++; },
    getRequestHeaders: () => ({ 'Content-Type': 'application/json', 'X-CSRF-Token': 'csrf-test' }),
    saveSettings: async () => { state.saves++; if (!state.rejectSave) state.savedSettings = clone(state.settings); },
    confirm: async (box, options) => { state.confirms++; state.preview = box; state.confirmOptions = options; return state.confirm(box); },
    reload: () => { state.reloads++; },
    fetchImpl: async (url, options) => {
      state.calls.push({ url, options });
      assert.equal(options.credentials, 'same-origin'); assert.equal(options.headers['X-CSRF-Token'], 'csrf-test');
      if (url === '/api/settings/get') return Response.json({ settings: JSON.stringify({ extension_settings: { smart_memory: state.savedSettings }, unrelated: 'keep' }) });
      if (url === '/api/chats/get' || url === '/api/chats/group/get') return Response.json([{ chat_metadata: { smartMemory: state.savedChat } }]);
      throw new Error('Unexpected API');
    },
  };
  bindBackupUI(host);
  t.after(() => {
    dom.window.close(); URL.createObjectURL = oldCreate; URL.revokeObjectURL = oldRevoke;
    for (const [key, descriptor] of Object.entries(originals)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
    }
  });
  const el = id => dom.window.document.getElementById(id);
  const choose = (part, selected) => { const item = el('sm_ru_backup_' + part); item.checked = selected; item.dispatchEvent(new dom.window.Event('change', { bubbles: true })); };
  const file = (text, size = Buffer.byteLength(text)) => {
    Object.defineProperty(el('sm_ru_backup_file'), 'files', { configurable: true, value: [{ name: 'copy.json', size, text: async () => text }] });
    el('sm_ru_backup_file').dispatchEvent(new dom.window.Event('change'));
  };
  const backup = ({ secrets = false, foreignChat = false } = {}) => {
    const source = clone(state.settings); source.enabled = false; source.source = 'ollama';
    source.openai_compat_key = 'SOURCE-LLM'; source.embedding_api_key = 'SOURCE-EMBED';
    source.characters.Марина.memories[0].content = 'Марина вернула атлас в библиотеку.';
    const context = { ...state.context, chatMetadata: clone(state.context.chatMetadata), ...(foreignChat ? { chatId: 'другой-чат' } : {}) };
    context.chatMetadata.smartMemory.summary = 'Атлас возвращён.';
    return createBackup({ settings: source, context, defaults, storage: dom.window.localStorage, includeSecrets: secrets });
  };
  return { dom, state, host, el, choose, file, backup, downloads, blobs, status: () => el('sm_ru_backup_status').textContent };
}
async function until(predicate) {
  for (let n = 0; n < 100; n++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 5)); }
  assert.fail('UI operation did not settle');
}

test('UI exports selected settings as actual UTF-8 JSON with a mobile fallback link', async t => {
  const f = fixture(t);
  for (const part of ['memories', 'chat', 'cache']) f.choose(part, false);
  f.el('sm_ru_export').click();
  assert.equal(f.downloads.length, 1);
  const download = f.downloads[0], data = JSON.parse(await f.blobs.get(download.href).text());
  assert.match(download.name, /^Smart-Memory-Backup-.*\.json$/);
  assert.equal(data.format, 'smart-memory-ru-backup');
  assert.equal(data.settings.openai_compat_key, undefined); assert.equal(data.settings.embedding_api_key, undefined);
  assert.equal(data.memories, undefined); assert.equal(data.chat, undefined);
  assert.ok(f.el('sm_ru_backup_status').querySelector('a[download]'));
  assert.equal(f.state.saves, 0); assert.equal(f.state.calls.length, 0);
});

test('UI full export retains Russian memory and chat; keys require explicit selection', async t => {
  const f = fixture(t); f.choose('keys', true);
  f.el('sm_ru_export').click();
  const data = JSON.parse(await f.blobs.get(f.downloads[0].href).text());
  assert.equal(data.settings.openai_compat_key, 'DESTINATION-LLM');
  assert.equal(data.memories.characters.Марина.memories[0].content, 'Марина работает в библиотеке.');
  assert.equal(data.chat.metadata.summary, 'Книга возвращена.');
  assert.equal(data.localCache.length, 0);
  f.choose('settings', false);
  assert.equal(f.el('sm_ru_backup_keys').disabled, true); assert.equal(f.el('sm_ru_backup_keys').checked, false);
});

test('UI busy guard refuses export without touching storage or invoking a dialog', async t => {
  const f = fixture(t); f.state.busy = true;
  f.el('sm_ru_export').click(); f.el('sm_ru_import').click();
  assert.equal(f.downloads.length, 0); assert.equal(f.state.confirms, 0);
  assert.match(f.status(), /Дождись завершения/);
});

test('UI import confirms exact parts, saves and reads back before reload', async t => {
  const f = fixture(t); const originalSettings = f.state.settings, outer = f.state.context.chatMetadata.otherExtension;
  f.file(JSON.stringify(f.backup()));
  await until(() => f.state.reloads === 1);
  assert.equal(f.state.settings, originalSettings);
  assert.equal(f.state.settings.enabled, false); assert.equal(f.state.settings.openai_compat_key, 'DESTINATION-LLM');
  assert.equal(f.state.context.chatMetadata.smartMemory.summary, 'Атлас возвращён.');
  assert.equal(f.state.context.chatMetadata.otherExtension, outer);
  assert.equal(f.state.saves, 1); assert.equal(f.state.metadataSaves, 1); assert.equal(f.state.confirms, 1);
  assert.deepEqual(f.state.calls.map(x => x.url).sort(), ['/api/chats/get', '/api/settings/get']);
  assert.match(f.state.confirmOptions.okButton, /перезагрузить/);
});

test('UI import with secrets in a file preserves local keys unless separately selected', async t => {
  const f = fixture(t);
  f.state.confirm = box => { assert.equal(box.querySelector('[data-part="secrets"]').checked, false); return true; };
  f.file(JSON.stringify(f.backup({ secrets: true })));
  await until(() => f.state.reloads === 1);
  assert.equal(f.state.settings.openai_compat_key, 'DESTINATION-LLM');
  assert.equal(f.state.settings.embedding_api_key, 'DESTINATION-EMBED');
});

test('UI explicitly selected key restoration and settings-only import', async t => {
  const f = fixture(t), beforeChat = clone(f.state.context.chatMetadata);
  f.state.confirm = box => {
    for (const part of ['memories', 'chat', 'cache']) box.querySelector(`[data-part="${part}"]`).checked = false;
    const keys = box.querySelector('[data-part="secrets"]'); keys.checked = true;
    keys.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
    return true;
  };
  f.file(JSON.stringify(f.backup({ secrets: true })));
  await until(() => f.state.reloads === 1);
  assert.equal(f.state.settings.openai_compat_key, 'SOURCE-LLM');
  assert.equal(f.state.settings.embedding_api_key, 'SOURCE-EMBED');
  assert.deepEqual(f.state.context.chatMetadata, beforeChat); assert.equal(f.state.metadataSaves, 0);
});

test('UI incompatible chat is disabled while compatible settings remain importable', async t => {
  const f = fixture(t), beforeChat = clone(f.state.context.chatMetadata);
  f.state.confirm = box => { const check = box.querySelector('[data-part="chat"]'); assert.equal(check.disabled, true); assert.equal(check.checked, false); return true; };
  f.file(JSON.stringify(f.backup({ foreignChat: true })));
  await until(() => f.state.reloads === 1);
  assert.deepEqual(f.state.context.chatMetadata, beforeChat); assert.equal(f.state.metadataSaves, 0);
  assert.equal(f.state.settings.source, 'ollama');
});

test('UI cancel leaves settings, metadata and local storage untouched', async t => {
  const f = fixture(t), before = JSON.stringify([f.state.settings, f.state.context.chatMetadata]);
  f.state.confirm = () => false; f.file(JSON.stringify(f.backup()));
  await until(() => f.status() === 'Импорт отменён.');
  assert.equal(JSON.stringify([f.state.settings, f.state.context.chatMetadata]), before);
  assert.equal(f.state.beforeApply, 0); assert.equal(f.state.calls.length, 0); assert.equal(f.state.reloads, 0);
});

test('UI invalid JSON and oversize files never expose file contents or call persistence', async t => {
  const f = fixture(t); f.file('{ SECRET-PAYLOAD broken');
  await until(() => f.status().includes('JSON'));
  assert.doesNotMatch(f.status(), /SECRET-PAYLOAD/); assert.equal(f.state.confirms, 0);
  f.file('{}', 33 * 1024 * 1024);
  await until(() => f.status().includes('32 МиБ'));
  assert.equal(f.state.calls.length, 0);
});

test('UI chat switch during confirmation rejects the stale plan', async t => {
  const f = fixture(t), before = clone(f.state.settings);
  f.state.confirm = () => { f.state.context = { ...f.state.context, chatId: 'новый-чат', chatMetadata: { smartMemory: { summary: 'Новый чат.' } } }; return true; };
  f.file(JSON.stringify(f.backup()));
  await until(() => /изменил|изменён|изменен|предпросмотр/.test(f.status()));
  assert.deepEqual(f.state.settings, before); assert.equal(f.state.reloads, 0); assert.equal(f.state.calls.length, 0);
  assert.equal(f.state.context.chatMetadata.smartMemory.summary, 'Новый чат.');
});

test('UI silent save failure does not show success or reload, and preserves old values', async t => {
  const f = fixture(t), before = clone(f.state.settings);
  f.state.rejectSave = true; f.file(JSON.stringify(f.backup()));
  await until(() => f.state.calls.length > 0 && !f.el('sm_ru_import').disabled);
  assert.equal(f.state.reloads, 0); assert.deepEqual(f.state.settings, before);
  assert.doesNotMatch(f.status(), /^Импорт сохранён/);
});

test('UI hostile chat names are displayed as text, never markup', async t => {
  const f = fixture(t); f.state.context.chatId = '<img src=x onerror=alert(1)>';
  f.state.confirm = box => { assert.equal(box.querySelector('img'), null); assert.match(box.textContent, /<img src=x/); return false; };
  f.file(JSON.stringify(f.backup()));
  await until(() => f.status() === 'Импорт отменён.');
  assert.equal(f.state.calls.length, 0);
});

test('UI binding is idempotent and repeated selection of one file works after cancel', async t => {
  const f = fixture(t); bindBackupUI(f.host); f.state.confirm = () => false;
  const text = JSON.stringify(f.backup());
  f.file(text); await until(() => f.state.confirms === 1 && f.status() === 'Импорт отменён.');
  f.file(text); await until(() => f.state.confirms === 2);
  assert.equal(f.state.confirms, 2);
});

test('persistence reads grouped chat by chat ID and detects mismatched metadata', async () => {
  const calls = [];
  const persist = createPersistence({ getRequestHeaders: () => ({ 'Content-Type': 'application/json' }), fetchImpl: async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) });
    return Response.json([{ chat_metadata: { smartMemory: { summary: 'Группа пришла в музей.' } } }]);
  } });
  const ctx = { chatId: 'групповой-чат', groupId: 'group-1' };
  assert.equal(await persist.verifyChat({ summary: 'Группа пришла в музей.' }, ctx), true);
  assert.deepEqual(calls[0], { url: '/api/chats/group/get', body: { id: 'групповой-чат' } });
  await assert.rejects(() => persist.verifyChat({ summary: 'Неверный результат.' }, ctx));
});

test('Backup status changes from success to error to neutral cancellation', async t => {
  const f = fixture(t);
  const el = f.el('sm_ru_backup_status');
  f.el('sm_ru_export').click();
  assert.equal(el.dataset.smResult, 'success');
  f.file('invalid');
  await until(() => el.dataset.smResult === 'error');
  f.state.confirm = () => false;
  f.file(JSON.stringify(f.backup()));
  await until(() => f.status() === 'Импорт отменён.');
  assert.equal(el.dataset.smResult, undefined);
});
