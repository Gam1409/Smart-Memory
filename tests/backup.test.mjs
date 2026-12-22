// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { webcrypto } from 'node:crypto';
import { makeRuntime } from './runtime-harness.mjs';
import { BackupError, createBackup, parseBackup, prepareRestore, validatePlan } from '../sm-ru/backup.js';
import { memoryKey, syncLocal } from '../sm-ru/memory.js';

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const NOW = '2026-01-02T03:04:05.000Z';
const PREFIX = 'SmartMemoryRU/2/';
const defaults = {
    enabled: true, settings_mode: 'simple', source: 'main', generation_budget: 8192,
    longterm_inject_budget: 500, connection_profile_id: null, compaction_template: 'Сводка:\n{{summary}}',
    ru_scene_mode: 'off', ru_scene_names: '', ru_scene_budget: 320, ru_scene_scope: '',
    openai_compat_url: '', openai_compat_key: '', embedding_url: '', embedding_source: 'ollama', embedding_api_key: '', characters: {},
};
const clone = value => structuredClone(value);
const key = (scope, owner = 'Лада.png', id = 'Библиотека', kind = 'solo') => PREFIX + JSON.stringify([scope, kind, owner, id]);

class Storage {
    constructor(entries = []) { this.data = new Map(entries); this.reads = []; this.writes = 0; }
    get length() { return this.data.size; }
    key(i) { return [...this.data.keys()][i] ?? null; }
    getItem(k) { this.reads.push(k); return this.data.get(k) ?? null; }
    setItem(k, v) { this.writes++; this.data.set(k, String(v)); }
    removeItem(k) { this.writes++; this.data.delete(k); }
}

function emptyCache() {
    return JSON.stringify({ version: 3, n: 0, mark: '5381.17041', options: '[[],true,true,true]',
        details: { byKey: { mapEntries: [] } }, clothes: { people: { mapEntries: [] } }, extra: { ledger: { mapEntries: [] } } });
}

function fixture() {
    const settings = { ...clone(defaults), ru_scene_mode: 'local', ru_scene_names: 'Лада, Олег',
        openai_compat_url: 'https://memory.example.invalid/v1', embedding_url: 'https://vectors.example.invalid/v1', embedding_source: 'openai_compatible',
        ru_scene_scope: 'исходный-профиль', openai_compat_key: 'НЕСЕКРЕТНЫЙ-ТЕСТ-КЛЮЧ-ОДИН',
        embedding_api_key: 'НЕСЕКРЕТНЫЙ-ТЕСТ-КЛЮЧ-ДВА', connection_profile_id: 'профиль-модели',
        future_option: { note: 'Неизвестная совместимая настройка', list: [1, null, true, 'чай'] },
        characters: {
            Лада: {
                schema_version: 9, lastUpdated: 123,
                memories: [
                    { id: 'память-1', type: 'fact', content: 'Лада любит зелёный чай.', entities: ['сущность-1'], supersedes: ['память-старая'], ts: 12 },
                    { id: 'память-старая', type: 'fact', content: 'Лада заказывала чёрный чай.', superseded_by: 'память-1', valid_to: 12, ts: 10 },
                ],
                entities: [{ id: 'сущность-1', name: 'Лада', aliases: ['Ладушка'], memory_ids: ['память-1', 'память-старая'] }],
                canon: { text: 'Лада работает в библиотеке.', ts: 11 },
                persistent_arcs: [{ content: 'Подготовить книжную выставку.', persistent: true, ts: 10 }],
                relationship_history: { 'Лада→Олег': { descriptors: [{ word: 'дружба', magnitude: 'medium' }], updatedAt: 12 } },
                epistemic_knowledge: [{ id: 'знание-1', type: 'knows', subject: 'Лада', target: null, content: 'Лада знает расписание библиотеки.' }],
                future_field: { label: 'Сохраняется целиком' },
            },
        },
        group_arcs: { '7': [{ content: 'Выбрать книги для выставки.', persistent: true }], '8': [{ content: 'Уточнить расписание.', persistent: true }] },
    };
    const context = {
        chatId: 'Библиотека', characterId: 0, groupId: null,
        characters: [{ name: 'Лада', avatar: 'Лада.png', description: 'КАРТОЧКА-НЕ-ДОЛЖНА-ПОПАСТЬ-В-ФАЙЛ' }],
        groups: [{ id: 7 }, { id: 9 }],
        chat: [
            { name: 'Олег', is_user: true, is_system: false, mes: 'Лада вошла в библиотеку.' },
            { name: 'Лада', is_user: false, is_system: false, mes: 'Лада положила книгу на стол.' },
        ],
        chatMetadata: { otherExtension: { keep: true }, smartMemory: {
            schema_version: 9, summary: 'Лада и Олег готовят выставку.', summaryEnd: 2, summaryUpdated: 14,
            sessionMemories: [{ id: 'сеанс-1', type: 'detail', content: 'Книга лежит на столе.', entities: ['книга-1'] }],
            sessionEntities: [{ id: 'книга-1', name: 'Книга', memory_ids: ['сеанс-1'], aliases: [] }],
            sceneHistory: [{ summary: 'Встреча в библиотеке.', timestamp: 13 }],
            storyArcs: [{ content: 'Подготовить выставку.', persistent: true }],
            arcSummaries: [{ summary: 'Книги выбраны.', resolvedAt: 14 }],
            profiles: { Лада: { character_state: 'Готовит выставку.', ts: 14 } },
            state_ledger: { 'лада|character': { _name: 'Лада', location: 'библиотека' } },
            pendingRepair: 'Книга находится на столе.', freshStart: false, lastActive: 15,
            lastExtractCutoff: 2, lastInjectionRefresh: 2, epistemicBudgetOverride: 250,
            future_chat_field: ['Сохраняется', { value: 1 }],
        } },
    };
    const storage = new Storage([
        [key(settings.ru_scene_scope), emptyCache()],
        [key(settings.ru_scene_scope, 5, 'Другой чат'), emptyCache()],
        [key('чужой-профиль'), 'ЧУЖОЕ-ЗНАЧЕНИЕ-НЕ-ЧИТАТЬ'],
        ['other-app', 'ДРУГОЕ-ПРИЛОЖЕНИЕ-НЕ-ЧИТАТЬ'],
    ]);
    return { settings, context, storage, defaults, now: NOW };
}

