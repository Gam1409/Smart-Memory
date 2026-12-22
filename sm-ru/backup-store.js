// SPDX-License-Identifier: AGPL-3.0-or-later
// Apply a validated restore plan through explicitly supplied host persistence.
import { validatePlan } from './backup.js';

const active = new WeakSet();
const own = (value, key) => Object.hasOwn(value, key);
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const messages = Object.freeze({
    busy: 'Дождись завершения текущей операции Smart Memory и повтори импорт.',
    stale: 'Данные или выбранный чат изменились после предпросмотра. Подготовь импорт заново.',
    host: 'Сохранение и проверка данных сейчас недоступны. Импорт не применён.',
    prepare: 'Не удалось подготовить Smart Memory к восстановлению. Импорт не применён.',
    failed: 'Восстановление не удалось сохранить. Исходные данные возвращены.',
    context: 'Во время восстановления изменился чат или его данные. Исходные данные возвращены.',
    partial: 'Восстановление прервано; полный откат не подтверждён. Сохрани текущие данные отдельно и проверь их перед повторным импортом.',
});

/** Host exceptions can contain API keys or response bodies; never expose them. */
export class BackupApplyError extends Error {
    constructor(reason = 'failed', rollbackComplete = true) {
        const safeReason = own(messages, reason) ? reason : 'failed';
        super(messages[rollbackComplete ? safeReason : 'partial']);
        this.name = 'BackupApplyError';
        this.code = 'SMART_MEMORY_BACKUP_APPLY';
        this.reason = rollbackComplete ? safeReason : 'partial';
        this.rollbackComplete = Boolean(rollbackComplete);
    }
}

function equal(left, right) {
    try { return JSON.stringify(left) === JSON.stringify(right); }
    catch { return false; }
}

function sameProperty(value, snapshot, key) {
    return own(value, key) === own(snapshot, key) && equal(value[key], snapshot[key]);
}

function setProperty(value, snapshot, key) {
    if (own(snapshot, key)) value[key] = clone(snapshot[key]);
    else delete value[key];
}

function identity(context) {
    const group = context.groupId !== undefined && context.groupId !== null && context.groupId !== '';
    return JSON.stringify([context.chatId || context.getCurrentChatId?.() || null,
        group ? String(context.groupId) : null,
        group ? null : context.characters?.[context.characterId]?.avatar ?? null]);
}

function branch(context) {
    return JSON.stringify((context.chat ?? []).map(row => [typeof row?.mes === 'string' ? row.mes : '',
        typeof row?.name === 'string' ? row.name : '', !!row?.is_user, !!row?.is_system]));
}

function groups(context) { return JSON.stringify((context.groups ?? []).map(group => String(group?.id)).sort()); }

/**
 * Persist only changed stores. saveSettings() and saveMetadata(originalContext)
 * are followed by verifySettings(expected) and verifyChat(expected, context).
 * A verifier must return true: a resolved host save alone is not confirmation.
 */
