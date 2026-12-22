// SPDX-License-Identifier: AGPL-3.0-or-later
// Link the shipped extension, replace only SillyTavern's own imports and the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, SourceTextModule, SyntheticModule } from 'node:vm';
import { JSDOM } from 'jsdom';
import jquery from 'jquery';

async function panel(t) {
  const root = new URL('../', import.meta.url);
  const read = url => readFileSync(new URL(url, root), 'utf8');
  const manifest = JSON.parse(read('manifest.json'));
  const dom = new JSDOM('<style>' + read(manifest.css) + '</style>' + read('settings.html'), { url: 'https://st.test/' });
  t.after(() => dom.window.close());
  const { window } = dom;
  const $ = jquery(window);
  const settings = {};
  const ctx = { chat: [], chatMetadata: {}, characters: [], groups: [], mainApi: 'textgenerationwebui' };
  const host = {
    extension_settings: settings, getContext: () => ctx, getRequestHeaders: () => ({}),
    getMaxContextSize: () => 8192, extension_prompts: {}, extension_prompt_roles: { SYSTEM: 0 },
    extension_prompt_types: { IN_CHAT: 1, IN_PROMPT: 0 }, saveSettingsDebounced: () => {},
    power_user: {}, reasoning_templates: [], POPUP_TYPE: {}, event_types: {},
  };
  let reply;
  const env = createContext({
    $, window, document: window.document, jQuery: () => {}, console, crypto, URL,
    setTimeout, clearTimeout, AbortController, TextEncoder, structuredClone, performance,
    localStorage: window.localStorage, fetch: async (...args) => reply(...args),
  });
  const modules = new Map();
  const external = new Set();
  for (const name of ['script.js','extensions.js','popup.js','utils.js','chats.js','shared.js',
    'reasoning.js','macro-system.js','macros.js','power-user.js','tokenizers.js','SlashCommand.js',
    'SlashCommandArgument.js','SlashCommandParser.js']) external.add(name);
  function load(url) {
    if (modules.has(url.href)) return modules.get(url.href);
    const mod = new SourceTextModule(read(url), { context: env, identifier: url.href });
    modules.set(url.href, mod);
    return mod;
  }
  const main = load(new URL(manifest.js, root));
  await main.link((spec, owner) => {
    const url = new URL(spec, owner.identifier);
    if (url.href.startsWith(root.href)) return load(url);
    assert.ok(external.has(url.pathname.split('/').pop()), 'Unexpected dependency ' + spec);
    const source = read(owner.identifier);
    const names = [...source.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/g)]
      .filter(m => m[2] === spec).flatMap(m => m[1].split(','))
      .map(s => s.trim().split(/\s/)[0]).filter(Boolean);
    return new SyntheticModule([...new Set(names)], function () {
      for (const key of names) this.setExport(key, host[key]);
    }, { context: env });
  });
  await main.evaluate();
  const api = name => modules.get(new URL(name, root).href).namespace;
  const config = api('settings.js');
  settings.smart_memory = { ...config.defaultSettings, embedding_enabled: true, embedding_source: 'openai_compatible',
    embedding_url: 'http://example.test', embedding_model: 'test', characters: {}, group_arcs: {} };
  config.bindSettingsUI({ getSelectedCharacterName: () => null });
  return { $, ui: api('ui.js'), respond(fn) { reply = fn; },
    color: sel => window.getComputedStyle($(sel)[0]).color };
}

const green = 'rgb(74, 222, 128)';
const red = 'rgb(255, 112, 112)';

test('Header and continuity badge render the outcome and clear it for a new operation', async t => {
  const { $, ui, color } = await panel(t);
  ui.setStatusMessage('Saved', 'success');
  assert.equal(color('#sm_status'), green);
  ui.setStatusMessage('Processing');
  assert.notEqual(color('#sm_status'), green);
  ui.setStatusMessage('Failed', 'error');
  assert.equal(color('#sm_status'), red);
  ui.setStatusMessage('');
  assert.notEqual(color('#sm_status'), red);
  ui.setContinuityBadge(0);
  assert.equal(color('#sm_continuity_badge'), green);
  ui.setContinuityBadge(2);
  assert.equal(color('#sm_continuity_badge'), red);
  ui.setContinuityBadge(null);
  assert.equal($('#sm_continuity_badge').css('display'), 'none');
});

test('Embedding check shows green, clears it during retry, shows red on failure and resets on URL edit', async t => {
  const { $, respond, color } = await panel(t);
  const check = () => $('#sm_embedding_test').triggerHandler('click');
  const result = '#sm_embedding_test_result';
  respond(() => Response.json({ data: [{ index: 0, embedding: [1, 0] }] }));
  await check();
  assert.match($(result).text(), /Подключено/);
  assert.equal(color(result), green);
  respond(() => Response.json({ error: { code: 'UPSTREAM_UNREACHABLE' } }, { status: 502 }));
  const pending = check();
  assert.notEqual(color(result), green);
  await pending;
  assert.equal(color(result), red);
  $('#sm_embedding_url').val('http://other.test').trigger('change');
  assert.equal($(result).text(), '');
  assert.notEqual(color(result), red);
});

test('Help cleanup preserves upstream controls and keeps errors out of other extensions', async t => {
  const { $, color } = await panel(t);
  assert.equal($('#sm_ru_names').attr('placeholder'), undefined);
  assert.ok($('#smart_memory_settings .sm-info[data-tooltip]').length > 0);
  assert.doesNotMatch($('#smart_memory_settings').text(), /Подключение с телефона и ПК|Настройки общие/);
  assert.ok($('#sm_embedding_test').length && $('#sm_ru_backup').length);
  await $('#sm_ru_view').triggerHandler('click');
  assert.equal(color('#sm_ru_result'), red);
  $('body').append('<div id="unrelated" data-sm-result="error">other</div>');
  assert.notEqual(color('#unrelated'), red);
});
