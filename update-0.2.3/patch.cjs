// SPDX-License-Identifier: AGPL-3.0-or-later
// Offline incremental installer: Smart Memory RU 0.2.3 -> 0.2.4, Node.js 20+.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const manifest = require('./files.json');
const { join, resolve, dirname } = path;
const BACKUP = '.ru-scene-backup-0.2.4';
const BASELINE_FILES = [
    'arcs.js', 'canon.js', 'compaction.js', 'constants.js', 'continuity.js',
    'embeddings.js', 'epistemic.js', 'generate.js', 'graph-migration.js', 'index.js',
    'logging.js', 'longterm.js', 'macros.js', 'manifest.json', 'memory-utils.js',
    'model-test.js', 'parsers.js', 'profiles.js', 'prompts.js', 'recap.js', 'scenes.js',
    'session.js', 'settings.html', 'settings.js', 'similarity.js', 'sm-ru/bridge.js',
    'sm-ru/engine.js', 'sm-ru/memory.js', 'sm-ru/priority.js', 'sm-ru/transport.js',
    'sm-ru/backup.js', 'sm-ru/backup-ui.js', 'sm-ru/backup-store.js',
    'state-ledger.js', 'trim-stats.js', 'unified-inject.js', 'ui.js', 'style.css',
];
const REQUIRED_EDITS = new Set(['manifest.json', 'settings.html', 'settings.js', 'style.css', 'sm-ru/backup-ui.js']);
const EDITED_FILES = new Set([...REQUIRED_EDITS, 'index.js', 'ui.js', 'state-ledger.js']);
const NEW_FILES = new Set();
function resultText(stream, code, message) {
    return stream.isTTY && !process.env.NO_COLOR ? '\x1b[' + code + 'm' + message + '\x1b[0m' : message;
}
const success = message => console.log(resultText(process.stdout, 92, message));
const exists = target => {
    try { fs.lstatSync(target); return true; }
    catch (error) { if (error.code === 'ENOENT') return false; throw error; }
};
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const digest = data => hash(Buffer.from(data.toString('utf8').replace(/\r\n/g, '\n')));
const validHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const fail = message => { throw Error(message); };
const sameNames = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

function noLinks(target) {
    let current = resolve(target);
    for (;;) {
        if (exists(current) && fs.lstatSync(current).isSymbolicLink()) {
            fail('Ссылки и junction не поддерживаются: ' + current);
        }
        const parent = dirname(current);
        if (parent === current) break;
        current = parent;
    }
}

function directory(target) {
    noLinks(target);
    if (!exists(target) || !fs.lstatSync(target).isDirectory()) fail('Ожидался каталог: ' + target);
}

function file(target) {
    noLinks(target);
    if (!exists(target) || !fs.lstatSync(target).isFile()) fail('Ожидался обычный файл: ' + target);
}

function ordinary(target) {
    file(target);
    return fs.readFileSync(target);
}

function verified(target, expected) {
    const data = ordinary(target);
    if (digest(data) !== expected) fail('Другая версия или ручные изменения: ' + target);
    return data;
}

function validateManifest() {
    if (Number(process.versions.node.split('.')[0]) < 20) fail('Нужен Node.js 20 или новее.');
    if (manifest.version !== '0.2.4' || manifest.from !== '0.2.3'
        || !manifest.files || typeof manifest.files !== 'object' || Array.isArray(manifest.files)
        || 'plugin' in manifest || 'pluginFiles' in manifest) fail('Неизвестный формат пакета 0.2.4.');
    for (const name of BASELINE_FILES) {
        if (!manifest.files[name] || !validHash(manifest.files[name].before)) {
            fail('Неполный список исходных файлов 0.2.3: ' + name);
        }
    }
    for (const [name, value] of Object.entries(manifest.files)) {
        if (!value || !validHash(value.after) || (value.before !== null && !validHash(value.before))
            || (!BASELINE_FILES.includes(name) && (!NEW_FILES.has(name) || value.before !== null))
            || (value.before !== value.after && value.before !== null && !EDITED_FILES.has(name))) {
            fail('Некорректная запись или недопустимое изменение в manifest: ' + name);
        }
    }
    for (const name of REQUIRED_EDITS) {
        if (manifest.files[name].before === manifest.files[name].after) fail('Пакет 0.2.4 не подготовлен: ' + name);
    }
}

function looksLikeAddon(folder) {
    return ['manifest.json', 'state-ledger.js', 'settings.js', 'ui.js', 'graph-migration.js']
        .every(name => exists(join(folder, name)));
}

