// SPDX-License-Identifier: AGPL-3.0-or-later
import { SourceTextModule, SyntheticModule } from 'node:vm';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const roots = ['longterm', 'session', 'compaction', 'profiles', 'scenes', 'arcs', 'canon', 'epistemic', 'continuity', 'recap', 'unified-inject', 'graph-migration', 'embeddings'];

/** Real addon modules, mocked ST host/model transport. No network or LLM calls. */
export async function makeRuntime(overrides = {}) {
  const state = {
    settings: {
      enabled: true, source: 'main', hardware_profile: 'a', embedding_enabled: false,
      longterm_enabled: true, session_enabled: true, compaction_enabled: true,
      scene_enabled: true, arcs_enabled: true, profiles_enabled: true,
      canon_enabled: true, epistemic_enabled: true, epistemic_inject_unaware: true,
      longterm_max_memories: 100, session_max_memories: 100, arcs_max: 40,
      longterm_inject_budget: 500, session_inject_budget: 400,
      profiles_inject_budget: 200, scene_inject_budget: 400, arcs_inject_budget: 300,
      longterm_template: '{{memories}}', session_template: '{{session}}',
      profiles_template: '{{profiles}}', canon_template: '{{canon}}',
      compaction_threshold: 70, compaction_response_length: 2000,
      characters: {}, ...overrides,
    },
    context: {
      chatId: 'проверка-1', name1: 'Олег', name2: 'Марина', characterName: 'Марина',
      characterId: 0, groupId: null, mainApi: 'textgenerationwebui',
      chat: [
        { name: 'Марина', mes: 'Марина взяла рюкзак и села у окна автобуса.' },
        { name: 'Олег', is_user: true, mes: 'Я положил билет на сиденье.' },
        { name: 'Марина', mes: 'Завтра нужно вернуть книгу в библиотеку.' },
        { name: 'Олег', is_user: true, mes: 'Олег напомнил про автобус.' },
        { name: 'Марина', mes: 'Марина кивнула.' },
      ],
      chatMetadata: { smartMemory: {} }, characters: [{ name: 'Марина', avatar: 'marina.png', description: 'Марина — библиотекарь.' }],
    },
    slots: {}, macros: {}, activeMacros: new Set(), calls: [], responses: [],
    saves: 0, settingsSaves: 0, warnings: [], maxContext: 8192,
  };
  state.context.saveMetadata = async () => { state.saves++; };
  const generate = async (prompt, options) => {
    state.calls.push({ prompt, options });
    const response = state.responses.length ? state.responses.shift() : 'NONE';
    return typeof response === 'function' ? await response(prompt, options, state) : response;
  };
  const macroNames = Object.fromEntries(['shortterm', 'summary', 'longterm', 'session', 'scenes', 'arcs', 'profiles', 'canon', 'triggered', 'relationships', 'epistemic', 'state_ledger', 'unified'].map(x => [x, x]));
  const stubs = {
    'script.js': {
      getRequestHeaders: () => ({'Content-Type':'application/json','X-CSRF-Token':'test-csrf'}),
      getCurrentChatId: () => state.context.chatId,
      getMaxContextSize: () => state.maxContext,
      saveSettingsDebounced: () => { state.settingsSaves++; },
      setExtensionPrompt: (key, value, position, depth, scan, role) => { state.slots[key] = { value, position, depth, scan, role }; },
      extension_prompts: state.slots,
      extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1 },
      extension_prompt_roles: { SYSTEM: 0, USER: 1, ASSISTANT: 2 },
    },
    'extensions.js': { getContext: () => state.context, extension_settings: { smart_memory: state.settings } },
    'tokenizers.js': { getTokenCountAsync: async text => Math.ceil(text.length / 2) },
    'power-user.js': { power_user: { persona_description: 'Олег — пассажир.' } },
    'generate.js': {
      generateMemoryExtract: generate, generateMemorySummarize: generate,
      memory_sources: { main: 'main', ollama: 'ollama', webllm: 'webllm', openai_compatible: 'openai_compatible', connection_profile: 'connection_profile' },
    },
    'logging.js': { smLog: () => {} },
    'macros.js': {
      MACRO_NAMES: macroNames,
      setMacroContent: (key, value) => { state.macros[key] = value; },
      isMacroActive: key => state.activeMacros.has(key),
    },
    'trim-stats.js': { reportTierTrimStats: () => {} },
  };
  const cache = new Map();
  const rootDir = path.resolve(here, '..');
  function getModule(filename) {
    if (cache.has(filename)) return cache.get(filename);
    const name = path.basename(filename);
    const stub = stubs[name];
    const module = stub
      ? new SyntheticModule(Object.keys(stub), function () { for (const [k,v] of Object.entries(stub)) this.setExport(k,v); }, { identifier: filename })
      : new SourceTextModule(readFileSync(filename, 'utf8'), { identifier: filename });
    cache.set(filename, module);
    return module;
  }
  const entry = new SourceTextModule(roots.map((x,i) => `import * as m${i} from './${x}.js'; export {m${i} as m${i}};`).join('\n'), { identifier: path.join(rootDir, '__audit__.js') });
  await entry.link((spec, referencing) => getModule(path.resolve(path.dirname(referencing.identifier), spec)));
  await entry.evaluate();
  state.api = Object.fromEntries(roots.map((x,i) => [x, entry.namespace[`m${i}`]]));
  return state;
}