function destination() {
    const result = fixture();
    result.settings.ru_scene_scope = 'профиль-назначения';
    result.settings.openai_compat_key = 'ЛОКАЛЬНЫЙ-ТЕСТ-КЛЮЧ-ОДИН';
    result.settings.embedding_api_key = 'ЛОКАЛЬНЫЙ-ТЕСТ-КЛЮЧ-ДВА';
    result.settings.characters = {
        Лада: { schema_version: 9, memories: [{ id: 'удаляемая', type: 'fact', content: 'Старая запись назначения.' }], oldOnly: true },
        Ирина: { memories: [{ id: 'сохраняемая', type: 'fact', content: 'Ирина рисует открытки.' }] },
    };
    result.settings.group_arcs = { '7': [{ content: 'Старая арка.' }], '9': [{ content: 'Сохранить отдельную группу.' }] };
    result.storage = new Storage([[key('профиль-назначения'), emptyCache()], [key('соседний-профиль'), 'не читать']]);
    return result;
}

const backupError = action => assert.throws(action, error => error instanceof BackupError && error.code === 'SMART_MEMORY_BACKUP');
const read = backup => parseBackup(JSON.stringify(backup), { defaults });

test('roundtrip preserves Russian memory, graph IDs, retired entries and unknown compatible data', () => {
    const source = fixture();
    const original = JSON.stringify(source.settings);
    const backup = read(createBackup(source));
    assert.deepEqual(backup.memories.characters, source.settings.characters);
    assert.deepEqual(backup.chat.metadata, source.context.chatMetadata.smartMemory);
    assert.deepEqual(backup.settings.future_option, source.settings.future_option);
    assert.equal(backup.createdAt, NOW);
    assert.equal(backup.schemaVersion, 9);
    assert.equal(backup.formatVersion, 1);
    assert.equal(JSON.stringify(source.settings), original);
    assert.equal(source.storage.writes, 0);
    const text = JSON.stringify(backup);
    assert.ok(!text.includes('НЕСЕКРЕТНЫЙ-ТЕСТ-КЛЮЧ'));
    assert.ok(!text.includes('КАРТОЧКА-НЕ-ДОЛЖНА'));
    assert.ok(!text.includes('Лада вошла в библиотеку.'));
    assert.ok(!text.includes('Лада положила книгу на стол.'));
    assert.ok(!text.includes('otherExtension'));
});

test('export reads only values in the active scope, including numeric owner fallback', () => {
    const source = fixture();
    const backup = createBackup(source);
    assert.equal(backup.localCache.length, 2);
    assert.deepEqual(source.storage.reads.sort(), [key(source.settings.ru_scene_scope), key(source.settings.ru_scene_scope, 5, 'Другой чат')].sort());
    assert.equal(JSON.parse(backup.localCache[1].key.slice(PREFIX.length))[2], 5);
});

