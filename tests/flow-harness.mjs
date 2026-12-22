// SPDX-License-Identifier: AGPL-3.0-or-later
// Offline integration harness: real State Ledger/RU modules, stubbed ST host boundaries.
import {readFileSync} from 'node:fs';
import {SourceTextModule,SyntheticModule,createContext} from 'node:vm';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root=path.dirname(fileURLToPath(import.meta.url));
export const seedLedger=()=>({
    'анна|character':{_name:'Анна',location:'у окна',carried_items:'Держит рюкзак обеими руками',outfit_disguise:'синий свитер',mood:'Весёлая'},
    'лера|character':{_name:'Лера',location:'у прохода',carried_items:'Телефон в кармане',outfit_disguise:'красная куртка'},
});
export const turn=[{mes:'Анна держит рюкзак обеими руками.'},{is_user:true,mes:'Я протянул Анне бутылку воды.'}];
export const longTurn=(n=65)=>[turn[0],...Array.from({length:n-2},()=>({mes:'Шёл спокойный разговор о поездке.'})),turn[1]];

export async function harness({settings={},context={},ledger=seedLedger(),macro=false,slow=false}={}) {
    const data=new Map(), slots=new Map(), macros=new Map(), listeners=new Map();
    const panel={textContent:'',dataset:{}}, stats={calls:0,saves:0,persist:0,invalidations:0};
    const extension_settings={smart_memory:{enabled:true,state_ledger_enabled:true,ru_scene_mode:'local',ru_scene_names:'Анна, Лера',
        state_ledger_inject_budget:200,ru_scene_scope:'integration',ru_scene_budget:320,...settings}};
    const control={macro,slow,clock:0,onYield:null,pending:[],registry:[{name:'Анна',type:'character'},{name:'Лера',type:'character'}],
        response:'[state:Анна:character] location=на улице | mood=неизвестно | шум=мусор\n[state:Несуществующий:character] mood=весёлый'};
    control.context={chatId:'solo',name1:'Игрок',name2:'Анна',characterId:1,chat:turn,mainApi:'textgenerationwebui',
        chatMetadata:{smartMemory:{state_ledger:ledger}},saveMetadata:async()=>stats.saves++,...context};
    const bus={on(name,fn){if(!listeners.has(name))listeners.set(name,[]);listeners.get(name).push(fn);},
        async emit(name,...args){for(const fn of listeners.get(name)||[])await fn(...args);}};
    const eventTypes=Object.fromEntries(['CHAT_CHANGED','CHAT_LOADED','GENERATION_STARTED','GENERATION_ENDED','GENERATION_STOPPED',
        'MESSAGE_EDITED','MESSAGE_DELETED','MESSAGE_SWIPED','MESSAGE_SWIPE_DELETED','GROUP_MEMBER_DRAFTED','MAIN_API_CHANGED'].map(k=>[k,k]));
    const storage={getItem:k=>data.get(k)||null,setItem(k,v){stats.persist++;data.set(k,v);},removeItem:k=>data.delete(k)};
    const sandbox=createContext({console,Map,Set,WeakSet,JSON,AbortController,
        localStorage:storage,performance:{now:()=>control.slow?(control.clock+=25):performance.now()},
        setTimeout(fn){queueMicrotask(()=>{const act=control.onYield;control.onYield=null;if(act)act();fn();});},
        document:{getElementById:()=>panel,querySelector:()=>null}});
    const stubs={
        'script.js':{setExtensionPrompt:(key,value,position,depth,scan,role)=>slots.set(key,{value,position,depth,scan,role}),
            extension_prompt_types:{NONE:-1,IN_CHAT:1},extension_prompt_roles:{SYSTEM:0}},
        'extensions.js':{getContext:()=>control.context,extension_settings},
        'graph-migration.js':{loadCharacterEntityRegistry:()=>control.registry,loadSessionEntityRegistry:()=>[]},
        'generate.js':{generateMemoryExtract:async(...args)=>{stats.calls++;return control.extract?control.extract(...args):control.response;}},
        'macros.js':{setMacroContent:(key,value)=>macros.set(key,value),isMacroActive:()=>control.macro,MACRO_NAMES:{state_ledger:'ledger'}},
        'logging.js':{smLog:()=>{}},'unified-inject.js':{invalidateUnifiedCache:()=>stats.invalidations++},
        'trim-stats.js':{reportTierTrimStats:()=>{}},
    };
    const modules=new Map();
    function load(id) {
        if(modules.has(id))return modules.get(id);
        const stub=stubs[path.basename(id)];
        const mod=stub?new SyntheticModule(Object.keys(stub),function(){for(const key of Object.keys(stub))this.setExport(key,stub[key]);},
            {identifier:id,context:sandbox}):new SourceTextModule(readFileSync(id,'utf8'),{identifier:id,context:sandbox});
        modules.set(id,mod);return mod;
    }
    const mod=load(path.resolve(root,'..','state-ledger.js'));
    await mod.link((spec,ref)=>load(path.resolve(path.dirname(ref.identifier),spec)));
    await mod.evaluate();
    return {api:mod.namespace,control,stats,data,slots,macros,panel,bus,eventTypes,sandbox,extension_settings,
        get s(){return extension_settings.smart_memory;},get c(){return control.context;},
        get slot(){return slots.get('smart_memory_state_ledger')?.value||'';},
        hooks(){mod.namespace.registerRuSceneHooks(bus,eventTypes);},
        event(name,...args){return bus.emit(eventTypes[name],...args);},
        run(chat=turn,type='normal'){return sandbox.smartMemoryRuSceneTurn_v2(chat,8192,()=>{throw Error('interceptor must not abort ST');},type);},
    };
}
