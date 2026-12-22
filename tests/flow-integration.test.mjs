// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {harness,seedLedger,turn,longTurn} from './flow-harness.mjs';

for(const mode of ['off','rank','local'])for(const api of ['textgenerationwebui','openai'])for(const macro of [false,true]) {
    test(`route ${mode}/${api}/macro=${macro}: native fallback, single slot, extraction calls`,async()=>{
        const h=await harness({settings:{ru_scene_mode:mode},context:{mainApi:api},macro});h.hooks();
        h.api.injectStateLedger();
        await h.event('GENERATION_STARTED','normal');await h.run();
        const projected=mode!=='off'&&api==='textgenerationwebui'&&!macro;
        if(projected){assert.match(h.slot,/рюкзак/);assert.doesNotMatch(h.slot,/Весёлая/);}
        else if(macro){assert.equal(h.slot,'');assert.match(h.macros.get('ledger'),/Весёлая/);}
        else assert.match(h.slot,/Весёлая/);
        assert.equal(h.stats.calls,0,'preparing a prompt must not call any model');
        assert.equal(h.api.isRuLocalActive(),mode==='local'&&projected);
        await h.api.runStateCardExtraction('Анна',turn);
        assert.equal(h.stats.calls,mode==='local'&&projected?0:1);
        assert.equal([...h.slots.values()].filter(x=>x.value).length,macro?0:1);
        assert.ok(h.stats.invalidations>0,'unified injection cache was invalidated');
    });
}

for(const type of ['normal','continue','swipe','regenerate','group_chat','quiet','impersonate'])test(`generation ${type}`,async()=>{
    const h=await harness();h.hooks();await h.event('GENERATION_STARTED',type);await h.run(turn,type);
    if(['quiet','impersonate'].includes(type)){assert.equal(h.slot,'');assert.equal(h.stats.persist,0);}
    else {assert.match(h.slot,/рюкзак/);assert.ok(h.slot.length<=320);}
    if(['swipe','regenerate'].includes(type))assert.equal(h.stats.persist,0,'alternative branch does not overwrite the committed cache');
    assert.equal(h.stats.calls,0);await h.event('GENERATION_ENDED',turn.length);assert.equal(h.slot,'');
});

test('hooks register once, use the fresh context, and index uses the tested function',async()=>{
    const h=await harness();h.hooks();h.hooks();
    await h.event('GENERATION_STARTED','normal');await h.run();assert.match(h.slot,/рюкзак/);
    h.control.context={...h.c,chatId:'other',chatMetadata:{smartMemory:{state_ledger:{}}}};
    await h.event('CHAT_LOADED');assert.equal(h.slot,'');assert.equal(h.panel.textContent,'');
    await h.run([{mes:'Лера держит телефон в правой руке.'},{is_user:true,mes:'Я протянул Лере блокнот.'}]);
    assert.match(h.slot,/телефон/);assert.doesNotMatch(h.slot,/рюкзак/);
    const index=readFileSync(new URL('../index.js',import.meta.url),'utf8');
    assert.match(index,/registerRuSceneHooks\(eventSource,event_types\)/);
    assert.equal((index.match(/smartMemoryRuSceneTurn_v2/g)||[]).length,0);
});

for(const event of ['MESSAGE_EDITED','MESSAGE_DELETED','MESSAGE_SWIPED','MESSAGE_SWIPE_DELETED','GROUP_MEMBER_DRAFTED','GENERATION_STOPPED']) {
    test(`lifecycle ${event} removes stale projection`,async()=>{
        const h=await harness();h.hooks();await h.run();assert.ok(h.slot);await h.event(event);assert.equal(h.slot,'');
        await h.run([{mes:'Поговорили о дороге.'},{is_user:true,mes:'Какая погода?'}]);assert.equal(h.slot,'');
    });
}

test('the coreChat visible branch is authoritative for swipe/regenerate and edits',async()=>{
    const h=await harness();h.hooks();await h.run();const saved=[...h.data.values()];
    const alternate=[{mes:'Анна положила рюкзак на пол.'},{is_user:true,mes:'Где рюкзак Анны?'}];
    await h.event('MESSAGE_SWIPED');await h.run(alternate,'swipe');assert.match(h.slot,/на пол/);assert.doesNotMatch(h.slot,/держит/);
    assert.deepEqual([...h.data.values()],saved);
    await h.event('MESSAGE_EDITED');await h.run(alternate,'normal');assert.match(h.slot,/на пол/);assert.notDeepEqual([...h.data.values()],saved);
    await h.event('MESSAGE_DELETED');await h.run(alternate.slice(1));assert.equal(h.slot,'');
});