test('partial export leaves excluded memory, chat, credentials and storage untouched', () => {
    const settings = { enabled: false, custom: 'Пример' };
    for (const name of ['characters', 'group_arcs', 'ru_scene_scope', 'openai_compat_key', 'embedding_api_key']) {
        Object.defineProperty(settings, name, { enumerable: true, get() { throw new Error('Excluded getter called'); } });
    }
    const context = new Proxy({}, { get() { throw new Error('Excluded context read'); } });
    const storage = new Proxy({}, { get() { throw new Error('Excluded storage read'); } });
    const backup = createBackup({ settings, context, storage, defaults, parts: { settings: true }, now: NOW });
    assert.deepEqual(backup.settings, { enabled: false, custom: 'Пример' });
    assert.equal(backup.sourceScope, '');
    for (const section of ['memories', 'chat', 'localCache']) assert.equal(Object.hasOwn(backup, section), false);
});

test('partial export/import modes have independent presence and require a selected section', () => {
    for (const part of ['settings', 'memories', 'chat', 'cache']) {
        const source = fixture();
        const backup = createBackup({ ...source, parts: { [part]: true } });
        const fileKey = part === 'cache' ? 'localCache' : part;
        assert.ok(Object.hasOwn(backup, fileKey));
        const target = destination();
        const plan = prepareRestore(backup, { ...target, parts: { [part]: true } });
        assert.deepEqual(plan.parts, Object.fromEntries(['settings', 'memories', 'chat', 'cache'].map(p => [p, p === part])));
        if (part !== 'chat') assert.equal(plan.nextChat, undefined);
        if (part !== 'memories') assert.deepEqual(plan.nextSettings.characters, target.settings.characters);
        if (part !== 'cache') assert.deepEqual(plan.storageWrites, []);
        assert.equal(validatePlan(plan, target), true);
    }
    backupError(() => createBackup({ ...fixture(), parts: {} }));
    const settingsOnly = createBackup({ ...fixture(), parts: { settings: true } });
    backupError(() => prepareRestore(settingsOnly, { ...destination(), parts: { chat: true } }));
});

test('prepareRestore is nonmutating and replaces supplied records while keeping absent records', () => {
    const source = fixture(), target = destination();
    const backup = createBackup(source);
    const before = JSON.stringify({ settings: target.settings, metadata: target.context.chatMetadata, storage: [...target.storage.data] });
    const plan = prepareRestore(backup, target);
    assert.equal(JSON.stringify({ settings: target.settings, metadata: target.context.chatMetadata, storage: [...target.storage.data] }), before);
    assert.equal(target.storage.writes, 0);
    assert.deepEqual(plan.nextSettings.characters.Лада, source.settings.characters.Лада);
    assert.equal(plan.nextSettings.characters.Лада.oldOnly, undefined);
    assert.deepEqual(plan.nextSettings.characters.Ирина, target.settings.characters.Ирина);
    assert.deepEqual(plan.nextSettings.group_arcs['7'], source.settings.group_arcs['7']);
    assert.deepEqual(plan.nextSettings.group_arcs['9'], target.settings.group_arcs['9']);
    assert.equal(plan.nextSettings.group_arcs['8'], undefined);
    assert.deepEqual(plan.summary.missingGroups, ['8']);
    assert.equal(plan.warnings.length, 1);
    assert.deepEqual(plan.before.settings, target.settings);
    assert.deepEqual(plan.before.chat, target.context.chatMetadata.smartMemory);
    assert.equal(plan.before.storage[0].value, emptyCache());
    assert.equal(plan.before.storage[1].value, null);
    assert.deepEqual(plan.nextChat, source.context.chatMetadata.smartMemory);
    assert.equal(plan.summary.characters, 1);
    assert.equal(plan.summary.groups, 1);
    assert.equal(plan.summary.longTermMemories, 2);
    assert.equal(plan.summary.sessionMemories, 1);
    assert.ok(Object.isFrozen(plan));
    assert.ok(Object.isFrozen(plan.nextSettings.characters.Лада.memories));
    assert.throws(() => { plan.storageWrites[0].value = 'changed'; }, TypeError);
    assert.equal(validatePlan(plan, target), true);
});

test('credentials are omitted by default and preserved unless explicitly included and restored', () => {
    const source = fixture(), target = destination();
    let backup = createBackup(source);
    assert.equal(backup.secretsIncluded, false);
    assert.equal(Object.hasOwn(backup.settings, 'openai_compat_key'), false);
    let plan = prepareRestore(backup, { ...target, includeSecrets: true });
    assert.equal(plan.nextSettings.openai_compat_key, target.settings.openai_compat_key);
    assert.equal(plan.nextSettings.embedding_api_key, target.settings.embedding_api_key);
    backupError(() => createBackup({ ...source, includeSecrets: 'false' }));
    backupError(() => prepareRestore(backup, { ...target, includeSecrets: 'false' }));
    backup = createBackup({ ...source, includeSecrets: true });
    assert.equal(backup.secretsIncluded, true);
    plan = prepareRestore(backup, target);
    assert.equal(plan.nextSettings.openai_compat_key, target.settings.openai_compat_key);
    assert.equal(plan.nextSettings.embedding_api_key, target.settings.embedding_api_key);
    plan = prepareRestore(backup, { ...target, includeSecrets: true });
    assert.equal(plan.nextSettings.openai_compat_key, source.settings.openai_compat_key);
    assert.equal(plan.nextSettings.embedding_api_key, source.settings.embedding_api_key);
    assert.equal(plan.summary.secretsIncluded, true);
    backup.settings.openai_compat_key = '';
    plan = prepareRestore(backup, { ...target, includeSecrets: true });
    assert.equal(plan.nextSettings.openai_compat_key, '');
    delete backup.settings.embedding_api_key;
    plan = prepareRestore(backup, { ...target, includeSecrets: true });
    assert.equal(plan.nextSettings.embedding_api_key, target.settings.embedding_api_key);
});