function choose(input) {
    if (!input) fail('Укажи папку SillyTavern или установленного Smart-Memory.');
    const start = resolve(input.trim().replace(/^"|"$/g, ''));
    directory(start);
    let found;
    if (looksLikeAddon(start)) {
        found = [start];
    } else {
        const candidates = new Set([join(start, 'Smart-Memory'),
            join(start, 'public', 'scripts', 'extensions', 'third-party', 'Smart-Memory')]);
        const data = join(start, 'data');
        if (exists(data)) {
            directory(data);
            for (const entry of fs.readdirSync(data, { withFileTypes: true })) {
                if (entry.isDirectory()) candidates.add(join(data, entry.name, 'extensions', 'Smart-Memory'));
            }
        }
        found = [...candidates].filter(looksLikeAddon);
    }
    if (found.length !== 1) fail('Не найдена единственная установка. Укажи точную папку Smart-Memory.');
    const extension = found[0];
    directory(extension);
    if (path.basename(extension).toLowerCase() !== 'smart-memory') fail('Ожидается каталог Smart-Memory.');
    directory(join(extension, 'sm-ru'));
    return extension;
}

function listTree(folder, prefix = '', result = { files: [], directories: [] }) {
    directory(folder);
    for (const item of fs.readdirSync(folder, { withFileTypes: true })) {
        const target = join(folder, item.name);
        const name = prefix + item.name;
        if (item.isSymbolicLink()) fail('Ссылка в каталоге патча: ' + target);
        if (item.isDirectory()) {
            result.directories.push(name);
            listTree(target, name + '/', result);
        } else if (item.isFile()) result.files.push(name);
        else fail('Необычный тип файла: ' + target);
    }
    return result;
}

function rejectUnknownRuFiles(extension) {
    const permitted = new Set(Object.keys(manifest.files).filter(name => name.startsWith('sm-ru/')).map(name => name.slice(6)));
    for (const name of listTree(join(extension, 'sm-ru')).files) {
        if (!permitted.has(name) && /\.(?:[cm]?js|json|html)$/i.test(name)) fail('Неизвестный файл кода в sm-ru: ' + name);
    }
}

function modeOf(target) { return fs.statSync(target).mode & 0o777; }

function replace(target, data, mode) {
    const temporary = target + '.tmp-' + crypto.randomUUID();
    try {
        fs.writeFileSync(temporary, data, { flag: 'wx', mode });
        fs.chmodSync(temporary, mode);
        fs.renameSync(temporary, target);
    } finally {
        if (exists(temporary)) fs.unlinkSync(temporary);
    }
}

function createParents(target, created) {
    const parent = dirname(target);
    if (exists(parent)) { directory(parent); return; }
    createParents(parent, created);
    fs.mkdirSync(parent);
    created.push(parent);
}

function removeEmpty(folders) {
    for (const folder of [...new Set(folders)].sort((a, b) => b.length - a.length)) {
        if (exists(folder)) {
            directory(folder);
            if (fs.readdirSync(folder).length === 0) fs.rmdirSync(folder);
        }
    }
}

function transact(changes) {
    // Recheck the captured source before the first write, including a new-path collision.
    for (const change of changes) {
        if (change.prev === null ? exists(change.path) : !ordinary(change.path).equals(change.prev)) {
            fail('Файл изменился во время подготовки: ' + change.path);
        }
    }
    const attempted = [];
    try {
        for (const change of changes) {
            attempted.push(change);
            if (change.next === null) {
                if (exists(change.path)) fs.unlinkSync(change.path);
            } else replace(change.path, change.next, change.nextMode);
        }
        for (const change of changes) {
            if (change.next === null ? exists(change.path) : !ordinary(change.path).equals(change.next)) {
                fail('Не прошла итоговая проверка файла: ' + change.path);
            }
        }
    } catch (error) {
        let rollbackError;
        for (const change of attempted.reverse()) {
            try {
                if (change.prev === null) {
                    if (exists(change.path)) fs.unlinkSync(change.path);
                } else replace(change.path, change.prev, change.prevMode);
            } catch (failure) { rollbackError ??= failure; }
        }
        if (rollbackError) {
            error.rollbackIncomplete = true;
            error.message += '\nНе все файлы удалось вернуть. Резервная копия сохранена; повтори restore после устранения ошибки доступа.';
        }
        throw error;
    }
}

function cleanupBackup(backup, files) {
    const dirs = [backup];
    for (const name of files) {
        const target = join(backup, name);
        if (exists(target)) { file(target); fs.unlinkSync(target); }
        let parent = dirname(target);
        while (parent.startsWith(backup + path.sep)) { dirs.push(parent); parent = dirname(parent); }
    }
    removeEmpty(dirs);
}

function expectedBackupDirs(names) {
    const result = new Set();
    for (const name of names) {
        let parent = path.posix.dirname(name);
        while (parent !== '.') { result.add(parent); parent = path.posix.dirname(parent); }
    }
    return [...result];
}

function parseArgs() {
    const [, , command, input, ...extra] = process.argv;
    if (!['check', 'install', 'restore'].includes(command) || extra.length) {
        fail('node patch.cjs check|install|restore "папка SillyTavern или Smart-Memory"');
    }
    return { command, input };
}