test('read-only uses visible history but neither metadata nor persistent cache writes',async()=>{
    const h=await harness({context:{chatMetadata:{smartMemory:{state_ledger:seedLedger(),freshStart:true}}}});h.hooks();
    await h.run();assert.match(h.slot,/рюкзак/);assert.equal(h.stats.persist,0);assert.equal(h.stats.saves,0);
    h.s.ru_scene_mode='rank';await h.api.runStateCardExtraction('Анна',turn);assert.equal(h.stats.calls,0);
});

const races={
    'chat switch':h=>{h.control.context={...h.c,chatId:'other',chatMetadata:{smartMemory:{state_ledger:{}}}};},
    'reloaded metadata with reused chat ID':h=>{h.c.chatMetadata={smartMemory:{state_ledger:{}}};},
    'group speaker change':h=>{h.c.groupId='group';h.c.characterId=9;h.c.name2='Лера';},
    'disabled setting':h=>{h.s.enabled=false;},
    'disabled ledger setting':h=>{h.s.state_ledger_enabled=false;},
    'read-only switch':h=>{h.c.chatMetadata.smartMemory.freshStart=true;},
    'changed configured names':h=>{h.s.ru_scene_names='Вера';},
    'changed character budget':h=>{h.s.ru_scene_budget=160;},
    'changed token budget':h=>{h.s.state_ledger_inject_budget=30;},
    'changed storage scope':h=>{h.s.ru_scene_scope='new-scope';},
    'changed ranking mode':h=>{h.s.ru_scene_mode='rank';},
    'replaced settings object':h=>{h.extension_settings.smart_memory={...h.s,enabled:false};},
};
for(const [name,mutate] of Object.entries(races))test(`async guard: ${name}`,async()=>{
    const h=await harness({slow:true});h.hooks();h.control.onYield=()=>mutate(h);
    await h.run(longTurn());assert.equal(h.slot,'');assert.equal(h.stats.persist,0);assert.equal(h.stats.calls,0);
});

test('switch API or activate macro while yielding falls back natively with no stale custom data',async()=>{
    for(const toMacro of [false,true]) {
        const h=await harness({slow:true});h.hooks();
        h.control.onYield=()=>{if(toMacro)h.control.macro=true;else h.c.mainApi='openai';};
        await h.run(longTurn());assert.equal(h.stats.persist,0);
        if(toMacro){assert.equal(h.slot,'');assert.match(h.macros.get('ledger'),/Весёлая/);}
        else assert.match(h.slot,/Весёлая/);
    }
});

test('aborted signal and clear-cache cancel an unfinished local replay',async()=>{
    for(const clear of [false,true]) {
        const h=await harness({slow:true});h.hooks();const controller=new AbortController();
        await h.event('GENERATION_STARTED','normal',{signal:controller.signal});
        h.control.onYield=()=>clear?h.api.clearRuStore():controller.abort();
        await h.run(longTurn());assert.equal(h.slot,'');assert.equal(h.stats.persist,0);assert.equal(h.data.size,0);
    }
});

test('latest preview wins and neither preview changes the generation slot',async()=>{
    const h=await harness({slow:true});h.hooks();let latest;
    const other=[{mes:'Лера держит телефон в правой руке.'},{is_user:true,mes:'Я протянул Лере книгу.'}];
    h.control.onYield=()=>{latest=h.api.prepareRuTurn(other,'normal',true);};
    await h.api.prepareRuTurn(longTurn(),'normal',true);await latest;
    assert.match(h.panel.textContent,/телефон/);assert.doesNotMatch(h.panel.textContent,/рюкзак/);assert.equal(h.slot,'');
});

test('a new generation supersedes a yielding preview',async()=>{
    const h=await harness({slow:true});h.hooks();let latest;
    h.control.onYield=()=>{latest=h.run([{mes:'Лера держит телефон в правой руке.'},{is_user:true,mes:'Я протянул Лере книгу.'}]);};
    await h.api.prepareRuTurn(longTurn(),'normal',true);await latest;
    assert.match(h.slot,/телефон/);assert.doesNotMatch(h.panel.textContent,/рюкзак/);assert.equal(h.stats.calls,0);
});

test('old facts persist outside the recent window and a later relevant action selects them',async()=>{
    const h=await harness();h.hooks();await h.run(longTurn(301));assert.match(h.slot,/рюкзак/);
    assert.equal(h.stats.calls,0);const n=h.stats.persist;await h.run(longTurn(301));assert.equal(h.stats.persist,n);
});