test('settings cannot bypass separate memories or scope sections', () => {
    for (const reserved of ['characters', 'group_arcs', 'ru_scene_scope']) {
        const backup = createBackup({ ...fixture(), parts: { settings: true } });
        backup.settings[reserved] = reserved === 'ru_scene_scope' ? 'foreign' : {};
        backupError(() => read(backup));
    }
    const backup = createBackup({ ...fixture(), includeSecrets: true });
    backup.secretsIncluded = false;
    backupError(() => read(backup));
});

test('endpoint changes never reuse local credentials without explicitly importing those keys', () => {
    const source = fixture(), target = destination();
    source.settings.openai_compat_url = 'https://new-memory.example.invalid/v1';
    source.settings.embedding_url = 'https://new-vectors.example.invalid/v1';
    const backup = createBackup({ ...source, parts: { settings: true } });
    const plan = prepareRestore(backup, target);
    assert.equal(plan.nextSettings.openai_compat_key, '');
    assert.equal(plan.nextSettings.embedding_api_key, '');
    assert.equal(plan.warnings.length, 2);
    assert.equal(plan.before.settings.openai_compat_key, target.settings.openai_compat_key);
    assert.equal(plan.before.settings.embedding_api_key, target.settings.embedding_api_key);
    assert.equal(target.settings.openai_compat_key, 'ЛОКАЛЬНЫЙ-ТЕСТ-КЛЮЧ-ОДИН');
    assert.equal(target.settings.embedding_api_key, 'ЛОКАЛЬНЫЙ-ТЕСТ-КЛЮЧ-ДВА');
    const noKeysDespiteOptIn = prepareRestore(backup, { ...target, includeSecrets: true });
    assert.equal(noKeysDespiteOptIn.nextSettings.openai_compat_key, '');
    assert.equal(noKeysDespiteOptIn.nextSettings.embedding_api_key, '');
    const withKeys = createBackup({ ...source, parts: { settings: true }, includeSecrets: true });
    const explicit = prepareRestore(withKeys, { ...target, includeSecrets: true });
    assert.equal(explicit.nextSettings.openai_compat_key, source.settings.openai_compat_key);
    assert.equal(explicit.nextSettings.embedding_api_key, source.settings.embedding_api_key);
    assert.equal(explicit.warnings.length, 0);
    const notSelected = prepareRestore(withKeys, target);
    assert.equal(notSelected.nextSettings.openai_compat_key, '');
    assert.equal(notSelected.nextSettings.embedding_api_key, '');
});

test('same endpoints preserve local keys after whitespace/trailing-slash normalization', () => {
    const source = fixture(), target = destination();
    source.settings.openai_compat_url = '  ' + target.settings.openai_compat_url + '///  ';
    source.settings.embedding_url = '  ' + target.settings.embedding_url + '/  ';
    const plan = prepareRestore(createBackup({ ...source, parts: { settings: true } }), target);
    assert.equal(plan.nextSettings.openai_compat_key, target.settings.openai_compat_key);
    assert.equal(plan.nextSettings.embedding_api_key, target.settings.embedding_api_key);
    assert.equal(plan.warnings.length, 0);
});

test('embedding source change clears only its local key; missing keys are not invented', () => {
    const source = fixture(), target = destination();
    source.settings.embedding_source = 'ollama';
    const backup = createBackup({ ...source, parts: { settings: true } });
    let plan = prepareRestore(backup, target);
    assert.equal(plan.nextSettings.embedding_api_key, '');
    assert.equal(plan.nextSettings.openai_compat_key, target.settings.openai_compat_key);
    assert.equal(plan.warnings.length, 1);
    delete target.settings.embedding_api_key;
    plan = prepareRestore(backup, target);
    assert.equal(Object.hasOwn(plan.nextSettings, 'embedding_api_key'), false);
    assert.equal(plan.warnings.length, 0);
});

