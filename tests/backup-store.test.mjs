// SPDX-License-Identifier: AGPL-3.0-or-later
// Actual backup planner and store module with synthetic host/storage fixtures.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBackup, prepareRestore } from '../sm-ru/backup.js';
import { applyRestore, BackupApplyError } from '../sm-ru/backup-store.js';

const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const SECRET = 'SYNTHETIC_KEY_SHOULD_NEVER_APPEAR_IN_ERROR';
const key = (scope, id) => 'SmartMemoryRU/2/' + JSON.stringify([scope, 'solo', 'person.png', id]);
const cacheValue = mark => JSON.stringify({ version: 3, n: 0, mark,
    options: JSON.stringify([[], false, false, false]), details: { byKey: { mapEntries: [] } },
    clothes: { people: { mapEntries: [] } }, extra: { ledger: { mapEntries: [] } } });

class Storage {
    constructor(entries = [], log = []) { this.values = new Map(entries); this.log = log; this.beforeWrite = null; }
    get length() { return this.values.size; }
    key(index) { return [...this.values.keys()][index] ?? null; }
    getItem(name) { return this.values.get(name) ?? null; }
    setItem(name, value) {
        this.log.push(['cache-set', name]);
        this.beforeWrite?.(name, value);
        this.values.set(name, String(value));
    }
    removeItem(name) {
        this.log.push(['cache-remove', name]);
        this.beforeWrite?.(name, null);
        this.values.delete(name);
    }
}

function makeHost({ parts = { settings: true, memories: true, chat: true, cache: true }, same = false, absentChat = false } = {}) {
    const log = [];
    const settings = { enabled: false, label: 'before', embedding_api_key: SECRET, ru_scene_scope: 'destination',
        characters: { 'Person': { schema_version: 9, memories: [{ id: 'm1', content: 'Исходная память.' }] } },
        group_arcs: {}, preservedFlag: 7 };
    const context = { characterId: 0, groupId: null, chatId: 'chat-a', characters: [{ avatar: 'person.png' }], groups: [],
        chat: [{ name: 'Person', mes: 'Синтетическое сообщение.', is_user: false, is_system: false }],
        chatMetadata: { otherExtension: { important: 'keep' }, smartMemory: { summary: 'before chat', summaryEnd: 0,
            sessionMemories: [{ id: 's1', content: 'Исходная сессионная память.' }] } } };
    if (absentChat) delete context.chatMetadata.smartMemory;
    const storage = new Storage([[key('destination', 'chat-a'), '  ORIGINAL_RAW_CACHE\r\n'],
        [key('other-scope', 'chat-x'), 'OTHER_USER_CACHE'], ['unrelated/extension', 'UNRELATED_BYTES']], log);
    const sourceSettings = clone(settings);
    sourceSettings.ru_scene_scope = 'source';
    if (!same) {
        sourceSettings.enabled = true; sourceSettings.label = 'imported';
        sourceSettings.characters.Person.memories = [{ id: 'm2', content: 'Восстановленная память.' }];
    }
    const sourceContext = clone(context);
    if (!same) sourceContext.chatMetadata.smartMemory = { summary: 'imported chat', summaryEnd: 0,
        sessionMemories: [{ id: 's2', content: 'Восстановленная сессионная память.' }] };
    const sourceStorage = new Storage([[key('source', 'chat-a'), cacheValue('1.2')], [key('source', 'chat-b'), cacheValue('3.4')]]);
    const defaults = { enabled: false, label: '', embedding_api_key: '', preservedFlag: 7 };
    const backup = createBackup({ settings: sourceSettings, context: sourceContext, storage: sourceStorage, defaults, parts,
        now: '2026-01-01T00:00:00.000Z' });
    const plan = prepareRestore(backup, { settings, context, storage, defaults, parts });
    const host = { settings, context, current: context, storage, log, plan,
        diskSettings: clone(settings), diskChats: new Map([[context.chatId, clone(context.chatMetadata)]]),
        counts: { settings: 0, chat: 0, verifySettings: 0, verifyChat: 0, beforeApply: 0 }, busy: false };
    host.options = { settings, storage, getContext: () => ({ ...host.current }), isBusy: () => host.busy,
        beforeApply: () => { host.counts.beforeApply++; log.push(['before-apply']); },
        saveSettings: async () => { host.counts.settings++; log.push(['save-settings']); host.diskSettings = clone(settings); },
        saveMetadata: async original => {
            host.counts.chat++; log.push(['save-chat', host.current.chatId]);
            assert.equal(original.chatMetadata, host.current.chatMetadata, 'Store tried to save a different current chat');
            host.diskChats.set(host.current.chatId, clone(host.current.chatMetadata));
        },
        verifySettings: async expected => { host.counts.verifySettings++; return equal(host.diskSettings, expected); },
        verifyChat: async (expected, original) => {
            host.counts.verifyChat++; return equal(host.diskChats.get(original.chatId)?.smartMemory, expected);
        } };
    host.before = { settings: clone(settings), metadata: clone(context.chatMetadata), storage: new Map(storage.values),
        diskSettings: clone(host.diskSettings), diskChat: clone(host.diskChats.get(context.chatId)) };
    return host;
}

