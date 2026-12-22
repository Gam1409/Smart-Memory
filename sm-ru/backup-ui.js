// SPDX-License-Identifier: AGPL-3.0-or-later
// Smart Memory RU — explicit, user-triggered JSON backup controls.
import { BackupError, createBackup, parseBackup, prepareRestore } from './backup.js';
import { BackupApplyError, applyRestore } from './backup-store.js';

const MAX_FILE_BYTES = 32 * 1024 * 1024;
const labels = Object.freeze({
  settings: 'Настройки',
  memories: 'Память персонажей и групп',
  chat: 'Память открытого чата',
  cache: 'Локальный кэш',
});

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function safeMessage(error) {
  if (error instanceof BackupError || error instanceof BackupApplyError) return error.message;
  return 'Не удалось обработать резервную копию. Проверь файл и соединение с SillyTavern.';
}

function sameJSON(left, right) {
  if (left === right) return true;
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  const keys = Object.keys(left), other = Object.keys(right);
  return keys.length === other.length && keys.every(key => Object.hasOwn(right, key) && sameJSON(left[key], right[key]));
}

/** Native save helpers may swallow errors; read the same namespace back before reporting success. */
export function createPersistence({ getRequestHeaders, fetchImpl = globalThis.fetch }) {
  async function post(url, body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetchImpl(url, {
        method: 'POST', credentials: 'same-origin', mode: 'same-origin', redirect: 'error',
        cache: 'no-store', headers: getRequestHeaders(), body: JSON.stringify(body), signal: controller.signal,
      });
      if (!response.ok) throw new Error('Verification unavailable');
      return await response.json();
    } finally { clearTimeout(timer); }
  }
  return {
    async verifySettings(expected) {
      const data = await post('/api/settings/get', {});
      const saved = typeof data?.settings === 'string' ? JSON.parse(data.settings) : data?.settings;
      if (!sameJSON(saved?.extension_settings?.smart_memory, expected)) throw new Error('Settings verification failed');
      return true;
    },
    async verifyChat(expected, context) {
      const group = context.groupId !== undefined && context.groupId !== null && context.groupId !== '';
      const chatId = context.chatId ?? context.getCurrentChatId?.();
      const avatar = context.characters?.[context.characterId]?.avatar;
      if (!chatId || (!group && !avatar)) throw new Error('Chat identity unavailable');
      const data = await post(group ? '/api/chats/group/get' : '/api/chats/get', group
        ? { id: chatId } : { file_name: chatId, avatar_url: avatar });
      if (!Array.isArray(data) || !sameJSON(data[0]?.chat_metadata?.smartMemory, expected)) {
        throw new Error('Chat verification failed');
      }
      return true;
    },
  };
}