test('cache remaps only scope; missing target scope is generated without mutating settings', () => {
    const backup = createBackup({ ...fixture(), parts: { cache: true } });
    const target = destination();
    const plan = prepareRestore(backup, target);
    assert.equal(plan.nextSettings.ru_scene_scope, 'профиль-назначения');
    assert.ok(plan.storageWrites.every(entry => JSON.parse(entry.key.slice(PREFIX.length))[0] === 'профиль-назначения'));
    assert.equal(plan.storageWrites[0].value, backup.localCache[0].value);
    assert.deepEqual(JSON.parse(plan.storageWrites[1].key.slice(PREFIX.length)).slice(1), JSON.parse(backup.localCache[1].key.slice(PREFIX.length)).slice(1));
    target.settings.ru_scene_scope = '';
    const generated = prepareRestore(backup, target);
    assert.equal(target.settings.ru_scene_scope, '');
    assert.match(generated.nextSettings.ru_scene_scope, /^\d+-\d+-\d+-\d+$/u);
    assert.ok(generated.storageWrites.every(entry => JSON.parse(entry.key.slice(PREFIX.length))[0] === generated.nextSettings.ru_scene_scope));
});

test('empty scope and empty cache are valid; unavailable selected storage is explicit', () => {
    const source = fixture();
    source.settings.ru_scene_scope = '';
    source.storage = new Storage();
    const backup = read(createBackup({ ...source, parts: { cache: true } }));
    assert.equal(backup.sourceScope, '');
    assert.deepEqual(backup.localCache, []);
    assert.equal(prepareRestore(backup, destination()).summary.cacheEntries, 0);
    backupError(() => prepareRestore(backup, { ...destination(), storage: undefined }));
    backupError(() => createBackup({ ...source, storage: undefined, parts: { cache: true } }));
    const full = createBackup(fixture());
    assert.ok(prepareRestore(full, { ...destination(), storage: undefined, parts: { settings: true, memories: true } }));
    const target = destination();
    delete target.settings.ru_scene_scope;
    assert.deepEqual(prepareRestore(backup, target).nextSettings, target.settings);
    assert.deepEqual(prepareRestore(full, { ...target, parts: { chat: true } }).nextSettings, target.settings);
});

test('real neutral RU cache from syncLocal passes validation and retains raw bytes', async () => {
    const source = fixture();
    source.storage = new Storage();
    const cfg = { names: 'Лада, Олег', details: true, layers: true, extras: true, scope: source.settings.ru_scene_scope };
    const cacheId = memoryKey(source.context, cfg);
    await syncLocal(source.context.chat, cfg, cacheId, { store: source.storage });
    const raw = source.storage.data.get(cacheId);
    assert.ok(raw);
    const backup = createBackup({ ...source, parts: { cache: true } });
    assert.equal(backup.localCache[0].value, raw);
    assert.equal(read(backup).localCache[0].value, raw);
});

test('malformed, foreign, duplicate, future and oversized cache entries are rejected', () => {
    const mutations = [
        backup => { backup.localCache[0].key = key('чужой-профиль'); },
        backup => { backup.localCache[0].key = PREFIX + '["исходный-профиль","solo"]'; },
        backup => { backup.localCache[0].value = '{'; },
        backup => { const raw = JSON.parse(backup.localCache[0].value); raw.version = 4; backup.localCache[0].value = JSON.stringify(raw); },
        backup => { const raw = JSON.parse(backup.localCache[0].value); raw.details.byKey = {}; backup.localCache[0].value = JSON.stringify(raw); },
        backup => { const raw = JSON.parse(backup.localCache[0].value); raw.details.byKey.mapEntries = [['x'], ['x']]; backup.localCache[0].value = JSON.stringify(raw); },
        backup => { const raw = JSON.parse(backup.localCache[0].value); raw.n = -1; backup.localCache[0].value = JSON.stringify(raw); },
        backup => { const raw = JSON.parse(backup.localCache[0].value); raw.mark = '9999999999.1'; backup.localCache[0].value = JSON.stringify(raw); },
        backup => { backup.localCache[0].value = ' '.repeat(190001); },
        backup => { const entry = clone(backup.localCache[0]); entry.key = PREFIX + JSON.stringify(JSON.parse(entry.key.slice(PREFIX.length)), null, 1); backup.localCache.push(entry); },
        backup => { backup.localCache[0].value = backup.localCache[0].value.replace('"details":', '"__proto__":{"polluted":true},"details":'); },
    ];
    for (const mutate of mutations) {
        const backup = createBackup({ ...fixture(), parts: { cache: true } });
        mutate(backup);
        backupError(() => read(backup));
    }
});

