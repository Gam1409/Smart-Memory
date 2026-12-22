// SPDX-License-Identifier: AGPL-3.0-or-later
// RU Scene 0.2.1 — local state and non-destructive projection for Smart Memory.
import {normalize, clean, bad, actorNames, accessoriesIn, newScene, uncertain} from './engine.js';
import {busy, erase, localCandidates, memoryKey, replay, syncLocal} from './memory.js';
import {mentions, select, tags, types} from './priority.js';

const labels={
    character:{location:'место',carried_items:'вещи',outfit_disguise:'одежда',injuries:'травмы',active_goal:'намерение',mood:'настроение'},
    object:{owner:'владелец',location:'место',condition:'состояние',status:'статус'},
    place:{occupants:'присутствуют',hazards:'опасности',damage:'повреждения',accessibility:'доступ',political_control:'контроль'},
    faction:{leadership:'лидер',objective:'цель',alliances:'союзники',hostility_level:'отношение'},
};
const noise=/^(?:нет данных|неизвестн[оаы]?|не (?:указано|упомянуто|уточнено|применимо)|unknown|none|none mentioned|n\/a|not mentioned|unspecified)[.!]?$/iu;
const putDown=/положи|отда[лв]|передал|остави|сброси|постави|отложи|убра[лв]|сня[лт]|выложи|потерял|выронил|уронил|больше не (?:держит|несет|носит)|перестал[аи]? держать|put down|left on|no longer hold/u;
const nothing=/руки свободны|обе руки пусты|освободил[аи]? (?:обе )?руки|вещей при себе нет|держать нечего|empty.hand/u;
function safe(v,max=185) {
    return typeof v==='string' && v.trim().length>0 && v.length<=max && !bad.test(v) &&
        !/[\n\r|]/u.test(v) && !noise.test(v.trim());
}
function mapRows(ledger) {
    const rows=[];
    for(const [k,f] of Object.entries(ledger||{})) {
        const [name,type]=k.split('|');
        if(!Object.hasOwn(labels,type)||!f||typeof f!=='object')continue;
        const entity=f._name||name;
        if(!safe(entity,48))continue;
        const actor=type==='character'?entity:'';
        for(const [field,label] of Object.entries(labels[type])) {
            const raw=f[field];
            if(typeof raw!=='string') continue;
            const parts=['carried_items','outfit_disguise'].includes(field)?raw.split(/\s*;\s*/u):[raw];
            for (const part of parts) {
                if(!safe(part))continue;
                const text=part.trim(),low=normalize(text);
                let kind=type==='character'?field==='location'?'position':field==='carried_items'?'prop':
                    field==='outfit_disguise'?'garment':'other':type==='object'?'prop':type;
                const ids=tags((type==='object'?entity+' ':'')+text);
                if(kind==='garment'&&accessoriesIn(low).length&&!/куртк|рубашк|кофт|шапк|пальто|свитер/u.test(low))kind='accessory';
                const occupied=kind==='prop' && !nothing.test(low) && !putDown.test(low) &&
                    (busy(low) || /в (?:левой |правой )?руке|обе руки заняты|in (?:both )?hands|holding|holds\b/u.test(low));
                rows.push({kind,actor,field,entity:actor?'':entity,ids,busy:occupied,line:entity+' · '+label+' — '+text,
                    at:null,source:'State Ledger',entityType:type,removed:putDown.test(low)});
            }
        }
    }
    return rows;
}
export function config(c={},s={},ledger) {
    const names=Object.entries(ledger||{}).filter(([key])=>key.endsWith('|character')).map(([key,f])=>f?._name||key.split('|')[0]);
    const rawBudget=Number(s.state_ledger_inject_budget??200);
    const budget=Math.min(480,Math.max(0,Math.floor((Number.isFinite(rawBudget)?rawBudget:200)*4)));
    return {names:actorNames({names:[s.ru_scene_names,c.name2,...names,c.name1].filter(Boolean).join(',')}).join(', '),
            details:true,layers:true,extras:true,story:false,window:12,scope:s.ru_scene_scope||'',
            limit:Math.min(budget,[160,320,480].includes(+s.ru_scene_budget)?+s.ru_scene_budget:320)};
}
export const custom=s=>['local','rank'].includes(s?.ru_scene_mode);
export function clearLocal(c,s) {return erase(memoryKey(c,config(c,s,{})));}
function same(a,b) {return a&&b&&normalize(a)===normalize(b);}
function combine(facts,ledger,chat) {
    const last=chat.length-1;
    const cards=mapRows(ledger);
    const actors=[...new Set(cards.map(row=>row.actor).concat(facts.map(row=>row.actor)).filter(Boolean))];
    const texts=[];
    for(const message of chat.slice(-12)) {
        // A bare "она" must not invalidate every woman's clothes or belongings.
        let antecedent='';
        for(const text of normalize(clean(message)).split(/(?<=[.!?…])\s+|\n+/u)) {
            const check=text.replace(/больше не (?=(?:держит|несет|носит))/gu,'');
            if(!text || /[?]/u.test(text) || uncertain.test(check)){antecedent='';continue;}
            const named=actors.filter(actor=>mentions(text,actor));
            const actor=named.length===1?named[0]:!named.length&&/^(?:он|она|на ней|на нем) /u.test(text)?antecedent:'';
            antecedent=actor;
            texts.push({text,actor});
        }
    }
    const reset=texts.some(({text})=>newScene.test(text));
    const relevant=facts.filter(f=>f.at>=last-11);
    const merged=cards.filter(row=>{
        if (['garment','accessory'].includes(row.kind) && texts.some(({text,actor})=>
            same(actor,row.actor) && /снял[аи]? |скинул|стянул|переодел|сменила одежду|надел[аи]? |расстегнул|застегнул/u.test(text) &&
            (tags(text).some(id=>row.ids.includes(id)) || /переодел|сменила одежду/u.test(text))))return false;
        // A time/scene change makes positions and occupied hands unreliable, not clothing or ownership.
        if(reset && (['position','place'].includes(row.kind) || row.busy ||
            row.entityType==='object'&&row.field==='location'))return false;
        // Never mutate the underlying field after a guess. Mask old information for this turn.
        if (row.kind==='prop' && row.actor && texts.some(({text,actor})=>same(actor,row.actor)&&
            ((nothing.test(text)&&row.busy) || (putDown.test(text)&&tags(text).some(id=>row.ids.includes(id))))))return false;
        return !relevant.some(f=>{
            if(row.actor && !same(row.actor,f.actor))return false;
            if(f.kind==='position' && row.kind==='position')return true;
            if(row.kind!=='prop' && row.kind!==f.kind)return false;
            if(!f.ids.some(id=>row.ids.includes(id)))return false;
            if(row.entity && row.field==='owner')return false;
            return f.kind==='prop'||f.kind==='garment'||f.kind==='accessory'||f.kind==='barrier';
        });
    });
    return [...relevant,...merged];
}
export async function plan(c,s,ledger,chat,type='normal',options={}) {
    const cfg=config(c,s,ledger);
    const empty={text:'',picked:[],limit:cfg.limit,count:0};
    if (!types.includes(type)||!Array.isArray(chat)||!chat.length||!s.enabled||!s.state_ledger_enabled||!custom(s))return empty;
    const raw=chat.filter(m=>m&&!m.is_system).map(m=>({...m,extra:m.extra?{...m.extra}:undefined}));
    let facts,info;
    if(s.ru_scene_mode==='local') {
        // Snapshot messages before yielding. Skip alternate swipes discarded by ST.
        const items=raw.map(({mes,is_user,extra})=>({mes,is_user,extra}));
        const useStore=!!cfg.scope && c.chatMetadata?.smartMemory?.freshStart!==true && !!(c.chatId||c.getCurrentChatId?.());
        const result=await syncLocal(items,cfg,memoryKey(c,cfg),{...options,persist:useStore&&type!=='swipe'&&type!=='regenerate',
            rebuild:!useStore||options.rebuild});
        if(!result)return null;
        facts=result.candidates;
        info=(useStore&&result.storage?'Локально':'Без записи на диск')+' · '+result.reused+' из кэша, прочитано '+result.added;
    } else {
        const tail=raw.slice(-12);
        const current=localCandidates(replay(tail,cfg),cfg).map(x=>({...x,at:x.at+raw.length-tail.length}));
        facts=combine(current,ledger,raw);
        info='State Ledger + последние '+tail.length+' сообщений';
    }
    return {...select(facts,raw,cfg,type,!!c.groupId,cfg.limit),info};
}
export function describe(r) {
    if(!r)return 'Чат изменился, результат отменён.';
    const lines=[r.info||'Нет активного режима',r.text.length+' / '+r.limit+' знаков · выбрано '+r.picked.length+' из '+r.count];
    for(const row of r.picked)lines.push('• '+row.line+'\n  '+row.source+' · '+row.reason+' ('+row.score+')');
    if(!r.picked.length)lines.push('Подходящих фактов нет. Блок пуст.');
    return lines.join('\n');
}