function assertRestored(host, { disk = true } = {}) {
    assert.deepEqual(host.settings, host.before.settings);
    assert.deepEqual(host.context.chatMetadata, host.before.metadata);
    assert.deepEqual(host.storage.values, host.before.storage);
    if (disk) {
        assert.deepEqual(host.diskSettings, host.before.diskSettings);
        assert.deepEqual(host.diskChats.get(host.context.chatId), host.before.diskChat);
    }
}

async function failure(promise, complete) {
    let caught;
    try { await promise; } catch (error) { caught = error; }
    assert.ok(caught instanceof BackupApplyError);
    assert.equal(caught.code, 'SMART_MEMORY_BACKUP_APPLY');
    assert.equal(caught.rollbackComplete, complete);
    assert.doesNotMatch(caught.message + caught.stack + JSON.stringify(caught), new RegExp(SECRET));
    assert.equal(caught.cause, undefined);
    return caught;
}

function differentChat(host) {
    const other = { ...host.context, chatId: 'chat-other', chat: [{ name: 'Other', mes: 'Другой чат.', is_user: true }],
        chatMetadata: { smartMemory: { summary: 'OTHER_CHAT_KEEP' }, another: { keep: true } } };
    host.diskChats.set(other.chatId, clone(other.chatMetadata));
    host.current = other;
    return other;
}

function defer() {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return { promise, resolve };
}

test('Success preserves object identity, foreign metadata/namespaces and secret while persisting every changed store', async () => {
    const host = makeHost();
    const settingsReference = host.settings, metadataReference = host.context.chatMetadata;
    const otherMetadata = host.context.chatMetadata.otherExtension;
    const result = await applyRestore(host.plan, host.options);
    assert.deepEqual(result, { applied: true, changed: { settings: true, chat: true, cache: 2 } });
    assert.equal(host.settings, settingsReference); assert.equal(host.context.chatMetadata, metadataReference);
    assert.equal(host.context.chatMetadata.otherExtension, otherMetadata);
    assert.equal(host.settings.embedding_api_key, SECRET);
    assert.deepEqual(host.settings, host.plan.nextSettings);
    assert.deepEqual(host.context.chatMetadata.smartMemory, host.plan.nextChat);
    assert.equal(host.storage.getItem(key('other-scope', 'chat-x')), 'OTHER_USER_CACHE');
    assert.equal(host.storage.getItem('unrelated/extension'), 'UNRELATED_BYTES');
    assert.deepEqual(host.counts, { settings: 1, chat: 1, verifySettings: 1, verifyChat: 1, beforeApply: 1 });
    assert.equal(host.log[0][0], 'before-apply');
    assert.deepEqual(host.log.slice(1, 3).map(row => row[0]), ['cache-set', 'cache-set']);
});

test('Only selected, actually changed stores are saved; redundant import performs no mutations or persistence', async () => {
    for (const parts of [{ settings: true }, { chat: true }, { cache: true }, { memories: true }]) {
        const host = makeHost({ parts });
        await applyRestore(host.plan, host.options);
        assert.equal(host.counts.settings, parts.settings || parts.memories ? 1 : 0);
        assert.equal(host.counts.chat, parts.chat ? 1 : 0);
        assert.equal(host.log.filter(row => row[0] === 'cache-set').length, parts.cache ? 2 : 0);
    }
    const host = makeHost({ parts: { settings: true }, same: true });
    const result = await applyRestore(host.plan, { ...host.options, saveSettings: undefined, verifySettings: undefined });
    assert.deepEqual(result.changed, { settings: false, chat: false, cache: 0 });
    assert.deepEqual(host.log, []); assertRestored(host);
});