test('same chat prefix permits appended messages before planning but rejects edited or switched branches', () => {
    const backup = createBackup({ ...fixture(), parts: { chat: true } });
    const appended = destination();
    appended.context.chat.push({ name: 'Олег', is_user: true, mes: 'Олег открыл окно.' });
    assert.deepEqual(prepareRestore(backup, appended).nextChat, backup.chat.metadata);
    const mutations = [
        context => { context.chatId = 'Другой чат'; },
        context => { context.characters[0].avatar = 'Ирина.png'; },
        context => { context.groupId = 7; },
        context => { context.chat[0].mes = 'Лада вошла в читальный зал.'; },
        context => { context.chat[0].is_user = false; },
        context => { context.chat[0].is_system = true; },
        context => { context.chat.pop(); },
    ];
    for (const mutate of mutations) {
        const target = destination(); mutate(target.context);
        backupError(() => prepareRestore(backup, target));
    }
    const reordered = read(backup);
    const identity = reordered.chat.identity;
    reordered.chat.identity = { chatId: identity.chatId, groupId: identity.groupId, avatar: identity.avatar, kind: identity.kind };
    assert.ok(prepareRestore(reordered, destination()));
});

test('settings/memories/cache remain importable when chat identity differs', () => {
    const backup = createBackup(fixture()), target = destination();
    target.context.chatId = 'Другой чат';
    const plan = prepareRestore(backup, { ...target, parts: { settings: true, memories: true, cache: true } });
    assert.equal(plan.nextChat, undefined);
    assert.equal(plan.summary.cacheEntries, 2);
    assert.equal(validatePlan(plan, target), true);
});

test('group identity canonicalizes numeric group IDs and does not include roster or cards', () => {
    const source = fixture(); source.context.groupId = 7;
    const backup = createBackup({ ...source, parts: { chat: true } });
    assert.deepEqual(backup.chat.identity, { kind: 'group', avatar: null, groupId: '7', chatId: 'Библиотека' });
    const target = destination(); target.context.groupId = '7';
    assert.ok(prepareRestore(backup, target));
    target.context.groupId = 9;
    backupError(() => prepareRestore(backup, target));
});

test('snapshot distinguishes absent chat metadata and exact target cache state', () => {
    const backup = createBackup(fixture()), target = destination();
    delete target.context.chatMetadata.smartMemory;
    const plan = prepareRestore(backup, target);
    assert.equal(plan.before.chat, undefined);
    assert.ok(plan.nextChat);
    assert.equal(plan.before.storage[1].value, null);
    assert.equal(validatePlan(plan, target), true);
});

test('stale guard catches changed live values, references, identity, branch, cache and group IDs', () => {
    const mutations = [
        target => { target.settings.enabled = false; },
        target => { target.settings.characters.Ирина.memories[0].content = 'Изменённая память.'; },
        target => { target.settings = clone(target.settings); },
        target => { target.context.chatMetadata.smartMemory.summary = 'Другая сводка.'; },
        target => { target.context.chatMetadata = clone(target.context.chatMetadata); },
        target => { target.context.chat = clone(target.context.chat); },
        target => { target.context.chat[0].mes = 'Изменённая реплика.'; },
        target => { target.context.chat.push({ mes: 'Новая реплика.', is_user: true }); },
        target => { target.context.chatId = 'Новый чат'; },
        target => { target.context.groups.push({ id: 8 }); },
        target => { target.storage.data.set(key('профиль-назначения'), 'changed'); },
        target => { target.storage.data.set(key('профиль-назначения', 5, 'Другой чат'), emptyCache()); },
        target => { target.storage = new Storage([...target.storage.data]); },
    ];
    const backup = createBackup(fixture());
    for (const mutate of mutations) {
        const target = destination();
        const plan = prepareRestore(backup, target);
        mutate(target);
        backupError(() => validatePlan(plan, target));
    }
    const target = destination(), plan = prepareRestore(backup, target);
    assert.equal(validatePlan(plan, { ...target, context: { ...target.context } }), true);
    backupError(() => validatePlan(clone(plan), target));
});

test('storage is untouched when cache is not selected and failures are local BackupError', () => {
    const source = fixture();
    const broken = new Proxy({}, { get() { throw new Error('PRIVATE-STORAGE-ERROR'); } });
    const backup = createBackup({ ...source, storage: broken, parts: { settings: true } });
    assert.ok(backup.settings);
    const target = destination(); target.storage = broken;
    const plan = prepareRestore(backup, target);
    assert.equal(validatePlan(plan, target), true);
    const failed = { length: 1, key() { return key(source.settings.ru_scene_scope); }, getItem() { throw new Error('PRIVATE-STORAGE-ERROR'); } };
    assert.throws(() => createBackup({ ...source, storage: failed, parts: { cache: true } }), error => error instanceof BackupError && !error.message.includes('PRIVATE-STORAGE-ERROR'));
    const failedGetter = { length: 1, key() { return key(source.settings.ru_scene_scope); }, get getItem() { throw new Error('PRIVATE-GETTER'); } };
    assert.throws(() => createBackup({ ...source, storage: failedGetter, parts: { cache: true } }), error => error instanceof BackupError && !error.message.includes('PRIVATE-GETTER'));
    const cached = createBackup({ ...source, parts: { cache: true } });
    assert.throws(() => prepareRestore(cached, { ...destination(), storage: failedGetter }), error => error instanceof BackupError && !error.message.includes('PRIVATE-GETTER'));
});

