// SPDX-License-Identifier: AGPL-3.0-or-later
// Browser cache of derived Russian facts. The visible branch remains authoritative.
import {recentFacts, wardrobeRows, accessoryRows, formatAccessory, normalize, actorNames,
        bad, accessoriesIn, layers} from './engine.js';

// Keep the storage namespace so a rebuilt v3 snapshot replaces the old cache instead of orphaning it.
const version=3;
const serialize=(_k,v)=>v instanceof Map ? {mapEntries:[...v]} : v instanceof Set ? {setItems:[...v]} : v;
const restore=(_k,v)=>Array.isArray(v?.mapEntries) ? new Map(v.mapEntries) : Array.isArray(v?.setItems) ? new Set(v.setItems) : v;
export function memoryKey(c,cfg) {
    const owner=c.groupId!==undefined && c.groupId!==null && c.groupId!=='' ? ['group',c.groupId] : ['solo',c.characters?.[c.characterId]?.avatar ?? c.characterId];
    return 'SmartMemoryRU/2/'+JSON.stringify([cfg.scope||'',...owner,c.chatId||c.getCurrentChatId?.()]);
}
export function localStore() {
    try { return globalThis.localStorage; } catch { return undefined; }
}
export function erase(key,store=localStore()) {
    try { store?.removeItem(key); return !!store; } catch { return false; }
}
function blank(options) {
    return {version,options,n:0,mark:'',details:{byKey:new Map()}, clothes:{people:new Map()}, extra:{ledger:new Map()}};
}
function optionsOf(cfg) {
    return JSON.stringify([actorNames(cfg),!!cfg.details,!!cfg.layers,!!cfg.extras]);
}
// Fast change detector only. Includes boundaries, role and exclusion flags. It is not a security check.
function prefix(chat,n) {
    let a=5381, b=17041;
    for (let i=0;i<n;i++) {
        const m=chat[i]||{},e=m.extra, raw=typeof m.mes==='string'?m.mes:'';
        const include=raw.length<=12000 && !m.is_system && !e?.tool_invocations?.length && !e?.file && !e?.fileLength && !e?.media?.length;
        const t=include?raw:'';
        a=(Math.imul(33,a)^t.length)>>>0;
        b=(Math.imul(b,31)+(m.is_user?17:23)+(include?2:7))>>>0;
        for(let j=0;j<t.length;j++) {
            const c=t.charCodeAt(j);
            a=(Math.imul(a,33)^c)>>>0; b=(Math.imul(b,31)+c)>>>0;
        }
    }
    return a+'.'+b;
}
function wellFormed(v) {
    const text=(x,max=178)=>typeof x==='string' && x.length<=max && !bad.test(x) && !/[\r\n]/u.test(x);
    const time=x=>Number.isSafeInteger(x) && x>=0 && x<v.n;
    const named=x=>text(x,48);
    const map=(m,limit)=>m instanceof Map && m.size<=limit;
    const ids=new Set(layers.map(([id])=>id));
    const d=v.details, c=v.clothes, e=v.extra;
    if (!d || !c || !e || !map(d.byKey,112) || !map(c.people,12) || !map(e.ledger,240)) return false;
    if (d.seq!==undefined && (!Number.isSafeInteger(d.seq)||d.seq<0||d.seq>Math.max(1,v.n)*4400)) return false;
    if (d.lastActor!==undefined && !named(d.lastActor)) return false;
    for (const [k,r] of d.byKey) {
        if (!text(k,128) || !r || !text(r.s) || !named(r.actor) || !time(r.at) ||
            !Number.isSafeInteger(r.seq) || r.seq<1 || r.seq>(d.seq||0) ||
            !['prop','barrier','position','garment','view','space'].includes(r.kind) ||
            !Array.isArray(r.keys) || !r.keys.length || r.keys.length>80 || !r.keys.includes(k) ||
            r.keys.some(x=>!text(x,128))) return false;
    }
    if (d.anchor!==undefined && d.anchor!==null) {
        const a=d.anchor;
        if (!text(a.key,128) || !named(a.actor) || !text(a.s) || !time(a.i)) return false;
    }
    if (c.previous!==undefined && !named(c.previous)) return false;
    if (c.priorMsg!==undefined && (!Number.isSafeInteger(c.priorMsg)||c.priorMsg< -2||c.priorMsg>v.n)) return false;
    for (const [actor,p] of c.people) {
        if (!named(actor) || !p || !map(p.on,ids.size) || !(p.off instanceof Set) || p.off.size>ids.size ||
            !map(p.above,ids.size) || !map(p.stamp,ids.size)) return false;
        for (const [id,flag] of p.on) if (!ids.has(id) || !['','расстёгнуто','застёгнуто'].includes(flag) || p.off.has(id) || !time(p.stamp.get(id))) return false;
        for (const id of p.off) if (!ids.has(id) || !time(p.stamp.get(id))) return false;
        for (const [id,at] of p.stamp) if (!ids.has(id) || !time(at)) return false;
        const lowers=new Set();
        for (const [upper,lower] of p.above) {
            if (!p.on.has(upper)||!p.on.has(lower)||upper===lower||lowers.has(lower)) return false;
            lowers.add(lower);
            const visited=new Set();let node=upper;
            while (p.above.has(node)) {
                if (visited.has(node)) return false;
                visited.add(node);node=p.above.get(node);
            }
        }
    }
    if (e.prev!==undefined && !named(e.prev)) return false;
    if (e.last!==undefined && e.last!==null && (!text(e.last.id,48)||!['','Л','П','1','2','обе'].includes(e.last.slot))) return false;
    for (const [k,r] of e.ledger) {
        if (!r || !named(r.actor) || !text(r.id,48) || k!==r.actor+'/'+r.id || !text(r.tag,48) ||
            !time(r.at) || !map(r.slots,6) || !r.slots.size || (r.previousSite!==undefined && !text(r.previousSite,64))) return false;
        for (const [slot,value] of r.slots) if (!['','Л','П','1','2','обе'].includes(slot)||!text(value,96)) return false;
    }
    return true;
}
function read(raw,chat,options) {
    if (!raw || raw.length>190000) return null;
    try {
        const v=JSON.parse(raw,restore);
        if (v?.version!==version || v.options!==options || !Number.isSafeInteger(v.n) ||
            v.n<0 || v.n>chat.length || !wellFormed(v) || v.mark!==prefix(chat,v.n)) return null;
        return v;
    } catch {return null;}
}
function advance(state,msg,cfg) {
    const i=state.n++;
    if (cfg.details) recentFacts([msg],cfg,state.details,i);
    if (cfg.layers) wardrobeRows([msg],cfg,state.clothes,i);
    if (cfg.extras) accessoryRows([msg],cfg,state.extra,i);
}
export function replay(chat,cfg) {
    const state=blank(optionsOf(cfg));
    for (const msg of chat) advance(state,msg,cfg);
    return state;
}
export async function syncLocal(chat,cfg,key,{store=localStore(),rebuild=false,valid=()=>true,persist=true}={}) {
    if (!valid()) return null;
    const options=optionsOf(cfg);
    let raw=null, storage=!!store;
    try { if (!rebuild) raw=store?.getItem(key); } catch {storage=false;}
    let state=read(raw,chat,options) || blank(options);
    let start=state.n;
    async function run() {
        let then=performance.now();
        while (state.n<chat.length) {
            advance(state,chat[state.n],cfg);
            if (!(state.n%16) && performance.now()-then>16) {
                await new Promise(resolve=>setTimeout(resolve,0));
                if (!valid()) return false;
                then=performance.now();
            }
        }
        return valid();
    }
    let candidates;
    try {
        if (!await run()) return null;
        candidates=localCandidates(state,cfg);
    } catch (error) {
        if (!raw) throw error;
        state=blank(options);
        start=0;
        if (!await run()) return null;
        candidates=localCandidates(state,cfg);
    }
    if (persist && storage && (start!==chat.length || !raw || state.mark==='')) {
        state.mark=prefix(chat,chat.length);
        try {
            const data=JSON.stringify(state,serialize);
            if (data.length>190000) throw Error('local state too large');
            store.setItem(key,data);
        } catch {storage=false;}
    }
    return {state,storage,candidates,added:chat.length-start,reused:start};
}
const held=/обеими руками|обхват|держ(?:ал[аи]?|ит)|прижал|сжима|в (?:левой |правой )?рук(?:ах|е)|взял[аи]?|подхват|нес(?:ет|ла|ли)|в ладон/u;
const released=/поставил|отдал|передал|положил|переложил|отложил|выронил|уронил|опустил|отпустил|убрал|повесил|оставил|перекинул|положив|на плеч[еи]|на спине|в карман|лежит|лежал|под сиденьем/u;
export function busy(t) {
    const last=normalize(t).split(/(?<=[.!?…])\s+/u).at(-1);
    let holdAt=-1,releaseAt=-1;
    for (const match of last.matchAll(new RegExp(held.source,'gu'))) holdAt=match.index;
    for (const match of last.matchAll(new RegExp(released.source,'gu'))) releaseAt=match.index;
    // "держала в руках и положила на стол" must not leave the hands permanently occupied.
    return holdAt>=0 && holdAt>releaseAt;
}
function expandProp(x) {
    const body=x.s.replace(/^Игрок — /u,'');
    const parts=body.split(/(?<=[.!?…])\s+/u);
    const key=x.keys.find(k=>k.startsWith('p/'))?.split('/').at(-1);
    const who=x.actor || (x.s.startsWith('Игрок — ')?'Игрок':'');
    if (parts.length===2 && key && !busy(parts[1]) && released.test(normalize(parts[1]))) {
        const where=parts[1].match(/(?:на |под |в |у |к )(?:пол|стол|стул|сиден|кресл|крюч|скамь|полк|карман|подоконник|сумк|рюкзак|кроват|рук|ног)[а-яё -]{0,28}[.!]?$/iu)?.[0];
        if (where) return (who?who+' · ':'')+key+' — '+where;
    }
    if (x.actor && /^(?:он|она|на ней|на нем) /iu.test(body)) return x.actor+' · '+body;
    return x.s;
}
export function localCandidates(state,cfg) {
    const rows=[];
    if (cfg.details) {
        const keys=state.details.byKey,seen=new Set();
        for (const x of keys.values()) {
            if (seen.has(x.seq) || x.keys.some(k=>keys.get(k)?.seq!==x.seq)) continue;
            seen.add(x.seq);
            if (bad.test(x.s)) continue;
            const ids=x.keys.filter(k=>/^(?:p|c)\//u.test(k)).map(k=>k.split('/').at(-1));
            const line=expandProp(x);
            const isProp=x.kind==='prop';
            if (cfg.extras && accessoriesIn(normalize(x.s)).length && !isProp && x.kind!=='position') continue;
            rows.push({kind:x.kind,at:x.at,actor:x.actor,line,ids,
                       busy:isProp && busy(x.s),source:'текст'});
        }
    }
    if (cfg.layers) for (const [actor,{on,off,above,stamp}] of state.clothes.people) {
        const done=new Set(),inside=new Set(above.values());
        for (const id of on.keys()) {
            if (inside.has(id)) continue;
            let x=id;
            const chain=[];
            while(x && !done.has(x) && on.has(x)) {done.add(x);chain.unshift(x);x=above.get(x);}
            if (!chain.length) continue;
            const label=chain.map(k=>k+(on.get(k)?' ('+on.get(k)+')':'')).join(' → ');
            rows.push({kind:'garment',actor,ids:chain,at:Math.max(...chain.map(k=>stamp.get(k))),
                       line:actor+(chain.length>1?' · изнутри наружу — ':' · надето — ')+label+'.',source:'слои'});
        }
        for(const id of off) rows.push({kind:'garment',actor,ids:[id],at:stamp.get(id),removed:true,
                                       line:actor+' · снято — '+id+'.',source:'слои'});
    }
    if (cfg.extras) for(const row of state.extra.ledger.values()) {
        rows.push({kind:'accessory',actor:row.actor,at:row.at,ids:[row.id,...accessoriesIn(row.tag||'').map(x=>x.id)],
                   line:formatAccessory(row),source:'аксессуары'});
    }
    return rows;
}