export async function applyRestore(plan, { settings, getContext, storage, isBusy = () => false,
    beforeApply = () => {}, saveSettings, saveMetadata, verifySettings, verifyChat } = {}) {
    let locked = false;
    let context, metadata, contextId, contextBranch, contextGroups;
    let settingKeys = [], cacheChanges = [], chatChanged = false, chatHadKey = false;
    const touchedSettings = new Set(), touchedCache = [];
    let touchedChat = false, settingsMutated = false, chatMutated = false;

    const sameContext = () => {
        try {
            const current = getContext();
            return current?.chatMetadata === metadata && current?.chat === context.chat
                && identity(current) === contextId && branch(current) === contextBranch && groups(current) === contextGroups;
        } catch { return false; }
    };
    const currentChat = () => metadata?.smartMemory;
    const chatIsBefore = () => own(metadata, 'smartMemory') === chatHadKey && equal(currentChat(), plan.before.chat);
    const assertContext = () => {
        if (!sameContext()) throw new BackupApplyError('context');
        if (isBusy()) throw new BackupApplyError('context');
    };
    const assertApplied = () => {
        assertContext();
        if (!equal(settings, plan.nextSettings)
            || !equal(currentChat(), plan.parts.chat ? plan.nextChat : plan.before.chat)) {
            throw new BackupApplyError('context');
        }
        for (const entry of plan.storageWrites) {
            if (storage.getItem(entry.key) !== entry.value) throw new BackupApplyError('context');
        }
    };
    const writeCache = (key, value) => {
        if (value === null) storage.removeItem(key);
        else storage.setItem(key, value);
    };

    // Undo only values still belonging to this transaction. A later edit is kept
    // and reported as a partial rollback, even if other stores can be restored.
    const rollback = async () => {
        let complete = true, settingsRestored = true, chatRestored = true;
        for (const key of touchedSettings) {
            try {
                if (sameProperty(settings, plan.before.settings, key)) continue;
                if (!sameProperty(settings, plan.nextSettings, key)) { complete = false; settingsRestored = false; continue; }
                setProperty(settings, plan.before.settings, key);
                if (!sameProperty(settings, plan.before.settings, key)) { complete = false; settingsRestored = false; }
            } catch { complete = false; settingsRestored = false; }
        }
        if (touchedChat) {
            try {
                if (!chatIsBefore()) {
                    if (!own(metadata, 'smartMemory') || !equal(currentChat(), plan.nextChat)) {
                        complete = false; chatRestored = false;
                    } else {
                        if (chatHadKey) metadata.smartMemory = clone(plan.before.chat);
                        else delete metadata.smartMemory;
                        if (!chatIsBefore()) { complete = false; chatRestored = false; }
                    }
                }
            } catch { complete = false; chatRestored = false; }
        }
        for (const entry of [...touchedCache].reverse()) {
            try {
                const current = storage.getItem(entry.key);
                if (current === entry.before) continue;
                if (current !== entry.value) { complete = false; continue; }
                writeCache(entry.key, entry.before);
                if (storage.getItem(entry.key) !== entry.before) complete = false;
            } catch { complete = false; }
        }

        if (settingsMutated) {
            try {
                // Include preserved concurrent edits in the expected save, without
                // assigning another full snapshot over the live settings object.
                const expected = clone(settings);
                await saveSettings();
                if (!equal(settings, expected) || await verifySettings(expected) !== true || !equal(settings, expected)) complete = false;
            } catch { complete = false; }
            if (!settingsRestored) complete = false;
        }
        if (chatMutated && chatRestored) {
            if (sameContext()) {
                try {
                    if (!chatIsBefore()) complete = false;
                    else {
                        await saveMetadata(context);
                        if (!sameContext() || !chatIsBefore()
                            || await verifyChat(clone(plan.before.chat), context) !== true
                            || !sameContext() || !chatIsBefore()) complete = false;
                    }
                } catch { complete = false; }
            // Another host autosave may have persisted the temporary metadata
            // during an earlier await, even before our own saveMetadata call.
            } else complete = false;
        }
        if (settingsMutated && !equal(settings, plan.before.settings)) complete = false;
        if (touchedChat && !chatIsBefore()) complete = false;
        for (const entry of touchedCache) {
            try { if (storage.getItem(entry.key) !== entry.before) complete = false; }
            catch { complete = false; }
        }
        return complete;
    };

    try {
        if (!settings || typeof settings !== 'object' || typeof getContext !== 'function'
            || typeof isBusy !== 'function' || typeof beforeApply !== 'function') throw new BackupApplyError('host');
        if (active.has(settings) || isBusy()) throw new BackupApplyError('busy');
        active.add(settings); locked = true;
        try {
            context = getContext();
            validatePlan(plan, { settings, context, storage });
        } catch { throw new BackupApplyError('stale'); }
        metadata = context.chatMetadata;
        contextId = identity(context); contextBranch = branch(context); contextGroups = groups(context);
        settingKeys = [...new Set([...Object.keys(plan.before.settings), ...Object.keys(plan.nextSettings)])]
            .filter(key => !sameProperty(plan.before.settings, plan.nextSettings, key));
        chatHadKey = metadata !== null && typeof metadata === 'object' && own(metadata, 'smartMemory');
        chatChanged = plan.parts.chat && !equal(plan.before.chat, plan.nextChat);
        const beforeStorage = new Map(plan.before.storage.map(entry => [entry.key, entry.value]));
        cacheChanges = plan.storageWrites.filter(entry => entry.value !== beforeStorage.get(entry.key))
            .map(entry => ({ ...entry, before: beforeStorage.get(entry.key) }));
        if (settingKeys.length && (typeof saveSettings !== 'function' || typeof verifySettings !== 'function')
            || chatChanged && (typeof saveMetadata !== 'function' || typeof verifyChat !== 'function'
                || !metadata || typeof metadata !== 'object' || Array.isArray(metadata))
            || cacheChanges.length && (!storage || typeof storage.setItem !== 'function' || typeof storage.removeItem !== 'function')) {
            throw new BackupApplyError('host');
        }
        const changed = { settings: settingKeys.length > 0, chat: chatChanged, cache: cacheChanges.length };
        if (!changed.settings && !changed.chat && !changed.cache) return { applied: true, changed };
        try {
            const result = beforeApply();
            if (result && typeof result.then === 'function') {
                Promise.resolve(result).catch(() => {});
                throw new Error();
            }
        } catch { throw new BackupApplyError('prepare'); }
        try { validatePlan(plan, { settings, context: getContext(), storage }); }
        catch { throw new BackupApplyError('stale'); }
        assertContext();

        // Browser storage is synchronous. Fail quota checks before mutating the
        // live settings or chat, retaining exact original strings for rollback.
        for (const entry of cacheChanges) {
            if (storage.getItem(entry.key) !== entry.before) throw new BackupApplyError('stale');
            touchedCache.push(entry);
            writeCache(entry.key, entry.value);
            if (storage.getItem(entry.key) !== entry.value) throw new Error();
        }
        for (const key of settingKeys) {
            touchedSettings.add(key);
            setProperty(settings, plan.nextSettings, key);
            settingsMutated = true;
        }
        if (chatChanged) {
            touchedChat = true;
            metadata.smartMemory = clone(plan.nextChat);
            chatMutated = true;
        }
        assertApplied();
        if (changed.settings) {
            assertApplied();
            await saveSettings();
            assertApplied();
            if (await verifySettings(clone(plan.nextSettings)) !== true) throw new Error();
            assertApplied();
        }
        if (changed.chat) {
            assertApplied();
            await saveMetadata(context);
            assertApplied();
            if (await verifyChat(clone(plan.nextChat), context) !== true) throw new Error();
            assertApplied();
        }
        return { applied: true, changed };
    } catch (error) {
        const touched = touchedSettings.size > 0 || touchedChat || touchedCache.length > 0;
        let complete = true;
        if (touched) {
            try { complete = await rollback(); } catch { complete = false; }
        }
        const reason = error instanceof BackupApplyError ? error.reason : touched ? 'failed' : 'host';
        throw new BackupApplyError(reason, complete);
    } finally {
        if (locked) active.delete(settings);
    }
}
