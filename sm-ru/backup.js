// SPDX-License-Identifier: AGPL-3.0-or-later
// Pure backup/restore planning. This module never writes storage, reads files,
// calls a model, or applies a plan to SillyTavern's live objects.
import { bad, layers } from './engine.js';

const FORMAT = 'smart-memory-ru-backup';
const FORMAT_VERSION = 1;
const SCHEMA_VERSION = 9;
const MAX_BYTES = 32 * 1024 * 1024;
const MAX_DEPTH = 64;
const MAX_NODES = 250000;
const CACHE_PREFIX = 'SmartMemoryRU/2/';
const SECRET_KEYS = new Set(['openai_compat_key', 'embedding_api_key']);
const RESERVED_SETTINGS = new Set(['characters', 'group_arcs', 'ru_scene_scope']);
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const PART_NAMES = ['settings', 'memories', 'chat', 'cache'];
const planGuards = new WeakMap();
const own = (value, key) => Object.hasOwn(value, key);

export class BackupError extends Error {
    constructor(message) {
        super(`Резервная копия: ${message}`);
        this.name = 'BackupError';
        this.code = 'SMART_MEMORY_BACKUP';
    }
}
function fail(message) { throw new BackupError(message); }
function record(value, label) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label} должен быть объектом.`);
    return value;
}
function array(value, label) {
    if (!Array.isArray(value)) fail(`${label} должен быть массивом.`);
    return value;
}
function string(value, label) {
    if (typeof value !== 'string') fail(`${label} должен быть строкой.`);
    return value;
}
function sizeCheck(text) {
    if (text.length > MAX_BYTES || new TextEncoder().encode(text).byteLength > MAX_BYTES) {
        fail('размер превышает 32 МиБ.');
    }
}

// Copy only own JSON data properties. Accessors, foreign prototypes, cycles,
// sparse arrays, unsafe names and values JSON.stringify silently loses fail closed.
function copyJson(value, label = 'данные') {
    let nodes = 0;
    let chars = 0;
    const active = new Set();
    function walk(input, depth) {
        if (++nodes > MAX_NODES) fail('слишком много элементов данных.');
        if (depth > MAX_DEPTH) fail('слишком большая вложенность данных.');
        if (input === null || typeof input === 'boolean') return input;
        if (typeof input === 'number') {
            if (!Number.isFinite(input)) fail(`${label}: число должно быть конечным.`);
            return input;
        }
        if (typeof input === 'string') {
            chars += input.length;
            if (chars > MAX_BYTES) fail('размер превышает 32 МиБ.');
            return input;
        }
        if (typeof input !== 'object') fail(`${label}: допустимы только JSON-данные.`);
        const isArray = Array.isArray(input);
        const proto = Object.getPrototypeOf(input);
        if (isArray ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) {
            fail(`${label}: недопустимый тип объекта.`);
        }
        if (active.has(input)) fail(`${label}: циклическая ссылка.`);
        active.add(input);
        const result = isArray ? [] : {};
        const keys = Reflect.ownKeys(input);
        if (isArray && keys.length !== input.length + 1) fail(`${label}: повреждённый массив.`);
        for (const key of keys) {
            if (isArray && key === 'length') continue;
            if (typeof key !== 'string' || UNSAFE_KEYS.has(key)) fail(`${label}: недопустимый ключ объекта.`);
            if (isArray && (!/^(0|[1-9]\d*)$/u.test(key) || Number(key) >= input.length)) {
                fail(`${label}: недопустимый ключ массива.`);
            }
            const descriptor = Object.getOwnPropertyDescriptor(input, key);
            if (!descriptor?.enumerable || !own(descriptor, 'value')) fail(`${label}: недопустимое свойство объекта.`);
            chars += key.length;
            if (chars > MAX_BYTES) fail('размер превышает 32 МиБ.');
            result[key] = walk(descriptor.value, depth + 1);
        }
        active.delete(input);
        return result;
    }
    const result = walk(value, 0);
    sizeCheck(JSON.stringify(result));
    return result;
}

function parseJson(text, label, allowBom = false) {
    string(text, label);
    sizeCheck(text);
    let result;
    try { result = JSON.parse(allowBom && text.charCodeAt(0) === 0xfeff ? text.slice(1) : text); }
    catch { fail(`${label}: некорректный JSON.`); }
    return copyJson(result, label);
}

function validateSettings(settings, defaults) {
    record(settings, 'настройки');
    for (const [key, value] of Object.entries(settings)) {
        if (RESERVED_SETTINGS.has(key)) fail('служебное поле находится не в своём разделе.');
        if (SECRET_KEYS.has(key)) string(value, 'API-ключ');
        if (!own(defaults, key)) continue;
        const sample = defaults[key];
        const valid = sample === null
            ? value === null || typeof value === 'string'
            : Array.isArray(sample) ? Array.isArray(value)
                : typeof sample === 'object' ? value !== null && typeof value === 'object' && !Array.isArray(value)
                    : typeof value === typeof sample;
        if (!valid) fail('неверный тип известной настройки.');
    }
}

function schema(container, label) {
    if (!own(container, 'schema_version')) return;
    if (!Number.isSafeInteger(container.schema_version) || container.schema_version < 0) fail(`${label}: неверная версия схемы.`);
    if (container.schema_version > SCHEMA_VERSION) fail(`${label}: схема новее поддерживаемой версии ${SCHEMA_VERSION}.`);
}

function objects(rows, label, contentKey) {
    for (const row of array(rows, label)) {
        record(row, label);
        if (contentKey) string(row[contentKey], `${label}.${contentKey}`);
        if (own(row, 'id')) string(row.id, `${label}.id`);
    }
}

function entities(rows, label) {
    objects(rows, label, 'name');
    for (const row of rows) {
        for (const key of ['aliases', 'memory_ids']) {
            if (own(row, key)) for (const item of array(row[key], `${label}.${key}`)) string(item, `${label}.${key}`);
        }
    }
}

function validateMemories(memories) {
    record(memories, 'память');
    record(memories.characters, 'память персонажей');
    record(memories.group_arcs, 'арки групп');
    for (const data of Object.values(memories.characters)) {
        record(data, 'контейнер персонажа');
        schema(data, 'память персонажа');
        for (const key of ['memories', 'persistent_arcs']) {
            if (own(data, key)) objects(data[key], key, 'content');
        }
        if (own(data, 'epistemic_knowledge')) {
            objects(data.epistemic_knowledge, 'знания персонажей', 'content');
            for (const entry of data.epistemic_knowledge) {
                string(entry.subject, 'персонаж в записи знаний');
                string(entry.type, 'тип записи знаний');
                if (own(entry, 'target') && entry.target !== null) string(entry.target, 'адресат записи знаний');
            }
        }
        if (own(data, 'entities')) entities(data.entities, 'entities');
        if (own(data, 'canon') && data.canon !== null) {
            record(data.canon, 'canon');
            string(data.canon.text, 'canon.text');
        }
        if (own(data, 'relationship_history')) {
            for (const item of Object.values(record(data.relationship_history, 'relationship_history'))) {
                record(item, 'relationship_history');
                if (own(item, 'descriptors')) {
                    const descriptors = array(item.descriptors, 'характеристики отношений');
                    const legacy = typeof descriptors[0] === 'string';
                    for (const descriptor of descriptors) {
                        if (legacy) string(descriptor, 'характеристика отношений');
                        else {
                            record(descriptor, 'характеристика отношений');
                            string(descriptor.word, 'описание отношений');
                            string(descriptor.magnitude, 'степень отношений');
                        }
                    }
                }
            }
        }
    }
    for (const arcs of Object.values(memories.group_arcs)) objects(arcs, 'арки группы', 'content');
}

function validateMetadata(metadata) {
    record(metadata, 'память чата');
    schema(metadata, 'память чата');
    if (own(metadata, 'sessionMemories')) objects(metadata.sessionMemories, 'sessionMemories', 'content');
    if (own(metadata, 'sessionEntities')) entities(metadata.sessionEntities, 'sessionEntities');
    if (own(metadata, 'entities')) entities(metadata.entities, 'entities');
    if (own(metadata, 'storyArcs')) objects(metadata.storyArcs, 'storyArcs', 'content');
    for (const key of ['sceneHistory', 'arcSummaries']) if (own(metadata, key)) objects(metadata[key], key);
    for (const key of ['profiles', 'state_ledger']) {
        if (own(metadata, key)) {
            const container = record(metadata[key], key);
            // Pre-v3 flat profiles are a supported legacy cache; the native
            // migration drops it before regenerating per-character profiles.
            if (key === 'profiles' && (metadata.schema_version ?? 0) < 3 && typeof container.character_state === 'string') continue;
            for (const item of Object.values(container)) record(item, key);
        }
    }
    if (own(metadata, 'summary')) string(metadata.summary, 'сводка чата');
    if (own(metadata, 'pendingRepair') && metadata.pendingRepair !== null) string(metadata.pendingRepair, 'текст исправления');
    for (const key of ['summaryEnd', 'lastExtractCutoff', 'lastInjectionRefresh', 'readOnlyStartIndex']) {
        if (own(metadata, key) && (!Number.isSafeInteger(metadata[key]) || metadata[key] < 0)) fail('неверная граница памяти чата.');
    }
    if (own(metadata, 'freshStart') && typeof metadata.freshStart !== 'boolean') fail('неверный тип freshStart.');
}

function validateIdentity(identity) {
    record(identity, 'идентификатор чата');
    if (!['solo', 'group'].includes(identity.kind)) fail('неверный тип чата.');
    if (typeof identity.chatId !== 'string' || !identity.chatId) fail('нет идентификатора чата.');
    if (identity.kind === 'solo') {
        if (typeof identity.avatar !== 'string' || !identity.avatar || identity.groupId !== null) fail('неверный идентификатор персонажа.');
    } else if (typeof identity.groupId !== 'string' || !identity.groupId || identity.avatar !== null) fail('неверный идентификатор группы.');
}

function identityOf(context = {}, required = false) {
    const chatId = context.chatId || context.getCurrentChatId?.();
    const group = context.groupId !== undefined && context.groupId !== null && context.groupId !== '';
    const avatar = context.characters?.[context.characterId]?.avatar;
    if (chatId === undefined || chatId === null || chatId === '' || !group && (typeof avatar !== 'string' || !avatar)) {
        if (required) fail('открой нужный чат перед сохранением или восстановлением памяти чата.');
        return null;
    }
    const identity = { kind: group ? 'group' : 'solo', avatar: group ? null : avatar,
        groupId: group ? String(context.groupId) : null, chatId: String(chatId) };
    validateIdentity(identity);
    return identity;
}

const sameIdentity = (a, b) => !!a && !!b && ['kind', 'avatar', 'groupId', 'chatId'].every(key => a[key] === b[key]);

// An ordinary change detector, not a cryptographic digest or authentication.
// Only its short result is exported; messages and character cards never are.
function fingerprint(chat, count = chat.length) {
    let a = 5381, b = 17041;
    const feed = text => {
        for (let i = 0; i < text.length; i++) {
            const code = text.charCodeAt(i);
            a = (Math.imul(a, 33) ^ code) >>> 0;
            b = (Math.imul(b, 31) + code) >>> 0;
        }
    };
    for (let i = 0; i < count; i++) {
        const message = chat[i];
        if (!message || typeof message !== 'object') fail('история чата содержит некорректное сообщение.');
        const fields = [typeof message.mes === 'string' ? message.mes : '',
            typeof message.name === 'string' ? message.name : '', !!message.is_user, !!message.is_system];
        feed(JSON.stringify(fields));
        feed('\n');
    }
    return `branch-v1:${count}:${a.toString(16)}:${b.toString(16)}`;
}

function chatRows(context = {}) {
    if (context.chat === undefined) return [];
    return array(context.chat, 'история текущего чата');
}

function cacheKey(key, sourceScope) {
    if (typeof key !== 'string' || key.length > 4096 || !key.startsWith(CACHE_PREFIX)) fail('некорректный ключ RU-кэша.');
    let parts;
    try { parts = JSON.parse(key.slice(CACHE_PREFIX.length)); } catch { fail('некорректный ключ RU-кэша.'); }
    const identifier = value => typeof value === 'string' && value.length > 0 || typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
    if (!Array.isArray(parts) || parts.length !== 4 || !sourceScope || parts[0] !== sourceScope ||
        !['solo', 'group'].includes(parts[1]) || !identifier(parts[2]) || !identifier(parts[3])) {
        fail('ключ RU-кэша не принадлежит исходному пользователю или повреждён.');
    }
    return parts;
}

function cacheSnapshot(raw) {
    if (typeof raw !== 'string' || raw.length > 190000) fail('неверный размер RU-кэша.');
    const value = parseJson(raw, 'RU-кэш');
    record(value, 'RU-кэш');
    if (value.version !== 3 || !Number.isSafeInteger(value.n) || value.n < 0 ||
        typeof value.mark !== 'string' || !/^\d{1,10}\.\d{1,10}$/u.test(value.mark) ||
        value.mark.split('.').some(x => Number(x) > 0xffffffff)) fail('неподдерживаемый или повреждённый RU-кэш.');
    const options = parseJson(string(value.options, 'настройки RU-кэша'), 'настройки RU-кэша');
    if (!Array.isArray(options) || options.length !== 4 || !Array.isArray(options[0]) ||
        options[0].some(x => typeof x !== 'string') || options.slice(1).some(x => typeof x !== 'boolean')) fail('повреждённые настройки RU-кэша.');
    const text = (x, max = 178) => typeof x === 'string' && x.length <= max && !bad.test(x) && !/[\r\n]/u.test(x);
    const named = x => text(x, 48);
    const time = x => Number.isSafeInteger(x) && x >= 0 && x < value.n;
    function map(wrapper, limit) {
        record(wrapper, 'Map RU-кэша');
        if (Object.keys(wrapper).length !== 1 || !Array.isArray(wrapper.mapEntries) || wrapper.mapEntries.length > limit) fail('повреждённый Map RU-кэша.');
        const result = new Map();
        for (const entry of wrapper.mapEntries) {
            if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string' || result.has(entry[0])) fail('повреждённая запись Map RU-кэша.');
            result.set(entry[0], entry[1]);
        }
        return result;
    }
    function set(wrapper, limit) {
        record(wrapper, 'Set RU-кэша');
        if (Object.keys(wrapper).length !== 1 || !Array.isArray(wrapper.setItems) || wrapper.setItems.length > limit ||
            wrapper.setItems.some(x => typeof x !== 'string') || new Set(wrapper.setItems).size !== wrapper.setItems.length) fail('повреждённый Set RU-кэша.');
        return new Set(wrapper.setItems);
    }
    const d = record(value.details, 'details RU-кэша'), c = record(value.clothes, 'clothes RU-кэша'), e = record(value.extra, 'extra RU-кэша');
    const details = map(d.byKey, 112), people = map(c.people, 12), ledger = map(e.ledger, 240);
    if (d.seq !== undefined && (!Number.isSafeInteger(d.seq) || d.seq < 0 || d.seq > Math.max(1, value.n) * 4400) ||
        d.lastActor !== undefined && !named(d.lastActor)) fail('повреждённые детали RU-кэша.');
    for (const [key, row] of details) {
        if (!text(key, 128) || !row || !text(row.s) || !named(row.actor) || !time(row.at) ||
            !Number.isSafeInteger(row.seq) || row.seq < 1 || row.seq > (d.seq || 0) ||
            !['prop', 'barrier', 'position', 'garment', 'view', 'space'].includes(row.kind) ||
            !Array.isArray(row.keys) || !row.keys.length || row.keys.length > 80 || !row.keys.includes(key) ||
            row.keys.some(x => !text(x, 128))) fail('повреждённая деталь RU-кэша.');
    }
    if (d.anchor !== undefined && d.anchor !== null && (!text(d.anchor.key, 128) || !named(d.anchor.actor) || !text(d.anchor.s) || !time(d.anchor.i))) fail('повреждённая привязка RU-кэша.');
    if (c.previous !== undefined && !named(c.previous) || c.priorMsg !== undefined && (!Number.isSafeInteger(c.priorMsg) || c.priorMsg < -2 || c.priorMsg > value.n)) fail('повреждённое состояние одежды RU-кэша.');
    const ids = new Set(layers.map(([id]) => id));
    for (const [actor, person] of people) {
        if (!named(actor) || !person) fail('повреждённый участник RU-кэша.');
        const on = map(person.on, ids.size), off = set(person.off, ids.size), above = map(person.above, ids.size), stamp = map(person.stamp, ids.size);
        for (const [id, flag] of on) if (!ids.has(id) || !['', 'расстёгнуто', 'застёгнуто'].includes(flag) || off.has(id) || !time(stamp.get(id))) fail('повреждённая одежда RU-кэша.');
        for (const id of off) if (!ids.has(id) || !time(stamp.get(id))) fail('повреждённая одежда RU-кэша.');
        for (const [id, at] of stamp) if (!ids.has(id) || !time(at)) fail('повреждённая дата RU-кэша.');
        const lowers = new Set();
        for (const [upper, lower] of above) {
            if (!on.has(upper) || !on.has(lower) || upper === lower || lowers.has(lower)) fail('повреждённые слои RU-кэша.');
            lowers.add(lower);
            const visited = new Set();
            let node = upper;
            while (above.has(node)) {
                if (visited.has(node)) fail('цикл в слоях RU-кэша.');
                visited.add(node); node = above.get(node);
            }
        }
    }
    if (e.prev !== undefined && !named(e.prev) || e.last !== undefined && e.last !== null &&
        (!text(e.last.id, 48) || !['', 'Л', 'П', '1', '2', 'обе'].includes(e.last.slot))) fail('повреждённые аксессуары RU-кэша.');
    for (const [key, row] of ledger) {
        if (!row || !named(row.actor) || !text(row.id, 48) || key !== row.actor + '/' + row.id || !text(row.tag, 48) ||
            !time(row.at) || row.previousSite !== undefined && !text(row.previousSite, 64)) fail('повреждённый аксессуар RU-кэша.');
        const slots = map(row.slots, 6);
        if (!slots.size) fail('пустой аксессуар RU-кэша.');
        for (const [slot, content] of slots) if (!['', 'Л', 'П', '1', '2', 'обе'].includes(slot) || !text(content, 96)) fail('повреждённый слот RU-кэша.');
    }
}

function selectedParts(parts, available) {
    if (parts !== undefined) record(parts, 'выбор разделов');
    const result = {};
    for (const key of PART_NAMES) {
        if (parts !== undefined && own(parts, key) && typeof parts[key] !== 'boolean') fail('неверный выбор разделов.');
        result[key] = parts === undefined ? !!available[key] : parts[key] === true;
        if (result[key] && !available[key]) fail('выбранный раздел недоступен. Сними его выбор.');
    }
    if (!Object.values(result).some(Boolean)) fail('выбери хотя бы один раздел.');
    return result;
}

function validateBackup(input, defaults = {}) {
    const backup = copyJson(input);
    record(backup, 'файл');
    if (backup.format !== FORMAT || backup.formatVersion !== FORMAT_VERSION) fail('неподдерживаемый формат или версия файла.');
    if (!Number.isSafeInteger(backup.schemaVersion) || backup.schemaVersion < 0 || backup.schemaVersion > SCHEMA_VERSION) fail('неподдерживаемая версия схемы памяти.');
    if (typeof backup.createdAt !== 'string' || !Number.isFinite(Date.parse(backup.createdAt))) fail('неверная дата резервной копии.');
    string(backup.sourceScope, 'sourceScope');
    if (typeof backup.secretsIncluded !== 'boolean') fail('неверный признак включения API-ключей.');
    if (own(backup, 'settings')) {
        validateSettings(backup.settings, defaults);
        if (!backup.secretsIncluded && [...SECRET_KEYS].some(key => own(backup.settings, key))) fail('API-ключи не соответствуют признаку secretsIncluded.');
    }
    if (backup.secretsIncluded && !own(backup, 'settings')) fail('раздел настроек с API-ключами отсутствует.');
    if (own(backup, 'memories')) validateMemories(backup.memories);
    if (own(backup, 'chat')) {
        const chat = record(backup.chat, 'чат');
        validateIdentity(chat.identity);
        if (!Number.isSafeInteger(chat.messageCount) || chat.messageCount < 0 ||
            typeof chat.fingerprint !== 'string' || !/^branch-v1:\d+:[0-9a-f]{1,8}:[0-9a-f]{1,8}$/u.test(chat.fingerprint) ||
            chat.fingerprint.split(':')[1] !== String(chat.messageCount)) fail('неверный отпечаток ветки чата.');
        validateMetadata(chat.metadata);
    }
    if (own(backup, 'localCache')) {
        const keys = new Set();
        for (const entry of array(backup.localCache, 'RU-кэш')) {
            record(entry, 'запись RU-кэша');
            const canonical = JSON.stringify(cacheKey(entry.key, backup.sourceScope));
            if (keys.has(canonical)) fail('повторяющийся ключ RU-кэша.');
            keys.add(canonical);
            cacheSnapshot(entry.value);
        }
    }
    if (!['settings', 'memories', 'chat', 'localCache'].some(key => own(backup, key))) fail('в файле нет разделов для восстановления.');
    return backup;
}

/** Return a checked, independent object. No runtime storage is touched. */
export function parseBackup(text, { defaults = {} } = {}) {
    return validateBackup(parseJson(text, 'файл', true), defaults);
}

function storageRead(storage, key) {
    try {
        if (!storage || typeof storage.getItem !== 'function') throw Error();
        const value = storage.getItem(key);
        if (value !== null && typeof value !== 'string') fail('хранилище вернуло некорректное значение.');
        return value;
    } catch { fail('не удалось прочитать хранилище браузера. Сними выбор RU-кэша.'); }
}

function dataProperty(object, key) {
    const descriptor = Object.getOwnPropertyDescriptor(object, key);
    if (!descriptor) return undefined;
    if (!own(descriptor, 'value') || !descriptor.enumerable) fail('недопустимое свойство настроек.');
    return descriptor.value;
}

/** Build a portable snapshot of the selected available sections. */
export function createBackup({ settings, context = {}, storage, defaults = {}, parts, includeSecrets = false, now } = {}) {
    if (typeof includeSecrets !== 'boolean') fail('неверно задан режим включения API-ключей.');
    record(settings, 'текущие настройки');
    const proto = Object.getPrototypeOf(settings);
    if (proto !== null && proto !== Object.prototype) fail('недопустимый тип настроек.');
    const identity = parts === undefined || parts.chat === true ? identityOf(context) : null;
    const selected = selectedParts(parts, { settings: true, memories: true, chat: !!identity, cache: !!storage });
    const sourceScope = selected.cache ? dataProperty(settings, 'ru_scene_scope') ?? '' : '';
    string(sourceScope, 'ru_scene_scope');
    let timestamp = typeof now === 'function' ? now() : now;
    if (timestamp === undefined) timestamp = Date.now();
    const date = new Date(timestamp);
    if (!Number.isFinite(date.getTime())) fail('неверная дата создания.');
    const backup = { format: FORMAT, formatVersion: FORMAT_VERSION, schemaVersion: SCHEMA_VERSION,
        createdAt: date.toISOString(), sourceScope, secretsIncluded: !!includeSecrets && selected.settings };
    if (selected.settings) {
        backup.settings = {};
        for (const key of Reflect.ownKeys(settings)) {
            if (typeof key !== 'string' || UNSAFE_KEYS.has(key)) fail('недопустимый ключ настроек.');
            if (!RESERVED_SETTINGS.has(key) && (includeSecrets || !SECRET_KEYS.has(key))) backup.settings[key] = dataProperty(settings, key);
        }
    }
    if (selected.memories) backup.memories = { characters: dataProperty(settings, 'characters') ?? {}, group_arcs: dataProperty(settings, 'group_arcs') ?? {} };
    if (selected.chat) {
        const chat = chatRows(context);
        backup.chat = { identity, messageCount: chat.length, fingerprint: fingerprint(chat),
            metadata: copyJson(context.chatMetadata?.smartMemory ?? {}, 'память чата') };
    }
    if (selected.cache) {
        backup.localCache = [];
        let keys;
        try {
            if (!Number.isSafeInteger(storage.length) || storage.length < 0 || storage.length > MAX_NODES || typeof storage.key !== 'function') throw Error();
            keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
        } catch { fail('не удалось просмотреть хранилище браузера. Сними выбор RU-кэша.'); }
        for (const key of keys) {
            if (typeof key !== 'string' || !key.startsWith(CACHE_PREFIX) || !sourceScope) continue;
            let keyParts;
            try { keyParts = JSON.parse(key.slice(CACHE_PREFIX.length)); } catch { continue; }
            // Never read another user's value, even if its key or value is malformed.
            if (!Array.isArray(keyParts) || keyParts[0] !== sourceScope) continue;
            cacheKey(key, sourceScope);
            const value = storageRead(storage, key);
            if (value === null) fail('RU-кэш изменился во время создания копии. Повтори экспорт.');
            backup.localCache.push({ key, value });
        }
    }
    return validateBackup(backup, defaults);
}

function freshScope() {
    if (!globalThis.crypto?.getRandomValues) fail('не удалось создать идентификатор локального хранилища.');
    return Array.from(globalThis.crypto.getRandomValues(new Uint32Array(4))).join('-');
}
function groupIds(context) {
    if (context.groups === undefined) return [];
    return array(context.groups, 'список групп').map(group => String(group?.id)).sort();
}
function metadataSnapshot(context) {
    return context.chatMetadata?.smartMemory === undefined ? undefined : copyJson(context.chatMetadata.smartMemory, 'текущая память чата');
}

const endpoint = value => typeof value === 'string' ? value.trim().replace(/\/+$/u, '') : '';

// Credentials belong to their destination endpoint. A settings-only import
// must not forward a retained local key to an address chosen by another file.
function protectCredentials(current, next, imported, includeSecrets, warnings) {
    const explicit = key => includeSecrets && own(imported, key);
    if (current.openai_compat_key && !explicit('openai_compat_key') &&
        endpoint(current.openai_compat_url) !== endpoint(next.openai_compat_url)) {
        next.openai_compat_key = '';
        warnings.push('API-ключ модели очищен: меняется адрес API. После импорта укажи ключ для нового адреса.');
    }
    const source = value => typeof value === 'string' && value ? value : 'ollama';
    if (current.embedding_api_key && !explicit('embedding_api_key') &&
        (endpoint(current.embedding_url) !== endpoint(next.embedding_url) ||
            source(current.embedding_source) !== source(next.embedding_source))) {
        next.embedding_api_key = '';
        warnings.push('API-ключ embeddings очищен: меняется адрес или источник embeddings. После импорта укажи ключ для нового источника.');
    }
}
function freeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        for (const child of Object.values(value)) freeze(child);
        Object.freeze(value);
    }
    return value;
}

/**
 * Prepare replacements only. Missing character/group records are retained;
 * a record supplied by the file replaces that record in full, without array merging.
 * The returned plan is frozen and has no references to live mutable data.
 */
export function prepareRestore(input, { settings, context = {}, storage, defaults = {}, parts, includeSecrets = false } = {}) {
    if (typeof includeSecrets !== 'boolean') fail('неверно задан режим включения API-ключей.');
    const backup = validateBackup(input, defaults);
    const selected = selectedParts(parts, { settings: own(backup, 'settings'), memories: own(backup, 'memories'),
        chat: own(backup, 'chat'), cache: own(backup, 'localCache') });
    const current = copyJson(record(settings, 'текущие настройки'));
    const beforeChat = metadataSnapshot(context);
    const nextSettings = copyJson(current);
    const sourceIdentity = identityOf(context);
    const rows = chatRows(context);
    const warnings = [];
    const summary = { settingsKeys: 0, characters: 0, groups: 0, longTermMemories: 0, sessionMemories: 0,
        cacheEntries: 0, missingGroups: [], secretsIncluded: false, chatIdentity: null };
    if (selected.settings) {
        for (const [key, value] of Object.entries(defaults)) {
            if (!RESERVED_SETTINGS.has(key) && !SECRET_KEYS.has(key) && !own(nextSettings, key)) nextSettings[key] = copyJson(value);
        }
        for (const [key, value] of Object.entries(backup.settings)) {
            if (SECRET_KEYS.has(key) && (!includeSecrets || !backup.secretsIncluded)) continue;
            nextSettings[key] = value;
            summary.settingsKeys++;
            if (SECRET_KEYS.has(key)) summary.secretsIncluded = true;
        }
        protectCredentials(current, nextSettings, backup.settings, includeSecrets && backup.secretsIncluded, warnings);
    }
    let destinationScope = current.ru_scene_scope ?? '';
    string(destinationScope, 'scope назначения');
    if (selected.cache && backup.localCache.length) {
        destinationScope ||= freshScope();
        nextSettings.ru_scene_scope = destinationScope;
    }
    const knownGroups = new Set(groupIds(context));
    if (selected.memories) {
        const characters = { ...record(current.characters ?? {}, 'текущие персонажи') };
        for (const [name, data] of Object.entries(backup.memories.characters)) {
            characters[name] = data;
            summary.characters++;
            summary.longTermMemories += data.memories?.length ?? 0;
        }
        if (own(current, 'characters') || summary.characters) nextSettings.characters = characters;
        const groups = { ...record(current.group_arcs ?? {}, 'текущие группы') };
        for (const [id, data] of Object.entries(backup.memories.group_arcs)) {
            if (!knownGroups.has(id)) { summary.missingGroups.push(id); continue; }
            groups[id] = data;
            summary.groups++;
        }
        if (own(current, 'group_arcs') || summary.groups) nextSettings.group_arcs = groups;
        if (summary.missingGroups.length) warnings.push(`Пропущены арки отсутствующих групп: ${summary.missingGroups.length}. Сначала перенеси эти группы в SillyTavern.`);
    }
    let nextChat;
    if (selected.chat) {
        if (!sameIdentity(identityOf(context, true), backup.chat.identity)) {
            fail('память относится к другому чату или персонажу. Открой исходный чат либо сними выбор памяти текущего чата.');
        }
        if (rows.length < backup.chat.messageCount || fingerprint(rows, backup.chat.messageCount) !== backup.chat.fingerprint) {
            fail('ветка чата не совпадает с резервной копией. Восстанови исходную историю либо сними выбор памяти текущего чата.');
        }
        nextChat = backup.chat.metadata;
        summary.chatIdentity = backup.chat.identity;
        summary.sessionMemories = nextChat.sessionMemories?.length ?? 0;
    }
    const storageWrites = [], beforeStorage = [];
    if (selected.cache) {
        try { if (!storage || typeof storage.getItem !== 'function') throw Error(); }
        catch { fail('хранилище браузера недоступно. Сними выбор RU-кэша.'); }
        for (const entry of backup.localCache) {
            const keyParts = cacheKey(entry.key, backup.sourceScope);
            keyParts[0] = destinationScope;
            const key = CACHE_PREFIX + JSON.stringify(keyParts);
            beforeStorage.push({ key, value: storageRead(storage, key) });
            storageWrites.push({ key, value: entry.value });
        }
        summary.cacheEntries = storageWrites.length;
    }
    const plan = freeze({ parts: selected, nextSettings, nextChat, storageWrites,
        before: { settings: current, chat: beforeChat, storage: beforeStorage }, summary, warnings });
    planGuards.set(plan, { settingsReference: settings, metadataReference: context.chatMetadata,
        chatReference: context.chat, identity: JSON.stringify(sourceIdentity),
        branch: fingerprint(rows), groups: JSON.stringify(groupIds(context)), storage,
        settingsText: JSON.stringify(current), metadataText: JSON.stringify(beforeChat) });
    return plan;
}

/** Recheck immediately before the caller applies the plan. Does not write. */
export function validatePlan(plan, { settings, context = {}, storage } = {}) {
    const guard = planGuards.get(plan);
    if (!guard) fail('неизвестный план восстановления. Подготовь его заново.');
    const stale = () => fail('данные изменились после предпросмотра. Подготовь восстановление заново.');
    if (settings !== guard.settingsReference || context.chatMetadata !== guard.metadataReference || context.chat !== guard.chatReference ||
        JSON.stringify(identityOf(context)) !== guard.identity || fingerprint(chatRows(context)) !== guard.branch ||
        JSON.stringify(groupIds(context)) !== guard.groups || JSON.stringify(copyJson(settings)) !== guard.settingsText ||
        JSON.stringify(metadataSnapshot(context)) !== guard.metadataText) stale();
    if (plan.parts.cache) {
        if (storage !== guard.storage) stale();
        for (const entry of plan.before.storage) if (storageRead(storage, entry.key) !== entry.value) stale();
    }
    return true;
}
