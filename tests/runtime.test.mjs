// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeRuntime } from './runtime-harness.mjs';

const check = (name, fn) => test(name, async () => fn(await makeRuntime()));
const fact = (content, extra = {}) => ({ id: crypto.randomUUID(), type: 'fact', content, ts: Date.now(), importance: 2, expiration: 'permanent', ...extra });
const stored = r => r.context.chatMetadata.smartMemory;
const slot = (r,k) => r.slots[`smart_memory_${k}`]?.value ?? '';
const seed = r => r.api.longterm.saveCharacterMemories('Марина', [fact('Марина работает библиотекарем.')]);

check('Long-term: русский факт проходит извлечение, реестр, сохранение и инъекцию', async r => {
  r.responses.push('[fact:3:permanent:entity=Марина/character] Марина работает библиотекарем.');
  assert.equal(await r.api.longterm.extractAndStoreMemories('Марина',r.context.chat),1);
  assert.equal(r.api.longterm.loadCharacterMemories('Марина')[0].content,'Марина работает библиотекарем.');
  assert.equal(r.api['graph-migration'].loadCharacterEntityRegistry('Марина')[0].name,'Марина');
  await r.api.longterm.injectMemories('Марина');
  assert.match(slot(r,'long'),/Марина работает библиотекарем/);
});
check('Session: русское положение предмета доходит до prompt', async r => {
  r.responses.push('[scene:2:scene:entity=Марина/character] Марина держит синий рюкзак обеими руками.');
  assert.equal(await r.api.session.extractSessionMemories(r.context.chat),1);
  await r.api.session.injectSessionMemories();
  assert.match(slot(r,'session'),/держит синий рюкзак обеими руками/);
});
check('Triggered recall: русское слово активирует нужный факт', async r => {
  r.api.longterm.saveCharacterMemories('Марина',[fact('У Марины синий рюкзак.',{triggers:['рюкзак']})]);
  r.context.chat=[{name:'Олег',is_user:true,mes:'Где лежит рюкзак?'}];
  await r.api.longterm.injectMemories('Марина');
  assert.match(slot(r,'triggered'),/синий рюкзак/);
});
check('Long-term: отозванный факт хранится в истории, но не попадает в prompt', async r => {
  r.api.longterm.saveCharacterMemories('Марина',[fact('Марина живёт на Севере.',{superseded_by:'new'}),fact('Теперь Марина живёт на Юге.',{id:'new'})]);
  await r.api.longterm.injectMemories('Марина');
  assert.doesNotMatch(slot(r,'long'),/Севере/);
  assert.match(slot(r,'long'),/Юге/);
  assert.equal(r.api.longterm.loadCharacterMemories('Марина').length,2);
});
check('Perspectives: скрытый от персонажа факт можно исключить', async r => {
  r.settings.epistemic_secondhand_framing=false;
  r.api.longterm.saveCharacterMemories('Марина',[fact('Ключ спрятан под фонарём.',{witnessed_by:['Олег']})]);
  await r.api.longterm.injectMemories('Марина');
  assert.doesNotMatch(slot(r,'long'),/Ключ/);
});
check('Profiles: все три русские секции сохраняются', async r => {
  seed(r);r.responses.push('<character_state>Марина читает книгу.</character_state>\n<world_state>Автобус стоит у станции.</world_state>\n<relationship_matrix>Марина доверяет Олегу.</relationship_matrix>');
  await r.api.profiles.generateProfiles('Марина');r.api.profiles.injectProfiles('Марина');
  for(const text of ['читает книгу','Автобус стоит','доверяет Олегу']) assert.ok(slot(r,'profiles').includes(text));
});
check('Profiles: неполный ответ не стирает прежние неполученные секции', async r => {
  seed(r);stored(r).profiles={Марина:{character_state:'Марина читает.',world_state:'Автобус у станции.',relationship_matrix:'Марина доверяет Олегу.',generated_at:1}};
  r.responses.push('<character_state>Марина закрыла книгу.</character_state>');
  await r.api.profiles.generateProfiles('Марина');
  const p=r.api.profiles.loadProfiles('Марина');
  assert.equal(p.character_state,'Марина закрыла книгу.');assert.equal(p.world_state,'Автобус у станции.');assert.equal(p.relationship_matrix,'Марина доверяет Олегу.');
});
check('Profiles: отмена после запроса не сохраняет результат', async r => {
  seed(r);r.responses.push('<character_state>Марина закрыла книгу.</character_state>');
  assert.equal(await r.api.profiles.generateProfiles('Марина',()=>true),null);
  assert.equal(r.api.profiles.loadProfiles('Марина'),null);
});
check('Profiles: явная пустая секция очищает только указанную часть', async r => {
  seed(r);stored(r).profiles={Марина:{character_state:'Марина читает.',world_state:'Автобус у станции.',relationship_matrix:'Марина доверяет Олегу.',generated_at:1}};
  r.responses.push('<relationship_matrix></relationship_matrix>');
  await r.api.profiles.generateProfiles('Марина');
  assert.equal(r.api.profiles.loadProfiles('Марина').relationship_matrix,'');assert.equal(r.api.profiles.loadProfiles('Марина').world_state,'Автобус у станции.');
});
check('Profiles: пустой ответ сохраняет старое состояние', async r => {
  seed(r);stored(r).profiles={Марина:{character_state:'Марина читает.',generated_at:1}};r.responses.push('');
  assert.equal(await r.api.profiles.generateProfiles('Марина'),null);assert.equal(r.api.profiles.loadProfiles('Марина').character_state,'Марина читает.');
});
check('Short-term: русская сводка сохраняет границу устойчивой истории', async r => {
  r.responses.push('<summary>Марина и Олег едут в автобусе.</summary>');
  assert.equal(await r.api.compaction.runCompaction(),'Марина и Олег едут в автобусе.');
  assert.equal(stored(r).summaryEnd,4);
});
check('Short-term: progressive update передаёт только новую историю', async r => {
  stored(r).summary='Олег купил билет.';stored(r).summaryEnd=3;r.responses.push('Олег купил билет. Марина кивнула.');
  await r.api.compaction.runCompaction({includeLastMessage:true});
  assert.ok(r.calls[0].prompt.includes('Олег купил билет.'));assert.ok(r.calls[0].prompt.includes('Марина кивнула.'));
  assert.deepEqual(r.calls[0].options.chatMessages,[]);assert.equal(stored(r).summaryEnd,5);
});
check('Short-term: think не попадает в художественную сводку', async r => {
  r.responses.push('<think>СЛУЖЕБНЫЙ ЧЕРНОВИК</think>Марина и Олег едут в автобусе.');
  const summary=await r.api.compaction.runCompaction();assert.doesNotMatch(summary,/СЛУЖЕБНЫЙ/);assert.match(summary,/едут в автобусе/);
});
check('Short-term: ответ только с размышлением не стирает сводку', async r => {
  stored(r).summary='Сохраняемый факт.';stored(r).summaryEnd=1;r.responses.push('<think>Проверяю историю.</think>');
  await r.api.compaction.runCompaction();assert.equal(stored(r).summary,'Сохраняемый факт.');
});
check('Short-term: сообщение, пришедшее во время запроса, остаётся несуммаризированным', async r => {
  r.responses.push((_p,_o,state)=>{state.context.chat.push({name:'Олег',is_user:true,mes:'Новый факт после начала запроса.'});return 'Марина едет в автобусе.';});
  await r.api.compaction.runCompaction();assert.equal(stored(r).summaryEnd,4);
});
check('Short-term: редактирование во время запроса отменяет устаревшую сводку', async r => {
  r.responses.push((_p,_o,state)=>{state.context.chat[0].mes='Марина идёт по улице.';return 'Марина едет в автобусе.';});
  assert.equal(await r.api.compaction.runCompaction(),null);assert.equal(stored(r).summary,undefined);
});
check('Short-term: переключение чата во время запроса не записывает старую сводку', async r => {
  r.responses.push((_p,_o,state)=>{state.context={...state.context,chatId:'новый-чат',chatMetadata:{smartMemory:{}}};return 'Марина едет в автобусе.';});
  assert.equal(await r.api.compaction.runCompaction(),null);assert.equal(stored(r).summary,undefined);
});
check('Scenes: русский переход времени распознаётся', async r => {
  assert.equal(r.api.scenes.detectSceneBreakHeuristic('На следующее утро автобус прибыл на станцию.'),true);
});
check('Scenes: русское резюме сцены сохраняется и инъектируется', async r => {
  r.responses.push('Марина передала Олегу найденный билет.');
  const summary=await r.api.scenes.summarizeScene(r.context.chat);
  await r.api.scenes.saveSceneHistory([{summary,ts:Date.now(),participants:['Марина','Олег']}]);
  r.api.scenes.injectSceneHistory();assert.match(slot(r,'scenes'),/найденный билет/);
});
check('Scenes: AI-переход использует YES, русский текст не меняет протокол', async r => {
  r.responses.push('YES');assert.equal(await r.api.scenes.detectSceneBreakAI('Автобус прибыл.','Автобус ехал.'),true);
  assert.match(r.calls[0].prompt,/Автобус прибыл/);
});
check('Arcs: русское обещание проходит полный цикл', async r => {
  r.responses.push('[arc] Олег обещал вернуть Марине книгу завтра утром.');
  assert.equal(await r.api.arcs.extractArcs(r.context.chat,'Марина'),1);r.api.arcs.injectArcs();
  assert.match(slot(r,'arcs'),/вернуть Марине книгу/);
});
check('Arcs: разрешённая ветка не инъектируется', async r => {
  await r.api.arcs.saveArcs([{content:'Олег обещал вернуть книгу.',resolved:true},{content:'Марина обещала найти библиотеку.'}]);r.api.arcs.injectArcs();
  assert.doesNotMatch(slot(r,'arcs'),/вернуть книгу/);assert.match(slot(r,'arcs'),/найти библиотеку/);
});
check('Epistemic: русские знания разделяются по персонажам', async r => {
  r.responses.push('[knows] Марина | Билет лежит в кармане куртки.\n[unaware] Олег | Билет лежит в кармане куртки.');
  assert.equal(await r.api.epistemic.extractEpistemicKnowledge(r.context.chat,'Марина'),2);
  r.api.epistemic.injectEpistemicKnowledge('Марина','Олег');assert.match(slot(r,'epistemic'),/Билет лежит/);
  assert.equal(r.api.epistemic.loadEpistemicKnowledge('Марина').length,2);
});
check('Epistemic: явный retire удаляет только указанную запись', async r => {
  r.api.epistemic.saveEpistemicKnowledge('Марина',[{id:'1',type:'unaware',subject:'Олег',content:'Билет лежит в кармане.'},{id:'2',type:'knows',subject:'Марина',content:'Автобус прибыл.'}]);
  r.responses.push('[retire] 1');await r.api.epistemic.extractEpistemicKnowledge(r.context.chat,'Марина');
  assert.deepEqual(r.api.epistemic.loadEpistemicKnowledge('Марина').map(x=>x.id),['2']);
});
check('Canon: русская завершённая история сохраняется отдельно', async r => {
  seed(r);await r.api.arcs.saveArcSummaries([{summary:'Марина вернула найденную книгу.',ts:1}]);r.responses.push('Марина вернула найденную книгу в библиотеку.');
  await r.api.canon.generateCanon('Марина');r.api.canon.injectCanon('Марина');assert.match(slot(r,'canon'),/вернула найденную книгу/);
});
check('Continuity: русское противоречие и исправление проходят без переписывания чата', async r => {
  seed(r);const before=JSON.stringify(r.context.chat);r.responses.push('- В истории билет уже находился в кармане.');
  const problems=await r.api.continuity.checkContinuity('Марина');assert.equal(problems.length,1);
  r.responses.push('Билет остаётся в кармане куртки.');const note=await r.api.continuity.generateRepair(problems,'Марина');
  r.api.continuity.injectRepair(note);assert.match(slot(r,'repair'),/остаётся в кармане/);assert.equal(JSON.stringify(r.context.chat),before);
  r.api.continuity.clearRepair();assert.equal(slot(r,'repair'),'');
});
check('Recap: русское напоминание не записывается в память как новый факт', async r => {
  const before=JSON.stringify(stored(r));r.responses.push('В прошлой сцене Марина нашла книгу.');assert.equal(await r.api.recap.generateRecap(),'В прошлой сцене Марина нашла книгу.');
  assert.equal(JSON.stringify(stored(r)),before);
});
check('Unified: нет дублирования поглощённых уровней, очистка удаляет кэш', async r => {
  seed(r);await r.api.longterm.injectMemories('Марина');await r.api.session.saveSessionMemories([fact('Билет лежит на сиденье.',{type:'scene'})]);await r.api.session.injectSessionMemories();
  r.api['unified-inject'].injectUnified();assert.match(slot(r,'unified'),/библиотекарем/);assert.match(slot(r,'unified'),/на сиденье/);assert.equal(slot(r,'long'),'');assert.equal(slot(r,'session'),'');
  r.api['unified-inject'].clearUnifiedSlot();r.api['unified-inject'].injectUnified();assert.equal(slot(r,'unified'),'');
});
check('Macros: ручная вставка long-term убирает автоматический slot', async r => {
  seed(r);r.activeMacros.add('longterm');await r.api.longterm.injectMemories('Марина');assert.match(r.macros.longterm,/библиотекарем/);assert.equal(slot(r,'long'),'');
});
check('Изоляция персонажей: русские имена хранят разные памяти', async r => {
  seed(r);r.api.longterm.saveCharacterMemories('Олег',[fact('Олег работает водителем.')]);
  assert.equal(r.api.longterm.loadCharacterMemories('Марина')[0].content,'Марина работает библиотекарем.');assert.equal(r.api.longterm.loadCharacterMemories('Олег')[0].content,'Олег работает водителем.');
});
check('Profile A/B: лимиты и путь extraction сохраняют русские факты', async r => {
  for(const profile of ['a','b']) {
    r.settings.hardware_profile=profile;r.api.longterm.saveCharacterMemories('Марина',[]);r.calls=[];
    r.responses.push('[fact:3:permanent] Марина работает библиотекарем.','книга, работа, библиотека');
    assert.equal(await r.api.longterm.extractAndStoreMemories('Марина',r.context.chat),1);
    assert.match(r.api.longterm.loadCharacterMemories('Марина')[0].content,/библиотекарем/);
    r.responses.length=0;
  }
});