test('Busy, forged plan and stale source are rejected before cancellation, writes or saves', async () => {
    for (const kind of ['busy', 'forged', 'stale-settings', 'stale-cache', 'stale-chat']) {
        const host = makeHost();
        let plan = host.plan;
        if (kind === 'busy') host.busy = true;
        if (kind === 'forged') plan = { ...plan };
        if (kind === 'stale-settings') host.settings.label = 'USER_EDIT';
        if (kind === 'stale-cache') host.storage.values.set(key('destination', 'chat-a'), 'USER_CACHE');
        if (kind === 'stale-chat') host.context.chat.push({ mes: 'Новое сообщение.' });
        const settingsBefore = clone(host.settings), metadataBefore = clone(host.context.chatMetadata), storageBefore = new Map(host.storage.values);
        await failure(applyRestore(plan, host.options), true);
        assert.deepEqual(host.settings, settingsBefore); assert.deepEqual(host.context.chatMetadata, metadataBefore);
        assert.deepEqual(host.storage.values, storageBefore); assert.deepEqual(host.log, []);
    }
});

test('Missing verification and asynchronous beforeApply are refused without data writes', async () => {
    const missing = makeHost();
    await failure(applyRestore(missing.plan, { ...missing.options, verifySettings: undefined }), true);
    assertRestored(missing); assert.deepEqual(missing.log, []);
    const asynchronous = makeHost();
    await failure(applyRestore(asynchronous.plan, { ...asynchronous.options, beforeApply: async () => {} }), true);
    assertRestored(asynchronous); assert.deepEqual(asynchronous.log, []);
});

test('Source is validated again after synchronous cancellation', async () => {
    const host = makeHost();
    host.options.beforeApply = () => { host.settings.label = 'CONCURRENT_EDIT'; };
    await failure(applyRestore(host.plan, host.options), true);
    assert.equal(host.settings.label, 'CONCURRENT_EDIT');
    assert.deepEqual(host.storage.values, host.before.storage); assert.deepEqual(host.context.chatMetadata, host.before.metadata);
    assert.deepEqual(host.log, []);
});

test('Mid-cache quota failure restores exact original strings before settings/chat are touched', async () => {
    const host = makeHost();
    host.storage.beforeWrite = name => { if (name === key('destination', 'chat-b')) throw Error(SECRET); };
    await failure(applyRestore(host.plan, host.options), true);
    assertRestored(host); assert.equal(host.counts.settings, 0); assert.equal(host.counts.chat, 0);
    assert.equal(host.storage.getItem(key('destination', 'chat-a')), '  ORIGINAL_RAW_CACHE\r\n');
});

test('Failed cache rollback is reported as partial and never touches other namespaces', async () => {
    const host = makeHost();
    let failing = false;
    host.storage.beforeWrite = name => {
        if (name === key('destination', 'chat-b')) { failing = true; throw Error(SECRET); }
        if (failing) throw Error(SECRET);
    };
    await failure(applyRestore(host.plan, host.options), false);
    assert.equal(host.storage.getItem(key('other-scope', 'chat-x')), 'OTHER_USER_CACHE');
    assert.equal(host.storage.getItem('unrelated/extension'), 'UNRELATED_BYTES');
    assert.deepEqual(host.settings, host.before.settings); assert.deepEqual(host.context.chatMetadata, host.before.metadata);
});

test('A silent settings save failure triggers verified rollback of every touched store', async () => {
    const host = makeHost();
    let calls = 0;
    host.options.saveSettings = async () => { if (++calls > 1) host.diskSettings = clone(host.settings); };
    await failure(applyRestore(host.plan, host.options), true);
    assert.equal(calls, 2); assertRestored(host);
});

test('Metadata save rejection and silent failure both restore settings, chat and cache', async () => {
    for (const kind of ['throws', 'silent']) {
        const host = makeHost();
        let calls = 0;
        host.options.saveMetadata = async context => {
            if (++calls === 1) { if (kind === 'throws') throw Error(SECRET); return; }
            host.diskChats.set(context.chatId, clone(context.chatMetadata));
        };
        await failure(applyRestore(host.plan, host.options), true);
        assert.equal(calls, 2); assertRestored(host);
    }
});

test('Rollback persistence or verification failure is explicitly partial and sanitized', async () => {
    for (const kind of ['save', 'verify']) {
        const host = makeHost();
        let saves = 0;
        host.options.saveSettings = async () => { if (++saves === 1 || kind === 'save') throw Error(SECRET); host.diskSettings = clone(host.settings); };
        if (kind === 'verify') host.options.verifySettings = async () => false;
        await failure(applyRestore(host.plan, host.options), false);
        assertRestored(host, { disk: false });
    }
});