test('rank projection does not erase another NPC outfit on an unanchored pronoun or negation',async()=>{
    const ledger={'анна|character':{_name:'Анна',outfit_disguise:'синяя куртка'},'лера|character':{_name:'Лера',outfit_disguise:'красная куртка'}};
    const h=await harness({settings:{ru_scene_mode:'rank'},ledger});h.hooks();
    for(const statement of ['Она сняла куртку.','Анна не сняла куртку.','Если Анна снимет куртку, станет холодно.','Анна посмотрела на Леру. Она сняла куртку.']) {
        await h.event('GENERATION_STARTED','normal');await h.run([{mes:statement},{is_user:true,mes:'Какая одежда на Лере?'}]);
        assert.match(h.slot,/красная куртка/,statement);
    }
    assert.equal(JSON.stringify(ledger),JSON.stringify({'анна|character':{_name:'Анна',outfit_disguise:'синяя куртка'},'лера|character':{_name:'Лера',outfit_disguise:'красная куртка'}}));
});

test('a scene change does not invent a change of clothes',async()=>{
    const h=await harness({settings:{ru_scene_mode:'rank'}});h.hooks();
    await h.run([{mes:'Наступил следующий день.'},{is_user:true,mes:'Какой свитер на Анне?'}]);assert.match(h.slot,/синий свитер/);
});

test('native State Ledger malformed fields and one long line obey a hard estimate budget',async()=>{
    const h=await harness({settings:{ru_scene_mode:'off',state_ledger_inject_budget:25},ledger:{
        'анна|character':{_name:{},location:'Длинное местоположение '.repeat(60),mood:'Весёлая',injuries:3},
        'лера|character':null,'вера|character':{location:[]},
    }});
    h.api.injectStateLedger();assert.ok(h.slot.length<=100);assert.match(h.slot,/Весёлая/);assert.doesNotMatch(h.slot,/Длинное/);
    h.s.state_ledger_inject_budget=0;h.api.injectStateLedger();assert.equal(h.slot,'');
    h.c.chatMetadata.smartMemory.state_ledger='damaged';assert.doesNotThrow(()=>h.api.injectStateLedger());
});

for(const [name,mutate] of Object.entries(races).filter(([n])=>['chat switch','reloaded metadata with reused chat ID','group speaker change','disabled setting','disabled ledger setting','read-only switch'].includes(n))) {
    test(`native extraction late save guard: ${name}`,async()=>{
        const h=await harness({settings:{ru_scene_mode:'rank'}});let resolve;
        h.control.extract=()=>new Promise(r=>resolve=r);const job=h.api.runStateCardExtraction('Анна',turn);
        mutate(h);resolve('[state:Анна:character] location=на улице');assert.equal(await job,0);assert.equal(h.stats.saves,0);
    });
}

test('native extraction ignores malformed registry entries and unregistered examples',async()=>{
    const h=await harness({settings:{ru_scene_mode:'rank'}});h.control.registry.push(null,{type:'character'},{name:2,type:'character'});
    assert.equal(await h.api.runStateCardExtraction('Анна',turn),1);assert.deepEqual(Object.keys(h.api.loadStateLedger()),['анна|character','лера|character']);
    assert.equal(h.api.loadStateLedger()['анна|character'].mood,'Весёлая');
});

test('clearing State Ledger cancels local replay and a delayed native extraction',async()=>{
    const h=await harness({slow:true});h.hooks();let clearing;
    h.control.onYield=()=>{clearing=h.api.clearStateLedger();};
    await h.run(longTurn());await clearing;assert.equal(h.stats.persist,0);assert.equal(h.slot,'');
    h.s.ru_scene_mode='rank';let resolve;
    h.control.extract=()=>new Promise(r=>resolve=r);const job=h.api.runStateCardExtraction('Анна',turn);
    await h.api.clearStateLedger();const saves=h.stats.saves;
    resolve('[state:Анна:character] location=на улице');assert.equal(await job,0);assert.equal(h.stats.saves,saves);
    assert.equal(Object.keys(h.api.loadStateLedger()).length,0);
});

test('a late native extraction cannot overwrite a manual state-card edit',async()=>{
    const h=await harness({settings:{ru_scene_mode:'rank'}});let resolve;
    h.control.extract=()=>new Promise(r=>resolve=r);const job=h.api.runStateCardExtraction('Анна',turn);
    await h.api.setStateCard('Анна','character',{location:'у стойки'});
    resolve('[state:Анна:character] location=на улице');assert.equal(await job,0);
    assert.equal(h.api.loadStateLedger()['анна|character'].location,'у стойки');
});