function main() {
    validateManifest();
    const args = parseArgs();
    const extension = choose(args.input);
    const backup = join(extension, BACKUP);
    const restoring = args.command === 'restore';
    const changedNames = Object.keys(manifest.files).filter(name => manifest.files[name].before !== manifest.files[name].after).sort();
    const originalNames = changedNames.filter(name => manifest.files[name].before !== null);
    const backupNames = ['install.json', ...originalNames.map(name => 'files/' + name)];
    const packageHash = hash(Buffer.from(JSON.stringify(manifest)));
    rejectUnknownRuFiles(extension);
    console.log('Smart Memory: ' + extension);
    const changes = [];
    let receipt;

    if (restoring) {
        directory(backup);
        try { receipt = JSON.parse(ordinary(join(backup, 'install.json')).toString('utf8')); }
        catch { fail('Не читается описание резервной копии 0.2.4.'); }
        if (!receipt || receipt.version !== '0.2.4' || receipt.from !== '0.2.3'
            || receipt.packageHash !== packageHash || !Array.isArray(receipt.changedNames)
            || !sameNames(receipt.changedNames, changedNames) || !receipt.originals
            || !sameNames(Object.keys(receipt.originals), originalNames)) {
            fail('Резервная копия не соответствует этому пакету 0.2.4.');
        }
        const actual = listTree(backup);
        if (!sameNames(actual.files, backupNames) || !sameNames(actual.directories, expectedBackupDirs(backupNames))) {
            fail('Неожиданные файлы или каталоги в резервной копии; автоматическое удаление остановлено.');
        }
        for (const name of originalNames) {
            const value = receipt.originals[name];
            if (!value || !validHash(value.sha256) || !Number.isInteger(value.mode) || value.mode < 0 || value.mode > 0o777) {
                fail('Некорректное описание исходного файла: ' + name);
            }
        }
    } else if (exists(backup)) {
        fail('Уже существует резервная копия 0.2.4. Для отката используй restore.cmd этого пакета.');
    }

    for (const [name, value] of Object.entries(manifest.files)) {
        const target = join(extension, name);
        if (value.before === value.after) { verified(target, value.before); continue; }
        let prev, next, nextMode;
        if (restoring) {
            prev = exists(target) ? ordinary(target) : null;
            if (prev === null ? value.before !== null : ![value.before, value.after].includes(digest(prev))) {
                fail('Файл изменён после установки 0.2.4: ' + target);
            }
            next = value.before === null ? null : verified(join(backup, 'files', name), value.before);
            if (next !== null && hash(next) !== receipt.originals[name].sha256) {
                fail('Исходные байты резервной копии изменены: ' + name);
            }
            nextMode = next === null ? null : receipt.originals[name].mode;
        } else {
            if (value.before === null && exists(target)) fail('Уже существует новый файл: ' + target);
            prev = value.before === null ? null : verified(target, value.before);
            next = verified(join(__dirname, '..', name), value.after);
            nextMode = prev === null ? 0o644 : modeOf(target);
        }
        changes.push({ path: target, name, prev, next, prevMode: prev === null ? null : modeOf(target), nextMode });
    }

    if (args.command === 'check') {
        success('Версия 0.2.3 и контрольные суммы всех ' + BASELINE_FILES.length + ' известных файлов совпадают.');
        console.log('Подготовлены ' + changedNames.length + ' обновляемых и новых файлов расширения. Файлы не изменены.');
        return;
    }

    const created = [];
    if (!restoring) {
        receipt = { version: '0.2.4', from: '0.2.3', packageHash, changedNames,
            originals: Object.fromEntries(changes.filter(change => change.prev !== null)
                .map(change => [change.name, { sha256: hash(change.prev), mode: change.prevMode }])) };
        try {
            fs.mkdirSync(backup); created.push(backup);
            for (const change of changes) if (change.prev !== null) {
                const target = join(backup, 'files', change.name);
                createParents(target, created);
                fs.writeFileSync(target, change.prev, { flag: 'wx', mode: change.prevMode });
                if (!ordinary(target).equals(change.prev)) fail('Не удалось проверить резервную копию: ' + change.name);
            }
            const receiptData = Buffer.from(JSON.stringify(receipt, null, 2) + '\n');
            fs.writeFileSync(join(backup, 'install.json'), receiptData, { flag: 'wx' });
            if (!ordinary(join(backup, 'install.json')).equals(receiptData)) fail('Не удалось проверить описание резервной копии.');
            for (const change of changes) if (change.next !== null) createParents(change.path, created);
        } catch (error) {
            if (created.includes(backup)) cleanupBackup(backup, backupNames);
            removeEmpty(created);
            throw error;
        }
    }

    try { transact(changes); }
    catch (error) {
        if (!restoring && !error.rollbackIncomplete) {
            cleanupBackup(backup, backupNames);
            removeEmpty(created);
        }
        throw error;
    }

    if (restoring) {
        cleanupBackup(backup, backupNames);
        success('Восстановлен код 0.2.3 из резервной копии. Обнови страницы SillyTavern на устройствах.');
    } else {
        success('Установлен патч 0.2.4 поверх 0.2.3.');
        console.log('Резервная копия: ' + backup);
        console.log('Обнови страницы SillyTavern на ПК и телефоне.');
    }
}

try { main(); }
catch (error) { console.error(resultText(process.stderr, 91, 'Остановлено. ' + error.message)); process.exitCode = 1; }