test('invalid format, versions, known types and containers fail before any mutation', () => {
    const mutations = [
        b => { b.format = 'different'; }, b => { b.formatVersion = 2; }, b => { b.schemaVersion = 10; },
        b => { b.createdAt = 'no date'; }, b => { b.settings.enabled = 'yes'; }, b => { b.settings.generation_budget = '100'; },
        b => { b.settings.connection_profile_id = 123; }, b => { b.memories.characters.Лада.schema_version = 10; },
        b => { b.memories.characters.Лада.memories = {}; }, b => { b.memories.characters.Лада.memories = [null]; },
        b => { delete b.memories.characters.Лада.epistemic_knowledge[0].subject; },
        b => { b.memories.characters.Лада.epistemic_knowledge[0].subject = 3; },
        b => { b.memories.characters.Лада.relationship_history['Лада→Олег'].descriptors = [null]; },
        b => { b.memories.group_arcs['7'] = {}; }, b => { b.chat.metadata.sessionMemories = ['text']; },
        b => { b.chat.metadata.state_ledger = []; }, b => { b.chat.metadata.pendingRepair = {}; },
        b => { b.chat.metadata.schema_version = 10; }, b => { b.chat.metadata.summaryEnd = -1; },
        b => { b.chat.messageCount = 1.5; }, b => { b.chat.fingerprint = 'branch-v1:50:1:2'; },
        b => { b.chat.identity.kind = 'other'; },
    ];
    for (const mutate of mutations) {
        const backup = createBackup(fixture()), target = destination();
        const before = JSON.stringify(target.settings);
        mutate(backup);
        backupError(() => read(backup));
        backupError(() => prepareRestore(backup, target));
        assert.equal(JSON.stringify(target.settings), before);
        assert.equal(target.storage.writes, 0);
    }
    const source = fixture(); source.settings.connection_profile_id = null;
    assert.equal(createBackup(source).settings.connection_profile_id, null);
});

test('unsafe names on every JSON path are rejected without prototype pollution', () => {
    for (const name of ['__proto__', 'constructor', 'prototype']) {
        const backup = createBackup(fixture());
        const malicious = JSON.parse(`{"${name}":{"polluted":true}}`);
        backup.settings.custom = malicious;
        backupError(() => read(backup));
        backupError(() => prepareRestore(backup, destination()));
        assert.equal({}.polluted, undefined);
    }
    const backup = createBackup(fixture());
    backup.memories.characters = JSON.parse('{"__proto__":{"polluted":true}}');
    backupError(() => read(backup));
});

test('nonfinite numbers, cycles, accessors, functions, sparse arrays and foreign objects fail safely', () => {
    const badValues = [NaN, Infinity, -Infinity, undefined, () => {}, new Date(), new Map(), new (class Custom {})(), new Array(2)];
    for (const value of badValues) {
        const source = fixture(); source.settings.custom = value;
        backupError(() => createBackup(source));
    }
    const cycle = {}; cycle.self = cycle;
    const source = fixture(); source.settings.custom = cycle;
    backupError(() => createBackup(source));
    const accessed = fixture(); let called = false;
    Object.defineProperty(accessed.settings, 'custom', { enumerable: true, get() { called = true; return 'value'; } });
    backupError(() => createBackup(accessed));
    assert.equal(called, false);
    const text = JSON.stringify(createBackup(fixture())).replace('"generation_budget":8192', '"generation_budget":1e999');
    backupError(() => parseBackup(text, { defaults }));
});

test('depth, node and UTF-8 byte caps protect parsing and construction', () => {
    const source = fixture();
    let deep = {}; const root = deep;
    for (let i = 0; i < 70; i++) { deep.child = {}; deep = deep.child; }
    source.settings.custom = root;
    backupError(() => createBackup(source));
    source.settings.custom = Array(250001).fill(1);
    backupError(() => createBackup(source));
    const huge = 'я'.repeat(16 * 1024 * 1024 + 1);
    assert.ok(huge.length < 32 * 1024 * 1024);
    backupError(() => parseBackup('"' + huge + '"', { defaults }));
    backupError(() => parseBackup(' '.repeat(32 * 1024 * 1024 + 1), { defaults }));
});

test('parse errors never expose raw JSON or attacker-controlled setting names', () => {
    const marker = 'НЕ-ПОКАЗЫВАТЬ-В-ОШИБКЕ';
    assert.throws(() => parseBackup('{"' + marker, { defaults }), error => error instanceof BackupError && !error.message.includes(marker));
    const source = fixture(); source.settings[marker] = false;
    assert.throws(() => createBackup({ ...source, defaults: { ...defaults, [marker]: '' } }), error => error instanceof BackupError && !error.message.includes(marker));
});

