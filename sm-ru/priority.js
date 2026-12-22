// SPDX-License-Identifier: AGPL-3.0-or-later
// Relevance requires an action or an explicit link, not just recency or an actor's name.
import {normalize, objects, partitions, layers, bad, more, actorNames, windowSize,
        clean, accessoriesIn} from './engine.js';
export const types=['normal','regenerate','continue','swipe','group_chat'];
export const budgetOf=c=>[160,320,480].includes(+c.budget)?+c.budget:320;
const hands=/протян|переда|пода[йлв]|подава|подал|возьм|взя[лт]|держ[аи]|вруч|отда[йлв]|приня[лт]|лови|пойма|забер|подхват|рук[аиуео]|ладон|пальц|пожат|дотян|подерж|дать|дай |hand(?:s|ed)?\b|offer|take\b|g[iа]ve\b/u;
const sight=/посмотр|смотр|взгля|взгляд|оберн|оглян|поверну|глянул|выгля|загля|разгляд|видн|видел|увид|замет|обзор|скрыв|слева|справа|проход|штор|занавес|look|glance|see\b|view\b/u;
const sound=/слыш|услыш|шепот|шепну|голос|звук|прислуш|шум|hear|listen/u;
const travel=/где |подой|подош|выход|войти|вошл|встал|сел[аи]? |выйти|вышл|местополож|куда |положени[ея]|передвин|пересесть|пересел|стоит|располож|рядом|проход|where |approach|move to/u;
const outfit=/одежд|одет[аы]?|наряд|гардероб|переод|разделась|outfit|wearing/u;
const ornaments=/украшени|аксессуар|бижутер|jewell?ery/u;
const transfer=/протян|переда|пода[йлв]|подал|вруч|дай |дать |отдал|передай|offer|handed/u;
const carry=/несет|несла|несли|при себе|с собой|в руках|во что упак|инвентар|carrying/u;
const en=[['рюкзак',/backpack|rucksack|schoolbag/],['телефон',/phone/],['ключ',/\bkeys?\b/],['сумка',/\bbag\b/],['занавеска',/curtain/],['дверь',/\bdoor/],['спинка',/seat ?back/],['окно',/window/],['свитер',/sweater/],['куртка',/jacket/],['рубашка',/\bshirt/],['серьга',/earring/],['заколка',/hair ?clip/],['цепочка',/necklace|chain/],['вода',/bottle/]];
export function tags(t) {
    const low=normalize(t);
    return [...new Set([...objects,...partitions,...layers,...en].filter(([,re])=>re.test(low)).map(([id])=>id)
        .concat(accessoriesIn(low).map(x=>x.id)))];
}
export function mentions(text,name) {
    if(!name) return false;
    const n=normalize(name.trim()),w=normalize(text).split(/[^\p{L}\p{M}\d'-]+/u);
    if(w.includes(n)) return true;
    if(n.includes(' ')) return (' '+w.join(' ')+' ').includes(' '+n+' ');
    const stem=n.slice(0,-1);
    if(n.endsWith('а')) return ['у','е','ой','ы','и','ою'].some(e=>w.includes(stem+e));
    if(n.endsWith('я')) return ['ю','е','ей','и'].some(e=>w.includes(stem+e));
    if(/[бвгджзклмнпрстфхцчшщ]$/u.test(n)) return ['а','у','ом','е'].some(e=>w.includes(n+e));
    return false;
}
function task(chat,cfg,rows,type) {
    const end=chat.length-1,tail=chat[end],last=normalize(String(tail?.mes||'').trim().slice(-1100));
    const auto=type==='continue' || !tail?.is_user || more.test(last);
    let focus=last;
    if (more.test(focus) || !focus) {
        const prev=chat.slice(-4,-1).reverse().map(m=>clean(m)).find(t=>t&&!more.test(t));
        focus=normalize((prev||'').slice(-650));
    }
    const names=[...new Set([...actorNames(cfg),...rows.map(r=>r.actor).filter(Boolean)])];
    const actors=names.filter(n=>mentions(focus,n)).map(normalize);
    const playerOnly=/^(?:я|мне|меня|мой|моя)\s/u.test(focus)&&!actors.length;
    const ids=tags(focus);
    const itemOnly=ids.some(id=>!['окно','занавеска','спинка','дверь','перегородка'].includes(id)) &&
        !/проход|окн[ауо]|сзади|оберн|через|ширм|штор|за спинк/u.test(focus);
    return {auto,focus,actors,end,playerOnly,ids,hands:hands.test(focus),sight:!itemOnly && sight.test(focus),
        sound:sound.test(focus),travel:!itemOnly && travel.test(focus),transfer:transfer.test(focus),
        ageLimit:windowSize(cfg),wear:outfit.test(focus),jewels:ornaments.test(focus),carry:carry.test(focus)};
}
function rate(r,q) {
    const actor=normalize(r.actor||'');
    const exact=q.actors.includes(actor), age=r.at==null?null:q.end-r.at;
    const isShared=['barrier','view','space','place'].includes(r.kind);
    const related=exact || (!q.actors.length && !q.playerOnly) || (!actor && !q.actors.length);
    const ids=r.ids||[], hit=ids.some(id=>q.ids.includes(id)) || (r.entity && mentions(q.focus,r.entity));
    const field=r.field;
    const isAttire=r.kind==='garment' || r.kind==='accessory';
    const isVision=q.sight || q.travel;
    let score=0,reason='';
    const add=(n,t)=>{ if(n>score){score=n;reason=t;} };
    if (!r.line || bad.test(r.line) || /[\r\n]/.test(r.line) || r.suppressed) return null;
    // The user's own fresh assertions have just gone into the ordinary prompt.
    if (!q.auto && age===0) return null;
    if (q.actors.length && actor && !exact && !isShared && !(hit && r.kind==='prop' && r.entity)) return null;
    if (hit && (!isAttire || related) && !['mood','active_goal','injuries'].includes(field)) add(105,'назван предмет');
    if (q.hands && related && r.busy && (exact||!q.ids.length||hit||q.transfer)) add(130,'заняты руки');
    if (q.hands && exact && field==='carried_items' && !hit && !r.removed && !/свободн|пусты/iu.test(r.line) && /рук|ладон|нести|несет|hold|hand/iu.test(r.line)) add(76,'предметы при передаче');
    if (q.carry && related && (field==='carried_items'||r.busy)) add(95,'что при себе');
    if ((isVision || q.sound || q.transfer) && r.kind==='position' && (exact||(!q.actors.length && q.travel))) add(91,'расположение участника');
    if (r.kind==='view' && (/слыш|громк|слух|hear|sound/u.test(normalize(r.line))?q.sound:q.sight)
        && (!actor||exact||!q.actors.length)) add(90,q.sound?'слышимость':'видимость');
    if ((r.kind==='barrier' || r.kind==='space') && isVision) add(72,'граница обзора или пути');
    if (r.kind==='place' && (isVision||q.sound) && (hit||r.here)) add(78,'место действия');
    if (isAttire && related && ((q.wear && r.kind==='garment' && !r.removed) || (q.jewels && r.kind==='accessory'))) add(88,'запрос об одежде или аксессуарах');
    if (field==='active_goal' && (q.auto||/план|собира|хотел|цел[ьи]|намерен|задач|goal/.test(q.focus)) && related) add(86,'текущее намерение');
    if (field==='injuries' && related && /травм|болит|болел|ран[аыуе]|бинт|ссадин|перевяз|hurt|injur/u.test(q.focus)) add(92,'физическое состояние');
    if (field==='mood' && related && /настроен|самочувств|расстро|груст|злится|mood/u.test(q.focus)) add(92,'настроение');
    if (q.auto && age!==null && age<=Math.min(3,q.ageLimit) && (related||isShared) && !isAttire &&
        (r.kind==='position'||r.busy||r.kind==='prop'&&/протян|переда|оставил|приоткр/u.test(normalize(r.line)))) add(62,'недавнее действие');
    if (r.kind==='position' && q.sight && !q.actors.length && !q.playerOnly) add(56,'обзор');
    if (!score) return null;
    if (exact) score+=12;
    if (age!==null) score+=age<=2?12:age<=q.ageLimit?5:-12;
    return { ...r,score,reason };
}
export function select(rows,chat,cfg,type='normal',group=false,cap=budgetOf(cfg)) {
    cap=Number.isFinite(cap)?Math.min(480,Math.max(0,Math.floor(cap))):budgetOf(cfg);
    const base={text:'',picked:[],count:rows.length,limit:cap};
    if (!types.includes(type)||!chat.length) return base;
    const q=task(chat,cfg,rows,type);
    const ranked=rows.map(r=>rate(r,q)).filter(Boolean).sort((a,b)=>b.score-a.score||(b.at??-1)-(a.at??-1));
    const lines=[],picked=[];
    const fits=line=>[...lines,line].join('\n').length<=cap;
    const seen=new Set(),perActor=new Map();
    for (const r of ranked) {
        const id=normalize(r.line).replace(/\s+/g,' ').trim();
        if (seen.has(id)|| !fits(r.line)) continue;
        if (r.field==='active_goal' && !q.actors.length && picked.some(x=>x.field==='active_goal')) continue;
        if (r.actor && (perActor.get(r.actor)||0)>=3) continue;
        if (r.kind==='prop' && r.ids?.length && picked.some(x=>x.kind==='prop'&&x.actor===r.actor&&x.ids?.some(k=>r.ids.includes(k))&&x.field===r.field)) continue;
        lines.push(r.line);picked.push(r);seen.add(id);
        perActor.set(r.actor,(perActor.get(r.actor)||0)+1);
        if(lines.length>=4) break;
    }
    return {...base,text:lines.join('\n'),picked};
}
