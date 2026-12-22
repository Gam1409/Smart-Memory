// SPDX-License-Identifier: AGPL-3.0-or-later
// These are deterministic parser/selection tests, not live model benchmarks.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as p from '../parsers.js';
import * as u from '../memory-utils.js';
import * as s from '../similarity.js';
import * as q from '../prompts.js';

const sum = value => Object.values(value).reduce((a,b) => a+b, 0);
const arcA = 'Анна обещала вернуть книгу Лере.';
const arcB = 'Анна обещала вернуть ключ Мише.';

test('long-term: four English tags retain Russian values, entities and lifetimes', () => {
  const r = p.parseExtractionOutput('[fact:3:permanent:entity=Анна-Мария/character] Анна-Мария работает в библиотеке.\n[relationship:2:session:entity=Анна/character,Лера/character] Анна доверяет Лере.\n[preference:1:permanent] Лера предпочитает чай без сахара.\n[event:2:session] Миша вернул книгу вчера вечером.');
  assert.deepEqual(r.map(x=>[x.type,x.importance,x.expiration]),[['fact',3,'permanent'],['relationship',2,'session'],['preference',1,'permanent'],['event',2,'session']]);
  assert.deepEqual(r[0]._raw_entity_names,['Анна-Мария/character']);
  assert.match(r[1].content,/доверяет/);
});
test('long-term: reordered modifiers and trailing metadata', () => {
  const [a,b]=p.parseExtractionOutput('[fact:entity=Лера/character:permanent:3] Лера носит очки.\n[event] Миша принёс карту. [2:session]');
  assert.deepEqual([a.importance,a.expiration,a._raw_entity_names],[3,'permanent',['Лера/character']]);
  assert.deepEqual([b.content,b.importance,b.expiration],['Миша принёс карту.',2,'session']);
});
test('long-term: empty and unknown protocol rejected', () => {
  for(const value of [null,'',' NONE ','[факт:3] Лера носит очки.','[bogus] Лера носит очки.'])assert.deepEqual(p.parseExtractionOutput(value),[]);
});
test('long-term: draft facts inside reasoning never become stored memories', () => {
  const r=p.parseExtractionOutput('<think>\n[fact] Анна живёт в Казани.\n</think>\n[fact] Анна живёт в Самаре.');
  assert.deepEqual(r.map(x=>x.content),['Анна живёт в Самаре.']);
});
test('session: all four kinds keep Russian state and source names', () => {
  const r=p.parseSessionOutput('[scene:2:scene:entity=Анна/character] Анна держит рюкзак обеими руками.\n[revelation:3:session] Лера рассказала об отмене экскурсии.\n[development:2:session] Анна теперь доверяет Лере.\n[detail:2:scene] Занавеска закрывает обзор из прохода.');
  assert.deepEqual(r.map(x=>x.type),['scene','revelation','development','detail']);
  assert.equal(r[0].expiration,'scene');assert.match(r[0].content,/обеими руками/);
  assert.deepEqual(r[0]._raw_entity_names,['Анна/character']);
});
test('session: persistent details and transient state retain distinct lifetimes', () => {
  const r=p.parseSessionOutput('[detail:3:permanent] У Леры зелёные глаза.\n[scene:1:scene] В комнате темно.\n[revelation] Анна услышала время отправления. [3:session]');
  assert.deepEqual(r.map(x=>x.expiration),['permanent','scene','session']);assert.equal(r[2].importance,3);
});
test('session: reasoning does not add a competing location', () => {
  const r=p.parseSessionOutput('<analysis>\n[scene] Анна уже дома.\n</analysis>\n[scene] Анна пока сидит в автобусе.');
  assert.deepEqual(r.map(x=>x.content),['Анна пока сидит в автобусе.']);
});
test('summary: bracket format keeps Russian narrative', () => {
  assert.equal(p.formatSummary('Краткая сводка:\n[SUMMARY]\n1. Место: автобус.\n2. Анна сидит у окна.\n[/SUMMARY]'),'1. Место: автобус.\n2. Анна сидит у окна.');
});
test('summary: legacy HTML wrapper remains readable', () => {
  assert.equal(p.formatSummary('<summary><p>Анна нашла книгу.</p><p>Лера осталась у окна.</p></summary>'),'Анна нашла книгу.\nЛера осталась у окна.');
});
test('summary: unwrapped Russian text survives without rewriting', () => {
  assert.equal(p.formatSummary('Анна поставила рюкзак на пол.'),'Анна поставила рюкзак на пол.');
});
test('summary: think prose never leaks into unwrapped summary', () => {
  assert.equal(p.formatSummary('<think>Возможно, ключ лежит дома.</think>Ключ остался в автобусе.'),'Ключ остался в автобусе.');
});
test('summary: multiple reasoning containers are removed', () => {
  assert.equal(p.formatSummary('<analysis>Черновик один.</analysis><think>Черновик два.</think><reasoning>Черновик три.</reasoning>Анна ждёт поезд.'),'Анна ждёт поезд.');
});
test('summary: nested reasoning cannot leave an inner draft fragment', () => {
  assert.equal(p.formatSummary('<think>Черновик.<think>Вложенный черновик.</think>Ещё предположение.</think>Анна ждёт поезд.'),'Анна ждёт поезд.');
});
test('summary: unfinished reasoning without final text is empty', () => {
  assert.equal(p.formatSummary('<think>Надо решить, куда положить книгу.'),'');
});
test('summary: unfinished reasoning can recover explicit final marker', () => {
  assert.equal(p.formatSummary('<think>Черновик.\n[SUMMARY]Анна закрыла окно.[/SUMMARY]'),'Анна закрыла окно.');
});
test('summary: null response is an empty result', () => assert.equal(p.formatSummary(null),''));
test('profiles: all three sections retain Cyrillic values', () => {
  const r=p.parseProfileOutput('<character_state>Goals: вернуть книгу\nLoyalties: Лера</character_state>\n<world_state>Location: библиотека\nTime: вечер</world_state>\n<relationship_matrix>Лера (character): доверяет Анне</relationship_matrix>');
  assert.match(r.character_state,/вернуть книгу/);assert.match(r.world_state,/библиотека/);assert.match(r.relationship_matrix,/доверяет Анне/);
});
test('profiles: partial result is explicit, caller must merge missing sections', () => {
  const r=p.parseProfileOutput('<character_state>Goals: забрать карту</character_state>');
  assert.equal(r.character_state,'Goals: забрать карту');assert.equal(r.world_state,'');assert.equal(r.relationship_matrix,'');
});
test('profiles: a speculative profile inside reasoning is ignored', () => {
  const r=p.parseProfileOutput('<think><world_state>Location: Казань</world_state></think><world_state>Location: Самара</world_state>');
  assert.equal(r.world_state,'Location: Самара');
});
test('profiles: unrelated untagged prose is not a profile', () => assert.equal(p.parseProfileOutput('Анна задумалась о поездке.'),null));
test('profiles: sparse updates preserve the distinction between absent and empty', () => {
  assert.deepEqual(p.parseProfileOutput('<world_state>Location: библиотека</world_state>',{preserveMissing:true}),{world_state:'Location: библиотека'});
});
test('profiles: an explicitly cleared section is a valid sparse update', () => {
  assert.deepEqual(p.parseProfileOutput('<relationship_matrix></relationship_matrix>',{preserveMissing:true}),{relationship_matrix:''});
});
test('profiles: sparse updates cannot take a missing section from reasoning', () => {
  assert.deepEqual(p.parseProfileOutput('<think><world_state>Location: вокзал</world_state></think><character_state>Goals: вернуть книгу</character_state>',{preserveMissing:true}),{character_state:'Goals: вернуть книгу'});
});
test('arcs: Russian open goal remains open and readable', () => {
  const r=p.parseArcOutput(`[arc] ${arcA}`,[]);assert.equal(r.add.length,1);assert.equal(r.add[0].content,arcA);assert.deepEqual(r.resolve,[]);
});
test('arcs: returning a book must not resolve the separate key promise', () => {
  assert.deepEqual(p.parseArcOutput(`[resolved] ${arcA}`,[{content:arcA},{content:arcB}]).resolve,[0]);
});
test('arcs: ambiguous partial promise cannot close both possibilities', () => {
  assert.deepEqual(p.parseArcOutput('[resolved] Анна обещала вернуть предмет.',[{content:arcA},{content:arcB}]).resolve,[]);
});
test('arcs: explicit independent resolutions can close both arcs', () => {
  assert.deepEqual(p.parseArcOutput(`[resolved] ${arcA}\n[resolved] ${arcB}`,[{content:arcA},{content:arcB}]).resolve,[0,1]);
});
test('arcs: small punctuation differences do not prevent an exact resolution', () => {
  assert.deepEqual(p.parseArcOutput('[resolved] АННА ОБЕЩАЛА ВЕРНУТЬ КНИГУ ЛЕРЕ!',[{content:arcA}]).resolve,[0]);
});
test('arcs: a draft resolution inside think does not erase an open goal', () => {
  assert.deepEqual(p.parseArcOutput(`<think>\n[resolved] ${arcA}\n</think>\nNONE`,[{content:arcA}]).resolve,[]);
});
test('arcs: legacy English paraphrase still resolves its unique match', () => {
  assert.deepEqual(p.parseArcOutput('[resolved] She found the lost relic finally.',[{content:'She promised to find the lost relic and bring it back.'}]).resolve,[0]);
});
test('continuity: Russian all-clear is not a contradiction', () => {
  for(const value of ['Противоречий не обнаружено.','Противоречий нет.','Конфликты отсутствуют.'])assert.deepEqual(p.parseContradictions(value),[]);
});
test('continuity: real Russian contradictions survive bullet cleanup', () => {
  assert.deepEqual(p.parseContradictions('- Рюкзак был на полу, но теперь появился на плече.\n2. Дверь была закрыта, а персонаж прошёл без перехода.'),['Рюкзак был на полу, но теперь появился на плече.','Дверь была закрыта, а персонаж прошёл без перехода.']);
});
test('continuity: qualified all-clear does not hide an exception', () => {
  assert.equal(p.parseContradictions('No contradictions except the missing backpack.').length,1);
});
test('continuity: English all-clear remains supported', () => assert.deepEqual(p.parseContradictions('No contradictions found.'),[]));
test('relationships: Russian descriptors and directions survive', () => {
  const r=p.parseRelationshipDeltaResponse('Анна -> Лера: доверяет(high), благодарна(medium)');
  assert.deepEqual(r,[{subject:'Анна',target:'Лера',updates:[{word:'доверяет',magnitude:'high'},{word:'благодарна',magnitude:'medium'}],removals:[]}]);
});
test('relationships: hyphenated Russian name survives both arrow styles', () => {
  for(const arrow of ['->','→'])assert.equal(p.parseRelationshipDeltaResponse(`Анна-Мария ${arrow} Лера: trusting(high)`)[0]?.subject,'Анна-Мария');
});
test('relationships: uppercase English descriptors are not destroyed', () => {
  assert.equal(p.parseRelationshipDeltaResponse('Anna -> Lera: TRUSTING(high)')[0]?.updates[0].word,'trusting');
});
test('relationships: whitespace around magnitude is accepted', () => {
  assert.deepEqual(p.parseRelationshipDeltaResponse('Анна -> Лера: доверяет( high ), осторожна( medium )')[0]?.updates,[{word:'доверяет',magnitude:'high'},{word:'осторожна',magnitude:'medium'}]);
});
test('relationships: Russian removal does not become an empty word', () => {
  assert.deepEqual(p.parseRelationshipDeltaResponse('Анна -> Лера: !недоверчива, !недоверчива')[0]?.removals,['недоверчива']);
});
test('relationships: Russian hedge intensity uses the explicit protocol when supplied', () => {
  assert.deepEqual(p.parseRelationshipDeltaResponse('Анна -> Лера: немного насторожена, очень благодарна(low)')[0]?.updates,[{word:'насторожена',magnitude:'low'},{word:'благодарна',magnitude:'low'}]);
});
test('relationships: reverse directions stay separate and duplicates keep maximum intensity', () => {
  const r=p.parseRelationshipDeltaResponse('Анна -> Лера: доверяет(low), доверяет(high)\nЛера -> Анна: насторожена(medium)');
  assert.equal(r.length,2);assert.deepEqual(r[0].updates,[{word:'доверяет',magnitude:'high'}]);assert.equal(r[1].subject,'Лера');
});
test('relationships: a tentative line inside analysis is not a real relationship', () => {
  assert.deepEqual(p.parseRelationshipDeltaResponse('<analysis>\nAnna -> Lera: distrustful(high)\n</analysis>\nNONE'),[]);
});
test('epistemic: five tags retain separate Russian speakers and the hiding target', () => {
  const r=p.parseEpistemicResponse('[knows] Анна | поезд опаздывает\n[unaware] Лера | поезд опаздывает\n[suspects] Миша | поезд может опоздать\n[believes] Ира | поезд уже прибыл\n[hiding] Анна from Ира | поезд опаздывает');
  assert.equal(r.length,5);assert.deepEqual(r[4],{type:'hiding',subject:'Анна',target:'Ира',content:'поезд опаздывает'});
});
test('epistemic: malformed hiding cannot silently become a targetless fact', () => {
  assert.deepEqual(p.parseEpistemicResponse('[hiding] Анна | готовит подарок\n[hiding] Анна от Леры | готовит подарок'),[]);
});
test('epistemic: blank subject or target is not accepted', () => {
  assert.deepEqual(p.parseEpistemicResponse('[knows]   | поезд опаздывает\n[hiding] Анна from   | готовит подарок'),[]);
});
test('epistemic: unconfirmed knowledge inside reasoning is ignored', () => {
  assert.deepEqual(p.parseEpistemicResponse('<think>\n[knows] Лера | подарок уже куплен\n</think>\nNONE'),[]);
});
test('epistemic retirement: explanation numbers never retire extra entries', () => {
  assert.deepEqual([...p.parseEpistemicRetireIndices('[retire] 2, 4 потому что сообщение 7 изменило факт в 2026 году')],[2,4]);
});
test('epistemic retirement: normal numbered protocol remains compatible', () => {
  assert.deepEqual([...p.parseEpistemicRetireIndices('[retire]3\n[retire] #2\n[retire] 1, 3')],[3,2,1]);
});
test('triggers: Cyrillic words and ё are not discarded', () => {
  assert.deepEqual(p.parseTriggerResponse('книга, библиотека, самолёт','Книга лежит на столе.'),['библиотека','самолёт']);
});
test('triggers: duplicates cannot exhaust the six-slot cap', () => {
  assert.deepEqual(p.parseTriggerResponse('библиотека, библиотека, библиотека, библиотека, библиотека, библиотека, чтение','Книга'),['библиотека','чтение']);
});
test('triggers: punctuation separates words rather than gluing them', () => {
  assert.deepEqual(p.parseTriggerResponse('север/восток, север; запад','Карта'),['север','восток','запад']);
});
test('triggers: speculative keywords inside think are ignored', () => {
  assert.deepEqual(p.parseTriggerResponse('<think>maybe, library</think>поезд, перрон','Билет'),['поезд','перрон']);
});
test('retrieval: Russian keywords create a nonempty index', () => {
  assert.deepEqual([...u.keywordSet('Анна держит рюкзак у окна.')],['анна','держит','рюкзак','окна']);
});
test('retrieval: compound and multiword names are excluded from trigger candidates', () => {
  assert.deepEqual(u.deriveTriggers('Анна-Мария Петрова держит рюкзак',['Анна-Мария Петрова']),['держит','рюкзак']);
});
test('retrieval: Russian current-turn cues affect hybrid score', () => {
  const m={id:'m1',type:'detail',content:'Анна оставила рюкзак возле окна.',importance:2,ts:1};
  assert.ok(u.hybridScore(m,{recentText:'Где рюкзак?'}) > u.hybridScore(m,{recentText:'Как погода?'}));
});
test('retrieval: Cyrillic proper names are extracted', () => {
  const values=u.extractTurnEntityMentions([{mes:'Анна-Мария увидела Леру и Алёну.'}]);
  for(const name of ['анна-мария','леру','алёну'])assert.ok(values.has(name));
});
test('similarity: punctuation does not turn the same Russian fact into a different fact', () => {
  assert.equal(s.jaccardSimilarity('Ключ, рюкзак!','ключ рюкзак'),1);
});
test('similarity: composed and decomposed ё refer to the same words', () => {
  assert.equal(s.jaccardSimilarity('Алёна принесла ключ.','Алёна принесла ключ.'.normalize('NFD')),1);
});
test('similarity: negation remains significant in Russian', () => {
  assert.ok(s.jaccardSimilarity('Анна держит ключ','Анна не держит ключ')<1);
});
test('state changes: Russian reversal is recognized while an unchanged fact is not', () => {
  assert.ok(s.hasStateChangeMarker('Анна больше не держит рюкзак.'));assert.ok(!s.hasStateChangeMarker('Анна держит рюкзак.'));
});
test('scenes: Russian narrated day changes are detectable without a model', () => {
  assert.ok(p.detectSceneBreakHeuristic('На следующий день Анна вернулась в библиотеку.'));
  assert.ok(p.detectSceneBreakHeuristic('*Спустя два часа автобус остановился.*'));
});
test('scenes: an incidental plan does not become a time jump', () => {
  assert.ok(!p.detectSceneBreakHeuristic('Анна обещала вернуться на следующий день.'));
  assert.ok(!p.detectSceneBreakHeuristic('— Через два часа вернусь, — сказала Анна.'));
});
test('adaptive classification: Russian action and narrated time shift receive their own budgets', () => {
  assert.equal(u.classifyTurn('Анна протянула билет.'),'action');
  assert.equal(u.classifyTurn('*Спустя два часа автобус остановился.*'),'transition');
  assert.equal(u.classifyTurn('Анна ответила: «Хорошо».'),'dialogue');
});
test('adaptive budgets: total cap holds for all existing modes and small budgets', () => {
  for(let n=0;n<50;n++)for(const type of ['dialogue','action','transition','intimate']){
    const cfg={longterm_inject_budget:n,session_inject_budget:n,scene_inject_budget:n,arcs_inject_budget:n,profiles_inject_budget:n};
    const result=u.adaptiveBudgets(cfg,type);assert.ok(sum(result)<=5*n,JSON.stringify({n,type,result}));
    assert.ok(Object.values(result).every(x=>Number.isInteger(x)&&x>=0));
  }
});
test('prompt contract: every task includes Russian values without translating protocol keys', () => {
  const prompts=[q.buildSummaryPrompt(),q.buildUpdateSummaryPrompt(),q.buildSessionExtractionPrompt('Анна открыла окно.',''),q.buildExtractionPrompt('Анна открыла окно.','','Анна'),q.buildArcExtractionPrompt('Анна вернула книгу.',`[arc] ${arcA}`),q.buildProfileGenerationPrompt('Анна','','',[]),q.buildCanonSummaryPrompt('Анна',[],''),q.buildTriggerGenerationPrompt('Книга в рюкзаке.'),q.buildRelationshipDeltaPrompt('Анна поблагодарила Леру.',''),q.buildEpistemicExtractionPrompt('Анна прочитала письмо.',['Анна'])];
  for(const prompt of prompts){assert.match(prompt,/Russian/);assert.match(prompt,/Never translate protocol tags/);assert.ok(!prompt.includes('undefined'));}
});
test('prompt contract: stable trust is permitted to outlast physical presence', () => {
  assert.doesNotMatch(q.buildRelationshipDeltaPrompt('Анна вышла из комнаты.','Анна -> Лера: trusting(high)'),/If yes, it is not a relationship descriptor/);
});
test('canon: supplied Russian events and identity remain in the source material', () => {
  const result=q.buildCanonSummaryPrompt('Анна',['Анна вернула книгу Лере.'],'[fact] Анна живёт в Самаре.');
  assert.match(result,/Анна вернула книгу Лере/);assert.match(result,/Анна живёт в Самаре/);assert.match(result,/do not invent facts/);
});
test('consolidation: Russian update replaces rather than duplicates the same fact', async () => {
  const result=await u.reconcileTypeEntries([{type:'fact',content:'Анна живёт в Самаре.',ts:1}],[{type:'fact',content:'Анна теперь живёт в Самаре.',ts:2}],0.65);
  assert.equal(result.length,1);assert.equal(result[0].content,'Анна теперь живёт в Самаре.');
});
test('stress: ten thousand Russian tagged memories preserve all independent entries', () => {
  const input=Array.from({length:10000},(_,i)=>`[fact:2:permanent:entity=Участник${i}/character] Участник${i} оставил книгу номер ${i} в библиотеке.`).join('\n');
  const result=p.parseExtractionOutput(input);assert.equal(result.length,10000);assert.equal(new Set(result.map(x=>x.id)).size,10000);
  assert.equal(result[9999]._raw_entity_names[0],'Участник9999/character');
});
test('stress: two thousand Cyrillic relationship pairs do not silently disappear', () => {
  const input=Array.from({length:2000},(_,i)=>`Участник${i} -> Лера: доверяет(medium)`).join('\n');
  const result=p.parseRelationshipDeltaResponse(input);assert.equal(result.length,2000);assert.equal(result[1999].updates[0].word,'доверяет');
});
test('stress: exact arc resolution closes one of one thousand similar promises', () => {
  const arcs=Array.from({length:1000},(_,i)=>({content:`Анна обещала вернуть книгу номер ${i} в библиотеку.`}));
  assert.deepEqual(p.parseArcOutput(`[resolved] ${arcs[717].content}`,arcs).resolve,[717]);
});
test('stress: one megabyte of reasoning cannot leak a draft into the summary', () => {
  const draft='<think>'+('Черновик без подтверждённых фактов. '.repeat(30000))+'</think>';
  assert.equal(p.formatSummary(draft+'Анна вернула книгу.'),'Анна вернула книгу.');
});
test('stress: fifty thousand unfinished reasoning tags return an empty summary', () => {
  assert.equal(p.formatSummary('<think>черновик '.repeat(50000)),'');
});