test('A context switch during settings save never saves the newly selected chat and reports unverified chat rollback', async () => {
    const host = makeHost(), gate = defer();
    let calls = 0;
    host.options.saveSettings = async () => { host.diskSettings = clone(host.settings); if (++calls === 1) await gate.promise; };
    const pending = applyRestore(host.plan, host.options);
    await Promise.resolve();
    const other = differentChat(host), otherBefore = clone(other.chatMetadata);
    gate.resolve();
    await failure(pending, false);
    assertRestored(host); assert.deepEqual(other.chatMetadata, otherBefore); assert.equal(host.counts.chat, 0);
});

test('External metadata autosave before the first explicit chat save cannot produce a false complete rollback', async () => {
    const host = makeHost(), gate = defer();
    let calls = 0;
    host.options.saveSettings = async () => {
        host.diskSettings = clone(host.settings);
        if (++calls === 1) {
            host.diskChats.set(host.context.chatId, clone(host.context.chatMetadata));
            await gate.promise;
        }
    };
    const pending = applyRestore(host.plan, host.options);
    await Promise.resolve();
    const other = differentChat(host), otherBefore = clone(other.chatMetadata);
    gate.resolve();
    await failure(pending, false);
    assertRestored(host, { disk: false });
    assert.deepEqual(host.diskChats.get(host.context.chatId).smartMemory, host.plan.nextChat);
    assert.deepEqual(other.chatMetadata, otherBefore); assert.equal(host.counts.chat, 0);
});

test('Switching during metadata save reports incomplete persistence rollback and preserves the other chat', async () => {
    const host = makeHost(), gate = defer();
    let started;
    const saved = new Promise(resolve => { started = resolve; });
    let calls = 0;
    host.options.saveMetadata = async context => {
        calls++; host.diskChats.set(context.chatId, clone(context.chatMetadata)); started(); await gate.promise;
    };
    const pending = applyRestore(host.plan, host.options);
    await saved;
    const other = differentChat(host), otherBefore = clone(other.chatMetadata);
    gate.resolve();
    await failure(pending, false);
    assert.equal(calls, 1); assert.deepEqual(other.chatMetadata, otherBefore);
    assertRestored(host, { disk: false });
    assert.deepEqual(host.diskChats.get(host.context.chatId).smartMemory, host.plan.nextChat);
});

test('Concurrent settings, chat and cache edits survive rollback and produce a partial result', async () => {
    for (const kind of ['settings', 'chat', 'cache']) {
        const host = makeHost(), gate = defer();
        let calls = 0;
        host.options.saveSettings = async () => { host.diskSettings = clone(host.settings); if (++calls === 1) await gate.promise; };
        const pending = applyRestore(host.plan, host.options);
        await Promise.resolve();
        if (kind === 'settings') host.settings.label = 'CONCURRENT_SETTINGS';
        if (kind === 'chat') host.context.chatMetadata.smartMemory.summary = 'CONCURRENT_CHAT';
        if (kind === 'cache') host.storage.values.set(key('destination', 'chat-a'), 'CONCURRENT_CACHE');
        gate.resolve();
        await failure(pending, false);
        if (kind === 'settings') assert.equal(host.settings.label, 'CONCURRENT_SETTINGS');
        if (kind === 'chat') assert.equal(host.context.chatMetadata.smartMemory.summary, 'CONCURRENT_CHAT');
        if (kind === 'cache') assert.equal(host.storage.getItem(key('destination', 'chat-a')), 'CONCURRENT_CACHE');
        assert.deepEqual(host.context.chatMetadata.otherExtension, host.before.metadata.otherExtension);
        assert.equal(host.storage.getItem('unrelated/extension'), 'UNRELATED_BYTES');
    }
});

test('Concurrent restore calls for the same live settings object are serialized by refusal', async () => {
    const host = makeHost(), gate = defer();
    host.options.saveSettings = async () => { host.diskSettings = clone(host.settings); await gate.promise; };
    const pending = applyRestore(host.plan, host.options);
    await Promise.resolve();
    const error = await failure(applyRestore(host.plan, host.options), true);
    assert.equal(error.reason, 'busy');
    gate.resolve(); await pending;
    assert.deepEqual(host.settings, host.plan.nextSettings);
});

test('Failed restore reinstates absence of smartMemory without replacing other metadata', async () => {
    const host = makeHost({ absentChat: true });
    let calls = 0;
    host.options.saveMetadata = async context => {
        if (++calls === 1) throw Error(SECRET);
        host.diskChats.set(context.chatId, clone(context.chatMetadata));
    };
    await failure(applyRestore(host.plan, host.options), true);
    assert.equal(Object.hasOwn(host.context.chatMetadata, 'smartMemory'), false);
    assertRestored(host);
});