/** host supplies only public ST operations; no model is called by the backup controls. */
export function bindBackupUI(host) {
  const section = document.getElementById('sm_ru_backup');
  if (!section || section.dataset.bound === 'true') return;
  section.dataset.bound = 'true';
  const status = section.querySelector('#sm_ru_backup_status');
  const fileInput = section.querySelector('#sm_ru_backup_file');
  const exportButton = section.querySelector('#sm_ru_export');
  const importButton = section.querySelector('#sm_ru_import');
  const keyCheckbox = section.querySelector('#sm_ru_backup_keys');
  const options = Object.fromEntries(Object.keys(labels).map(key => [key, section.querySelector(`#sm_ru_backup_${key}`)]));
  const persistence = createPersistence(host);
  let busy = false;
  let downloadUrl = null;

  function storage() {
    try { return host.storage ?? globalThis.localStorage; } catch { return undefined; }
  }
  function selectedParts() { return Object.fromEntries(Object.entries(options).map(([key, element]) => [key, element.checked])); }
  function message(text, outcome = null) {
    status.replaceChildren(node('span', text));
    if (outcome) status.dataset.smResult = outcome;
    else delete status.dataset.smResult;
  }
  function requireIdle() {
    if (busy || host.isBusy?.() || host.getContext()?.isGenerating?.()) {
      throw new BackupError('Дождись завершения генерации и операций Smart Memory, затем повтори.');
    }
  }
  function setBusy(value) {
    busy = value;
    exportButton.disabled = value;
    importButton.disabled = value;
    fileInput.disabled = value;
  }
  function download(backup) {
    const text = JSON.stringify(backup, null, 2);
    if (new TextEncoder().encode(text).length > MAX_FILE_BYTES) throw new BackupError('Копия больше 32 МиБ. Выбери меньше разделов.');
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    downloadUrl = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }));
    const name = 'Smart-Memory-Backup-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
    const link = node('a', 'Скачать JSON ещё раз');
    link.href = downloadUrl;
    link.download = name;
    message('Копия подготовлена. ', 'success');
    status.append(link);
    // Keep an explicit link for mobile browsers that do not start a programmatic download.
    link.click();
  }

  options.settings.addEventListener('change', () => {
    keyCheckbox.disabled = !options.settings.checked;
    if (keyCheckbox.disabled) keyCheckbox.checked = false;
  });
  exportButton.addEventListener('click', () => {
    try {
      requireIdle();
      const parts = selectedParts();
      const context = host.getContext();
      if (!context.chatId && !context.getCurrentChatId?.()) parts.chat = false;
      const backup = createBackup({ settings: host.getSettings(), context, storage: storage(),
        defaults: host.defaults, parts, includeSecrets: keyCheckbox.checked });
      download(backup);
    } catch (error) { message(safeMessage(error), 'error'); }
  });
  importButton.addEventListener('click', () => {
    try { requireIdle(); fileInput.click(); }
    catch (error) { message(safeMessage(error), 'error'); }
  });

  async function chooseRestore(backup) {
    const box = node('div', undefined, 'sm-ru-backup-preview');
    box.style.textAlign = 'left';
    box.append(node('h3', 'Импорт Smart Memory'));
    const date = new Date(backup.createdAt);
    box.append(node('p', 'Копия: ' + (Number.isNaN(date.getTime()) ? 'дата не указана' : date.toLocaleString())));
    if (backup.chat) box.append(node('p', 'Чат в файле: ' + backup.chat.identity.chatId));
    const target = host.getContext();
    box.append(node('p', 'Открытый чат: ' + (target.chatId ?? target.getCurrentChatId?.() ?? 'не выбран')));
    const checks = {};
    let chatError = '';
    if (Object.hasOwn(backup, 'chat')) {
      try { prepareRestore(backup, { settings: host.getSettings(), context: target, storage: storage(), defaults: host.defaults, parts: { chat: true } }); }
      catch (error) { chatError = safeMessage(error); }
    }
    for (const [part, label] of Object.entries(labels)) {
      const available = Object.hasOwn(backup, part === 'cache' ? 'localCache' : part);
      const row = node('label', undefined, 'checkbox_label');
      const check = document.createElement('input');
      check.type = 'checkbox'; check.dataset.part = part;
      check.disabled = !available || (part === 'chat' && !!chatError);
      check.checked = !check.disabled;
      checks[part] = check;
      row.append(check, node('span', label + (!available ? ' — нет в файле' : '')));
      box.append(row);
    }
    if (chatError) {
      const mismatch = node('p', chatError);
      mismatch.dataset.smResult = 'error';
      box.append(mismatch);
    }
    const secrets = document.createElement('input');
    secrets.type = 'checkbox'; secrets.dataset.part = 'secrets';
    secrets.disabled = !backup.secretsIncluded || !checks.settings.checked;
    const secretsRow = node('label', undefined, 'checkbox_label');
    secretsRow.append(secrets, node('span', 'Восстановить API-ключи из файла'));
    if (backup.secretsIncluded) box.append(secretsRow);
    const preview = node('p'); preview.setAttribute('aria-live', 'polite');
    box.append(preview);
    let plan = null;
    function updatePreview() {
      secrets.disabled = !backup.secretsIncluded || !checks.settings.checked;
      if (secrets.disabled) secrets.checked = false;
      try {
        const parts = Object.fromEntries(Object.entries(checks).map(([part, check]) => [part, check.checked]));
        plan = prepareRestore(backup, { settings: host.getSettings(), context: host.getContext(), storage: storage(),
          defaults: host.defaults, parts, includeSecrets: secrets.checked });
        const summary = plan.summary;
        delete preview.dataset.smResult;
        preview.textContent = [
          `Настроек: ${summary.settingsKeys}. Персонажей: ${summary.characters}. Групп: ${summary.groups}.`,
          `Записей долговременной памяти: ${summary.longTermMemories}. Сессионных: ${summary.sessionMemories}. Кэшей: ${summary.cacheEntries}.`,
          ...(plan.warnings ?? []),
        ].join('\n');
        preview.style.whiteSpace = 'pre-wrap';
      } catch (error) {
        plan = null;
        preview.dataset.smResult = 'error';
        preview.textContent = safeMessage(error);
      }
    }
    box.addEventListener('change', updatePreview);
    updatePreview();
    const confirmed = await host.confirm(box, { okButton: 'Восстановить и перезагрузить', cancelButton: 'Отмена' });
    if (!confirmed) return null;
    if (!plan) throw new BackupError('Выбери доступные разделы для восстановления. Данные не изменены.');
    // Do not silently regenerate a plan after confirmation: validatePlan rejects concurrent edits.
    return plan;
  }

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    let blocker = null;
    try {
      requireIdle();
      if (file.size > MAX_FILE_BYTES) throw new BackupError('Файл больше 32 МиБ. Выбери меньшую резервную копию.');
      const backup = parseBackup(await file.text(), { defaults: host.defaults });
      requireIdle();
      const plan = await chooseRestore(backup);
      if (!plan) { message('Импорт отменён.'); return; }
      requireIdle();
      setBusy(true);
      blocker = node('div', 'Восстановление Smart Memory…');
      blocker.setAttribute('role', 'alertdialog'); blocker.setAttribute('aria-modal', 'true');
      blocker.tabIndex = -1;
      blocker.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:2em;background:rgba(0,0,0,.85);color:white;text-align:center';
      blocker.addEventListener('keydown', event => { if (!event.ctrlKey && !event.metaKey) { event.preventDefault(); event.stopPropagation(); } });
      document.body.append(blocker); blocker.focus();
      message('Сохранение и проверка данных…');
      await applyRestore(plan, {
        settings: host.getSettings(), getContext: host.getContext, storage: storage(),
        isBusy: () => !!host.isBusy?.() || !!host.getContext()?.isGenerating?.(),
        beforeApply: host.beforeApply, saveSettings: host.saveSettings,
        saveMetadata: context => context.saveMetadata(), ...persistence,
      });
      message('Импорт сохранён. Перезагрузка…', 'success');
      host.reload();
    } catch (error) { message(safeMessage(error), 'error'); }
    finally { blocker?.remove(); setBusy(false); }
  });
  globalThis.addEventListener?.('pagehide', () => { if (downloadUrl) URL.revokeObjectURL(downloadUrl); }, { once: true });
}