test('Windows UTF-8 BOM and native nullable/legacy absence values roundtrip', () => {
    const source = fixture();
    source.settings.characters.Лада.canon = null;
    source.context.chatMetadata.smartMemory.pendingRepair = null;
    const backup = createBackup(source);
    assert.deepEqual(parseBackup('\ufeff' + JSON.stringify(backup), { defaults }), backup);
    assert.equal(read(backup).memories.characters.Лада.canon, null);
    assert.equal(read(backup).chat.metadata.pendingRepair, null);
    source.settings.characters.Лада.relationship_history['Лада→Олег'] = { descriptors: ['дружба'], magnitude: 'medium' };
    source.context.chatMetadata.smartMemory.schema_version = 2;
    source.context.chatMetadata.smartMemory.profiles = { character_state: 'Лада читает.', world_state: 'Библиотека открыта.' };
    assert.deepEqual(read(createBackup(source)).chat.metadata.profiles, source.context.chatMetadata.smartMemory.profiles);
});

test('real native setters and extraction containers survive persisted JSON roundtrip without network', async t => {
    t.mock.method(globalThis, 'fetch', () => { throw new Error('Network forbidden'); });
    const r = await makeRuntime();
    const snapshot = value => JSON.parse(JSON.stringify(value));
    function roundtrip() {
        const settings = snapshot(r.settings);
        const context = { ...r.context, chatMetadata: snapshot(r.context.chatMetadata) };
        const live = createBackup({ settings: r.settings, context: r.context, parts: { settings: true, memories: true, chat: true } });
        assert.deepEqual(live.memories.characters, settings.characters);
        assert.deepEqual(live.chat.metadata, context.chatMetadata.smartMemory);
        const backup = createBackup({ settings, context, parts: { settings: true, memories: true, chat: true } });
        const parsed = parseBackup(JSON.stringify(backup));
        assert.deepEqual(parsed.memories.characters, settings.characters);
        assert.deepEqual(parsed.chat.metadata, context.chatMetadata.smartMemory);
        const plan = prepareRestore(parsed, { settings, context });
        assert.equal(validatePlan(plan, { settings, context }), true);
        assert.deepEqual(plan.nextSettings, settings);
        assert.deepEqual(plan.nextChat, context.chatMetadata.smartMemory);
    }
    r.responses.push('[fact:3:permanent:entity=Марина/character] Марина работает библиотекарем.');
    await r.api.longterm.extractAndStoreMemories('Марина', r.context.chat);
    roundtrip();
    r.responses.push('[scene:2:scene:entity=Марина/character] Марина держит синий рюкзак.');
    await r.api.session.extractSessionMemories(r.context.chat);
    roundtrip();
    r.responses.push('<character_state>Марина читает книгу.</character_state>\n<world_state>Автобус стоит у станции.</world_state>\n<relationship_matrix>Марина доверяет Олегу.</relationship_matrix>');
    await r.api.profiles.generateProfiles('Марина');
    roundtrip();
    r.responses.push('<summary>Марина и Олег едут в автобусе.</summary>');
    await r.api.compaction.runCompaction();
    roundtrip();
    r.responses.push('[arc] Олег обещал вернуть Марине книгу.');
    await r.api.arcs.extractArcs(r.context.chat, 'Марина');
    await r.api.scenes.saveSceneHistory([{summary:'Марина нашла книгу.',ts:1,participants:['Марина','Олег']}]);
    await r.api.arcs.saveArcSummaries([{summary:'Книга возвращена.',ts:1}]);
    r.api.arcs.savePersistentArcs('Марина', [{content:'Подготовить выставку.',persistent:true}]);
    roundtrip();
    r.responses.push('[knows] Марина | Билет лежит в кармане.\n[unaware] Олег | Билет лежит в кармане.');
    await r.api.epistemic.extractEpistemicKnowledge(r.context.chat, 'Марина');
    r.api.longterm.saveRelationshipHistory('Марина', {'Марина→Олег':{descriptors:[{word:'доверие',magnitude:'medium'}],updatedAt:1}});
    r.api.canon.saveCanon('Марина', 'Марина вернула найденную книгу.');
    r.api.continuity.injectRepair(null);
    await r.api.longterm.setReadOnlyStartIndex(r.context.chat.length);
    await r.api.longterm.setFreshStart(true);
    await r.api['graph-migration'].ensureChatMigrated();
    r.api['graph-migration'].ensureCharacterMigrated('Марина');
    roundtrip();
    await r.api.longterm.setReadOnlyStartIndex(null);
    r.api.continuity.clearRepair();
    roundtrip();
});
