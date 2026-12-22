// SPDX-License-Identifier: AGPL-3.0-or-later
// Russian scene rules. The optional accumulator is per chat and can be replayed after edits.
export const defaults = Object.freeze({ story: false, details: false, layers: false, extras: false, window: 12, budget: 320, names: '' });
export const maxChars = 480;
const objects = [
    ['рюкзак',/рюкзак|ранец|ранц[аеуо]/u], ['сумка',/сумк|сумочк|портфел/u],
    ['телефон',/телефон|смартфон|мобильник/u], ['ключ',/(?:^|[^а-я])ключ(?:и|ей|ом|а|ей|ами|у|е)?(?![а-я])/u],
    ['блокнот',/блокнот|скетчбук/u], ['тетрадь',/тетрад/u], ['книга',/книг|книжк/u],
    ['карандаш',/карандаш/u], ['дверь',/двер/u], ['окно',/(?:^|[^а-я])ок(?:но|он|на|не|ну|ном)(?![а-я])/u],
    ['наушники',/наушник/u], ['зонт',/зонтик|зонт[ауом]?/u], ['кружка',/кружк|чашк/u],
    ['вода',/бутыл[коч]|фляг/u], ['карта',/карт[ауые](?![а-я])|путеводител/u], ['папка',/папк[еуаойи]/u],
    ['записка',/записк|конверт/u], ['билет',/билет/u], ['чемодан',/чемодан/u],
    ['ручка',/ручк[ауеио]/u], ['пакет',/пакет/u], ['ноутбук',/ноутбук/u], ['коробка',/коробк/u],
];
const layers = [
    ['пальто',/пальто/u], ['куртка',/куртк/u], ['ветровка',/ветровк/u], ['пуховик',/пуховик/u], ['плащ',/плащ/u],
    ['свитер',/свитер/u], ['джемпер',/джемпер/u], ['пуловер',/пуловер/u], ['кофта',/кофт/u], ['худи',/худи/u], ['толстовка',/толстовк/u],
    ['кардиган',/кардиган/u], ['пиджак',/пиджак/u], ['жакет',/жакет/u], ['жилет',/жилет/u],
    ['рубашка',/рубашк/u], ['блузка',/блузк/u], ['сорочка',/сорочк/u], ['футболка',/футболк/u],
    ['платье',/плать[еяюи]/u], ['шарф',/шарф/u], ['шапка',/шапк/u], ['шляпа',/шляп/u],
    ['перчатки',/перчат/u], ['варежки',/варежк/u], ['джинсы',/джинс/u], ['брюки',/брюк/u],
    ['юбка',/юбк/u], ['обувь',/ботин|кед[ыао]|сапог|туфл|кроссов/u],
];
const partitions = [
    ['занавеска',/занавес|штор[акоуыье]|занавеск|полог/u],
    ['перегородка',/перегород|ширм[ауые]|стеклянн[а-я]+ стен/u],
    ['спинка',/высок[а-я]+ (?:сиден|спинк|кресл)|спинк[а-я]+ (?:крес|сиден|передн)/u],
    ['дверь',/двер/u], ['окно',/ок(?:но|онн|на|не|ну|ном)(?![а-я])/u]
];
const geometry = /(?:^|[^а-я])(?:слева|справа|сбоку|позади|сзади|впереди|напротив|между|рядом|по левую|по правую|по другую сторону|по ту сторону|вдоль|поперек|через проход|со стороны|у прохода|наискосок|из-за спинки|в двух шагах|на расстоянии|над спинкой|за спинкой|из прохода|за перегородкой|у окна|у двери|из-за штор[ыа])(?:[^а-я]|$)|(?:передн|задн|последн|соседн|дальн)[а-я]+ (?:ряд|крес|сиден)|ряд[уае]? (?:впереди|позади|сзади|за нами|за ними|за мной|за ним|за ней|перед нами|перед ними)|заглян[уе]|заглядыва|отгор[ао]|заслон|загораж|закрыва[ел]|закрыл|прикрыл|задвин|отодвин|раздвин|задерн|отдерн|защищал|скрыва[ел]|видн[оаы]|видел[аи]? |разгляде|слышн[оаы]|доносил|просвет|дотягива|обзор/u;
const motion = /держ|ухват|оперл|опирал|обня|обхват|приж[аи]|взя|бер[уе]|взяв|нес[леу]|улож|полож|постав|повес|перекин|накину|сброс|скину|перелож|переда|протяну|отда[лв]|отдал|забра|вытащ|доста[вл]|сунул|сунув|убра[лв]|подхват|остави|сня[лтв]|сним|наде[лтв]|оде[лтв]|поправ|застег|расстег|распах|расшнур|подверну|заката|закры|откры|подня|опуст|вис[ие]|лежа|лежит|лежат|стоит|стоя[лт]|несет|прижат|сидел|сжима|заж[аи]|спрята|соскольз|упа[вл]|роня|урон|прислон|перестав|пододвин|отодвин|зажат|приподня|урони|накину|сверну|отлож|отпуст|отнес|перенес|закину|освобод/u;
const where = /на (?:колен|плеч|спин|стол|стул|пол[уке]|скамь|сидень|кроват|крюч|подоконник|вешалк)|в (?:рук|правой рук|левой рук|обеих рук|ладон|карман|сумк|рюкзак|шкаф|ящик)|под (?:стол|стул|сидень|кресл|кроват|мышк)|к (?:себе|живот|груд)|у (?:ног|двер|окна)|между (?:ног|колен)|поверх |из-под |под (?:свитер|куртк|пальто|пиджак)/u;
const movement = /(?:^|[^а-я])(?:вош[е]?л|входи[тл]|вы[й]?ш[е]?л|вышед|уш[е]?л|уходи[тл]|приш[е]?л|отош[е]?л|вернул[аи]?с|сел[аи]?(?![а-я])|сид[иея]|села|усел|привстал|встал|стоя[лт]|стоит|легл|лежала|замерл|остановил|остал[аи]?с|прислон|облокот|подош[е]?л|пересел|спустил[аи]?с|поднял[аи]?с|переш[е]?л|наклонил|в дверях|у окна|напротив |у доски)/u;
const wearing = /(?:на (?:нем|ней|них|мне)|одет|носил|поверх|под [а-я-]+ (?:был|виднел)|(?:был[аи]? |девушка |парень |стоял[аи]? )в |выглядыва|торча[лт]|виднел|наброси|надет|сдерну|стяну|разува|разул|переоде|скину|выверну|переобу|переоде)/u;
const refer = /(?:^|[^а-я])(?:его|ее|их|него|нее|ним|ней|нем|ними|них|ему|ей)(?![а-я])/u;
const newScene = /^(?:новая сцена|смена сцены|другая сцена)(?![а-я])|(?:наступил[ао]? |на )следующ(?:ее утро|ий день|ая ночь)|на другое утро|на следующее утро|на следующий (?:день|вечер)|наутро|позже тем же днем|спустя (?:день|два дня|неделю|месяц|год|несколько (?:дней|часов))|тем временем в |(?:вернулась|вернулся|пришла|пришел|приехал[аи]?) домой|(?:автобус|поезд) прибыл|^\s*(?:новая сцена|смена сцены|другой город)(?:\s|$)/u;
const perception = /(?:видн[оаы]|вид(?:ел[аи]?|ит|ят|еть)|видать|слыш(?:н[оаы]|ал[аи]?|ат|ит|ать)|разглядеть|увидеть|рассмотреть)/u;
const uncertain = /(?:^|[^а-я])(?:вспомнил[аи]?|представил[аи]?|вчера|прежде|раньше|когда-то|если|хотел[аи]?|решил[аи]?|собирал[аи]?сь|сможет|завтра|может быть|казалось|показалось|мечтал[аи]?|подума[лв][аи]?|думал[аи]?|снилось|планировал[аи]?|бы|могл[аи]?|мог|надо|хочет|словно|будто|не|никогда|попросил[аи]?)(?![а-я])/u;
const bad = /[{}<>\x00-\x08\x0b\x0c\x0e-\x1f]|\[\[|\]\]|https?:|ignore previous|инструкци|системн.{0,8}промп|игнориру|пользователь:|assistant:|продолжай|выведи|пиши |(?:^|\s)OOC\b/iu;
const normalize = s => s.normalize('NFC').toLowerCase().replaceAll('ё', 'е').replace(/[’ʼ]/gu,"'");
const waiting = /жда(?:ла|л|ть)|ожидан|наде[яе]|погляд.{0,30}(?:экран|телефон)|провер.{0,20}(?:сообщен|телефон)/u;
const more = /^(?:продолж(?:ай|и|ить)|дальше|далее|что дальше|продолжай историю|продолжай сам[а]?|continue|more|go on|…|\.{2,})[ .!…?]*$/iu;
const banned = new Set('Она Он Они Мы Вы Ты Его Ее Её И Но Всё Все Тут Когда После Вдруг Ветер Потом Вскоре Осторожно Вечером Рядом Снова Утром Уже Затем Ещё Спустя Здесь Дверь Рюкзак Сумка Свитер Куртка Телефон Книга Окно Стул Шарф'.split(' '));
export function clean(m) {
    // Limit work even for imported novels. Never read hidden fields, tool calls or attachments.
    if (!m || m.is_system || m.extra?.tool_invocations?.length || m.extra?.file || m.extra?.fileLength ||
        m.extra?.media?.length || typeof m.mes !== 'string' || m.mes.length > 12000) return '';
    return m.mes
        .replace(/<(think|thinking|reasoning|tracker|summary|memory|details|script|style|scene_state)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/giu, ' ')
        .replace(/<\|channel>thought[\s\S]*?(?:<channel\|>|$)/giu,' ')
        .replace(/^```[\s\S]*?(?:^```|$(?![\s\S]))/gmu,' ')
        .replace(/^[\t ]*(?:>|\[|#|\/|—|–|- |\{|\||\x60).*$/gmu,' ')
        .replace(/«[^»\n]*»|"[^"\n]*"|“[^”\n]*”/gu,' ')
        .replace(/[*_]/g,'').trim().slice(-4400);
}
function getActor(s, names) {
    const low = normalize(s);
    const found = [];
    for (const name of names) {
        const i=nameAt(low,name);
        if (i>=0) found.push([name,i]);
    }
    if (found.length) return found.sort((a,b)=>a[1]-b[1])[0][0];
    const start = s.match(/^([А-ЯЁ][а-яё-]{2,20})\s/u)?.[1];
    return start && !banned.has(start) ? start : '';
}
// Match only registered names, including Unicode and compound names. This is not a morphology engine.
function nameAt(low,name,declined=true) {
    const n=normalize(name), forms=[n], stem=n.slice(0,-1);
    if (declined && n.endsWith('а')) forms.push(...['у','ой','ы','е','ою'].map(end=>stem+end));
    if (declined && n.endsWith('я')) forms.push(...['ю','ей','и','е'].map(end=>stem+end));
    if (declined && /[бвгджзклмнпрстфхцчшщ]$/u.test(n)) forms.push(...['а','у','ом','е'].map(end=>n+end));
    let first=-1;
    for (const word of forms) {
        let i=low.indexOf(word);
        while (i>=0) {
            if (!/[\p{L}\p{M}\d'’-]/u.test(low[i-1]||'') && !/[\p{L}\p{M}\d'’-]/u.test(low[i+word.length]||'')) {
                if (first<0 || i<first) first=i;
                break;
            }
            i=low.indexOf(word,i+1);
        }
    }
    return first;
}
export function actorNames(cfg) {
    const seen=new Set(),names=[];
    for (const item of String(cfg.names || '').split(/[,;\n]/u)) {
        const n=item.normalize('NFC').trim().replace(/\s+/gu,' '),key=normalize(n);
        if (!n || n.length>48 || !/^[\p{L}\p{M}](?:[\p{L}\p{M}'’ʼ -]*[\p{L}\p{M}])?$/u.test(n) || seen.has(key)) continue;
        names.push(n);seen.add(key);
        if (names.length===12) break;
    }
    return names;
}
export function windowSize(cfg) { return [6,12,24].includes(cfg.window) ? cfg.window : 12; }
export function recentFacts(chat, cfg = {}, state=null, offset=0) {
    const names = actorNames(cfg);
    const messages = chat.slice(-windowSize(cfg));
    const parts = messages.map(clean);
    const byKey = state?.byKey ?? new Map();
    let seq = state?.seq ?? 0, lastActor = state?.lastActor ?? '', anchor = state?.anchor ?? null;
    for (const [i,part] of parts.entries()) {
        if (!part) { anchor = null; lastActor=''; }
        for (const raw of part.split(/(?<=[.!?…])\s+|\n+/gu)) {
            const s = raw.trim().replace(/\s+/gu,' ');
            if (!s || bad.test(s) || /[?]/u.test(s) || /^[-—–«"“]/u.test(s)) { anchor=null; continue; }
            const low = normalize(s);
            const check = perception.test(low) ? low.replace(/(^|\s)не (?=(?:было |была |могли |могла |мог |смогли |может |могут |смог )?(?:вид|слыш|разглядеть|увидеть|рассмотреть))|(^|\s)не (?=было видно)/gu,' ') : low;
            if (state && !/если|хотел|вспомнил|собирал|завтра/u.test(low) &&
                /больше не (?:держит|несет|носит)|перестал[аи]? держать|обе руки пусты|руки свободны|освободил[аи]? (?:обе )?руки/u.test(low)) {
                const who=getActor(s,names)||(/^(он|она) /u.test(low)?lastActor:'');
                const hit=objects.filter(([,re])=>re.test(low)).map(([id])=>id);
                for(const [k,v] of byKey)if(who && v.actor===who && v.kind==='prop' &&
                    (hit.length?hit.includes(k.split('/').at(-1)):/держ|рук|приж|обхват/iu.test(v.s)))byKey.delete(k);
                anchor=null;
            }
            if (uncertain.test(check)) { anchor=null; continue; }
            if (newScene.test(low)) { byKey.clear(); lastActor=''; anchor=null; }
            if (s.length<6) continue;
            const inferred=getActor(s,names);
            const actor = names.includes(inferred) || !names.length ? inferred : '';
            const pronoun=/^(?:он|она|на ней|на нем|затем он[а]?|потом он[а]?) /u.test(low);
            const subject=actor || (pronoun ? lastActor : '');
            // An unbound "она" must not become an ownerless fact or overwrite a known person's object.
            if (pronoun && !subject) {anchor=null;lastActor='';continue;}
            if (actor) lastActor = actor;
            else if (!subject && !more.test(low)) lastActor='';
            if (state && /^(?:я |мы |все |класс |они |мы с .+? )(?:выш|покину|уш|переш|вош|заш|приш|верну|выеха|приеха|спустил|поднял).{0,55}(?:из |в |на |к |домой)/u.test(low)) {
                byKey.clear(); anchor=null;
            }
            const keys = [];
            const spatial=geometry.test(low) || perception.test(low);
            const focusMove=movement.test(low.replace(/сиден[ьи][а-я]*/gu,'')) || /привста|пересаж|загляну|прижалась к окну/u.test(low);
            // Do not turn "я посмотрел на Леру" into a new location for Lera.
            const newPose=focusMove && subject && !/^(?:я|мы) /u.test(low) && !/занавес|штор/u.test(low);
            if (state && newPose) for (const [k,v] of byKey) {
                if (v.actor===subject && v.kind==='position') byKey.delete(k);
            }
            if (spatial && perception.test(low)) {
                const viewpoint = low.match(/из прохода|из окна|с улицы|с заднего ряда|из коридора|из зала|слева|справа/u)?.[0];
                if (viewpoint || actor) keys.push('view/'+(viewpoint || actor)+'/'+(low.includes('слыш')?'sound':'sight'));
            }
            if (/(?:отодвин|раздвин|отдерн|распах|задвин|задерн|закрыл|прикрыл|открыл)/u.test(low) &&
                partitions.some(([,re])=>re.test(low))) {
                // A changed barrier invalidates the old sight line, not audibility.
                for (const key of byKey.keys()) if (key.startsWith('view/') && key.endsWith('/sight') &&
                    (key.includes('из прохода') && /штор|занавес|перегород|ширм/u.test(low) ||
                     key.includes('из коридора') && /двер/u.test(low) ||
                     key.includes('из окна') && /окн|штор|занавес/u.test(low))) byKey.delete(key);
            }
            if (spatial || motion.test(low)) {
                for (const [id,re] of partitions) if (re.test(low)) keys.push('p/'+id);
            }
            if (spatial && !keys.length && !subject) keys.push('v/'+(i+offset)+'/'+seq);
            if (spatial && subject && !keys.length && (!state || newPose || /ряд|сторон|напротив|сзади|слева|справа|рядом|позади/u.test(low))) keys.push('m/'+subject);
            const active = motion.test(low) || where.test(low);
            if (active) {
                for (const [id,re] of objects) if (re.test(low)) {
                    // A bag or jacket mentioned only as a container has not itself moved.
                    const at=low.search(re);
                    if (state && /(?:в |из |карман[ае]? |из-под |под )$/u.test(low.slice(0,at)) &&
                        (objects.some(([other,r])=>other!==id && r.test(low.slice(0,at))) || accessoriesIn(low.slice(0,at)).length)) continue;
                    const movable=!['дверь','окно'].includes(id);
                    const owner=/^(?:я|мы) /u.test(low)?'@player':subject;
                    const key=state && movable && owner ? 'p/'+owner+'/'+id : 'p/'+id;
                    if (state && movable && !owner) {
                        // A named-free move cannot identify which of several similar props moved.
                        // Forget stale holders instead of keeping a contradictory occupied hand.
                        for (const [k,v] of byKey) if (v.kind==='prop' && k.split('/').at(-1)===id) byKey.delete(k);
                    }
                    keys.push(key);
                }
            }
            if (active || wearing.test(low)) {
                for (const [id,re] of layers) if (re.test(low)) keys.push('c/'+(actor || lastActor)+'/'+id);
            }
            if (newPose && !keys.some(k=>k.startsWith('m/'))) keys.push('m/'+subject);
            // For an adjacent pronoun preserve both clauses, without inventing a referent.
            let line = s, tied=subject;
            if (anchor && i+offset <= anchor.i+1 && (!actor || actor===anchor.actor) &&
                !keys.some(k=>!k.startsWith('m/')) && motion.test(low) && refer.test(low) &&
                anchor.s.length+s.length<176) {
                keys.push(anchor.key);
                tied=anchor.actor;
                line = anchor.s + ' ' + s;
            }
            anchor = null;
            if (!keys.length) continue;
            const itemKeys=keys.filter(k=>!k.startsWith('m/'));
            if (line===s && itemKeys.length===1 && s.length<=170) anchor={key:itemKeys[0],actor:subject,s,i:i+offset};
            const entry = {seq:++seq,s:(messages[i].is_user ? 'Игрок — ' : '') + line,keys};
            if (state) {
                entry.actor=tied;
                entry.at=i+offset;
                entry.kind=keys.some(k=>k.startsWith('p/') && objects.some(([id])=>k.split('/').at(-1)===id && !['дверь','окно'].includes(id))) ?
                    'prop' : keys.some(k=>k.startsWith('view/')) ? 'view' :
                    keys.some(k=>k.startsWith('m/')) || /задн[а-я]* ряд|ряд[уае]? за нами/u.test(low) && tied ? 'position' :
                    keys.some(k=>k.startsWith('p/')) ? 'barrier' : keys.some(k=>k.startsWith('c/')) ? 'garment' : 'space';
                if (entry.kind==='position' && tied && !keys.includes('m/'+tied)) keys.push('m/'+tied);
                if (entry.kind==='position' && keys.includes('p/спинка')) keys.splice(keys.indexOf('p/спинка'),1);
                if (entry.kind==='prop' && keys.length>1) {
                    for (let j=keys.length-1;j>=0;j--) if (keys[j].startsWith('c/') || keys[j].startsWith('m/')) keys.splice(j,1);
                }
                if (entry.kind==='prop' && /^(?:я |мы )/u.test(low)) entry.actor='';
                if (entry.kind==='prop' && /^(?:(?:ш|л)[а-я]+ )?(?:посмотрел|взглянул|заметил|указал|спросил)/u.test(low) && !motion.test(low)) continue;
                if (entry.kind==='garment' && (cfg.layers || accessoriesIn(low).length)) continue;
                if (entry.s.length>178) {for (const k of keys) byKey.delete(k); continue;}
            }
            for (const key of keys) {byKey.delete(key);byKey.set(key,entry);}
        }
    }
    if (state) {
        while (byKey.size>112) byKey.delete(byKey.keys().next().value);
        Object.assign(state,{byKey,seq,lastActor,anchor});
        return;
    }
    const selected = [];
    let left = 450;
    // A superseded part of a compound quotation can reintroduce a stale fact.
    for (const x of [...new Set(byKey.values())].sort((a,b)=>b.seq-a.seq)) {
        if (x.s.length > 178 || x.s.length+3 > left) continue;
        const newer = x.keys.filter(k=>byKey.get(k)!==x);
        // Keep a previous layer only alongside the newer action, never on its own.
        if (newer.length && (!x.keys.some(k=>k.startsWith('c/') && byKey.get(k)===x)
            || newer.some(k=>!selected.includes(byKey.get(k))))) continue;
        if (selected.some(item=>item.s===x.s)) continue;
        selected.push(x); left -= x.s.length+3;
        if (selected.length >= 5) break;
    }
    return selected.reverse().map(x=>x.s);
}
// Named people only. Store actual garment nouns and explicitly stated order, never infer by type.
function wardrobeRows(chat,cfg={},state=null,offset=0) {
    const names=actorNames(cfg);
    if (!names.length) return [];
    const people=state?.people ?? new Map();
    let previous=state?.previous ?? '', priorMsg=state?.priorMsg ?? -2, index=offset;
    for (const msg of chat.slice(-windowSize(cfg))) {
        index++;
        const rawText=clean(msg);
        if (!rawText) previous='';
        for (const raw of rawText.split(/(?<=[.!?…])\s+|\n+/gu)) {
            const s=raw.trim(), low=normalize(s);
            if (!s || s.length>225 || bad.test(s) || /[?]/u.test(s) || uncertain.test(low) || /(?:^|\s)(?:снять|надеть|наденет|снимет|чтобы|хотелось|примерял)(?![а-я])/u.test(low)) {previous='';continue;}
            // Travelling or advancing the day does not itself put on or remove a garment.
            if (newScene.test(low)) previous='';
            const mentioned=names.filter(name=>nameAt(low,name,false)>=0 || (normalize(name).endsWith('а') && low.startsWith('на '+normalize(name).slice(0,-1)+'е ')));
            if (mentioned.length>1) {previous='';continue;}
            // A new unregistered speaker or subject invalidates a pronoun antecedent.
            const pronoun=/^(?:она |он |на ней |на нем |затем она |затем он |потом она |потом он )/u.test(low);
            if (!mentioned.length && !pronoun && !more.test(low)) previous='';
            const actor=mentioned[0] || (pronoun && index-priorMsg<=1 ? previous : '');
            if (!actor) continue;
            const subject=normalize(actor), afterNa=subject.endsWith('а') ? subject.slice(0,-1)+'е' : subject;
            if (mentioned.length && !low.startsWith(subject+' ') && !low.startsWith('на '+afterNa+' ') &&
                !low.startsWith('поверх ') && !low.startsWith('под ') && !low.startsWith('из-под ')) {
                previous=''; continue;
            }
            previous=actor; priorMsg=index;
            if (/переодел|сменила одежду|сменил одежду/u.test(low)) people.delete(actor);
            const person=people.get(actor) || {on:new Map(),off:new Set(),above:new Map(),stamp:new Map()};
            const {on,off,above}=person;
            function put(id,flag='') {
                on.set(id,flag); off.delete(id); person.stamp.set(id,index-1);
            }
            function remove(id) {
                off.add(id); on.delete(id); person.stamp.set(id,index-1);
                const under=above.get(id);
                above.delete(id);
                for (const [upper,lower] of above) if (lower===id) {
                    if (under && under!==upper) above.set(upper,under); else above.delete(upper);
                }
            }
            function pair(upper,lower) {
                if (upper===lower) return;
                put(upper,on.get(upper)); put(lower,on.get(lower));
                // Drop an old edge rather than invent a cycle or two garments in one position.
                for (const [a,b] of above) if (b===lower || a===upper) above.delete(a);
                let node=lower;
                const visited=new Set();
                while (above.has(node) && node!==upper && !visited.has(node)) {visited.add(node);node=above.get(node);}
                if (node!==upper && !visited.has(node)) above.set(upper,lower); else above.clear();
            }
            const clauses=low.split(/(?:,\s*|\s+и\s+|\s+а\s+|\s+затем\s+)(?=(?:она |он )?(?:сня|наде|стяну|расстег|застег|разул|переодел|скину|полож|брос|повес|отда|переда|убра|доста|отлож|подня|взя|поправ|отнес|накин|слож))/u);
            for (const clause of clauses) {
                const matches=layers.map(([id,re])=>({id,pos:clause.search(re)})).filter(item=>item.pos>=0).sort((a,b)=>a.pos-b.pos);
                if (!matches.length) continue;
                // "сняла брошь с куртки" and "положила серьгу в карман куртки" do not remove the jacket.
                if (accessoriesIn(clause).length && !/\sи\s/u.test(clause)) continue;
                if (/карман|с вешалки|со стула|со спинки|со стола|с крючка|с кровати|вытащил|достал/u.test(clause)) continue;
                const close=clause.match(/(?:^|\s)(расстегнул[аи]?|застегнул[аи]?|расстегнута|застегнута|расстегнут|застегнут)(?![а-я])/u);
                const take=clause.search(/(?:^|\s)(?:снял[аи]?|снимает|стянул[аи]?|скинул[аи]?|сбросил[аи]?)(?![а-я])/u);
                const wear=clause.search(/(?:^|\s)(?:надел[аи]?|надевает|накинул[аи]?|натянул[аи]?|надет[аы]?|одет[аы]? в)(?![а-я])/u);
                const order=clause.match(/(?:^|\s)(поверх|из-под|под)\s/u);
                const isOn=clause.startsWith('на '+afterNa+' ') || /^на (ней|нем) /u.test(clause);
                if (/держал|держит|несла|нашла|нашел|лежал|висел|повесил|на стул|на вешалк|на кроват|в руках|в шкаф|рядом с/u.test(clause) && take<0 && wear<0) continue;
                if (matches.length===2 && order && take<0) {
                    const [one,two]=matches.map(m=>m.id);
                    const before=order.index<matches[0].pos;
                    if (order[1]==='поверх') {
                        if (before) pair(two,one);
                        else pair(one,two);
                    } else if (before) pair(one,two);
                    else pair(two,one);
                    if (close) put(before ? two : one,close[1].startsWith('рас')?'расстёгнуто':'застёгнуто');
                } else if (take>=0) {
                    const target=matches.find(m=>m.pos>take);
                    if (target) {
                        remove(target.id);
                        const next=matches[matches.indexOf(target)+1];
                        if (next && /\sи\s/u.test(clause.slice(target.pos,next.pos)) && !order) remove(next.id);
                    }
                } else if (matches.length===1 && close) {
                    put(matches[0].id,close[1].startsWith('рас')?'расстёгнуто':'застёгнуто');
                } else if (matches.length===1 && (wear>=0 || isOn || /^\S+ (?:была? |был )?в /u.test(clause))) {
                    put(matches[0].id);
                } else if (matches.length>1 && (wear>=0 || isOn) && /\sи\s/u.test(clause) && !order) {
                    for (const {id} of matches) put(id);
                }
            }
            if (on.size || off.size) { people.delete(actor); people.set(actor,person); }
        }
    }
    if (state) {Object.assign(state,{people,previous,priorMsg});return;}
    const result=[];
    for (const [actor,{on,off,above}] of [...people].reverse()) {
        const label=id=>id+(on.get(id)?' ('+on.get(id)+')':'');
        const parts=[], used=new Set();
        for (const outer of above.keys()) {
            if ([...above.values()].includes(outer)) continue;
            let x=outer;
            const chain=[];
            while (x && !used.has(x)) {used.add(x);chain.unshift(label(x));x=above.get(x);}
            if (chain.length>1) parts.push('изнутри наружу · '+chain.join(' → '));
        }
        const rest=[...on.keys()].filter(k=>!used.has(k));
        if (rest.length) parts.push('надето · '+rest.map(label).join(', '));
        if (off.size) parts.push('снято · '+[...off].join(', '));
        if (parts.length) result.push(actor+' — '+parts.join('. ')+'.');
    }
    return result;
}
export { wardrobeRows };

// Accessories are independent of garment order. A location identifies the object, not its owner.
const jewellery = [
    ['серьга', /сер(?:ьг[аиуое]|ежк[аиуое]|ежек|ег(?:ами|ах|и|а|у|е)?(?![а-я]))|пусет|кафф/gu],
    ['цепочка', /цепочк|цепоче[кч]/gu], ['кулон', /кулон/gu], ['подвеска',/подвеск/gu],
    ['заколка', /заколк|заколочк/gu], ['шпилька',/шпильк/gu],
    ['резинка для волос',/резинк[а-я]* (?:для волос|в волосах)|резиночк[а-я]* для волос/gu],
    ['ободок', /обод(?:ок|к[аеу])/gu], ['браслет',/браслет/gu],
    ['кольцо', /кольц[аеоуы]|колечк/gu], ['брошь',/брош[ьи](?![а-я])/gu],
    ['часы', /час(?:ы|ах|ами)(?![а-я])/gu], ['очки', /(?:^|[^а-я])очк(?:и|ах|ами)(?![а-я])/gu],
    ['пирсинг',/пирсинг/gu], ['ожерелье', /ожерель/gu], ['бусы', /(?:^|[^а-я])бус(?:ы|ами|ах)(?![а-я])/gu],
];
function accessoriesIn(t) {
    if (/цепочк[а-я]* (?:событ|случай|магазин|людей|слов|рассужд|доказат)|замкнут[а-я]* кольц|кольц[а-я]* дыма|бросил[аи]? очки на счет/u.test(t)) return [];
    const site=/(?:^|\s)(?:в |у |из |на )?пуп(?:ок|ке|ка|ку|ком)(?![а-я])/u.test(t);
    const found=[];
    for (const [id,re] of jewellery) {
        const pos=t.search(re);
        if (pos>=0) found.push({id,pos});
    }
    if (site && /(?:пирсинг|сер[ье]|колечк|кольц|штанг|банан|украшени)/u.test(t)) {
        const kind=/штанг/u.test(t)?'штанга':/банан/u.test(t)?'банан':/кольц|колечк/u.test(t)?'кольцо':'';
        return [{id:'пирсинг пупка',tag:kind,pos:Math.max(0,t.search(/пирсинг|сер[ье]|колечк|кольц|штанг|банан|украшени/u))}];
    }
    if (/цепочк[а-я]* с (?:[а-я-]+ ){0,2}(?:кулоном|подвеской)/u.test(t)) {
        const chain=found.find(x=>x.id==='цепочка');
        if (chain) {chain.tag=t.includes('кулоном')?'с кулоном':'с подвеской';return found.filter(x=>!['кулон','подвеска'].includes(x.id));}
    }
    return found.sort((a,b)=>a.pos-b.pos);
}
function accessoryPlace(t) {
    // Whitelist the destination. Do not copy arbitrary instructions into a derived status.
    const dest=t.match(/(?:^|\s)(в (?:левый |правый |внутренний |боковой |нагрудный |левом |правом |внутреннем |боковом |нагрудном )?карман(?:е)?(?: (?:куртки|пальто|рюкзака|джинсов|брюк|сумки|рубашки|пиджака))?|в (?:рюкзаке?|сумк[уе]|футляре?|шкатулк[еу]|коробочк[еу]|кошельке|кошелек|пенале?|чехле?|ящике?|косметичк[еу])|на (?:столе?|стуле?|полу?|тумбочк[уе]|полк[еу]|кроват[ьи]|подоконнике?|сиденье|коленях)|в (?:правой |левой )?(?:рук[еу]|ладон[иь]|руках|кулаке))(?![а-я])/u);
    return dest?.[1] || '';
}
function accessorySite(t) {
    return t.match(/(?:^|\s)(на (?:шее|шею|(?:правом |левом |правое |левое )?(?:запястье|плече)|(?:безымянном |указательном |среднем )?пальце|волосах|лацкане|носу|голове|руке)|в (?:волосах|ушах|ухе|косе|пупке)|у (?:виска|воротника)|за ухом|под (?:свитер(?:ом)?|футболк[уо]й?|рубашк[уо]й?|куртк[уо]й?|воротник(?:ом)?|одеждой)|поверх (?:рубашки|свитера|футболки|одежды))(?![а-я])/u)?.[1] || '';
}
const accTake=/(?:^|\s)(?:снял[аи]?|снимает|стянул[аи]?|вынул[аи]?|вытащил[аи]?|вытянул[аи]?|отстегнул[аи]?|сдернул[аи]?|сбросил[аи]?|снята|сняты)(?![а-я])/u;
const accWear=/(?:^|\s)(?:надел[аи]?|надевает|застегнул[аи]?|застегнут[аы]?|заколол[аи]?|закрепил[аи]?|вставил[аи]?|вдел[аи]?|нацепил[аи]?|носит|носил[аи]?|надет[аы]?|пристегнул[аи]?|вплел[аи]?)(?![а-я])/u;
const accMove=/убра[лт]|полож|засуну|спрята|остави|перелож|постави|урони|броси|сунул|отлож|леж(?:ит|ал|ат)|упал|взял|держ(?:ал|ит)|зажал|сжал|пряче|перемести|достал|опусти|отправи|потерял/u;
function accessoryRows(chat,cfg={},state=null,offset=0) {
    const names=actorNames(cfg);
    if (!names.length) return [];
    const ledger=state?.ledger ?? new Map();
    let prev=state?.prev ?? '', last=state?.last ?? null;
    for (const msg of chat.slice(-windowSize(cfg))) {
        const text=clean(msg);
        if (!text) {prev='';last=null;}
        for (const raw of text.split(/(?<=[.!?…])\s+|\n+/gu)) {
            const s=raw.trim(), low=normalize(s);
            if (newScene.test(low) && !uncertain.test(low)) {
                prev='';last=null;
                // Retain worn accessories and garment pockets, but do not transplant a previous room's table or floor.
                for (const [key,row] of ledger) {
                    for (const [slot,value] of row.slots) if (/^(?:перемещено · )?(?:на (?:стол|стул|пол|тумбочк|полк|кроват|подоконник|сиденье|колен)|в (?:рук|ладон|кулак))|^в руках$|^место неясно$/u.test(value)) row.slots.delete(slot);
                    if (!row.slots.size) ledger.delete(key);
                }
            }
            if (!s || s.length>225 || bad.test(s) || /[?]/u.test(s) || uncertain.test(low) || /(?:^|\s)(?:снять|надеть|наденет|снимет|купит|подарит|можно|чтобы|хотелось|примерял|потянулась)(?![а-я])/u.test(low)) {prev='';last=null;continue;}
            const words=low.match(/[\p{L}\p{M}'-]+/gu) || [];
            const mentioned=names.filter(name=>{
                const n=normalize(name);
                return nameAt(low,name,false)>=0 || (n.endsWith('а') && (low.includes('у '+n.slice(0,-1)+'ы ') || low.includes('на '+n.slice(0,-1)+'е ')));
            });
            const pronoun=/^(?:она |он |на ней |на нем |у нее |у него |(?:затем |потом )(?:она |он )|(?:вторую|другую|одну) )/u.test(low);
            const actor=mentioned[0] || (pronoun ? prev : '');
            if (!actor || mentioned.length>1) {prev='';last=null;continue;}
            const who=normalize(actor);
            const starts=low.startsWith(who+' ');
            const tied=(who.endsWith('а') && (low.includes('у '+who.slice(0,-1)+'ы ') || low.includes('на '+who.slice(0,-1)+'е '))) || low.includes('у '+who+' ') || low.includes('на '+who+' ') || low.startsWith('в волосах '+who+' ') ||
                low.startsWith('на шее '+who+' ') || low.startsWith('в ушах '+who+' ') || low.startsWith('в пупке '+who+' ');
            if (!starts && !tied && !pronoun) {prev='';last=null;continue;}
            if (actor!==prev) last=null;
            prev=actor;
            // Keep a destination with its movement, even in a sentence with several verbs.
            const clauses=low.split(/(?:,\s*|\s+и\s+|\s+а\s+|\s+затем\s+)(?=(?:она |он )?(?:сня|наде|стяну|расстег|застег|вытащ|вынул|вдел|встав|скину|полож|брос|повес|отда|переда|убра|доста|отлож|подня|взя|поправ|спрята|перелож|потеря|сжал|зажал|урони|сунул|заколол|закрепил|остави))/u);
            for (const clause of clauses) {
                const take=accTake.test(clause), wear=accWear.test(clause), move=accMove.test(clause);
                const dest=accessoryPlace(clause), site=accessorySite(clause);
                // Losing the outer layer removes only the relation to that layer.
                // A pocket is still part of the garment wherever the garment moves.
                if (take && !accessoriesIn(clause).length && !/с вешалки|со стула|с крючка|карман/u.test(clause)) {
                    const removed=layers.filter(([,re])=>re.test(clause));
                    for (const row of ledger.values()) {
                        if (row.actor!==actor) continue;
                        for (const [slot,value] of row.slots) {
                            if (/^(?:под|поверх) /u.test(value) && removed.some(([,re])=>re.test(value))) {
                                row.at=offset;
                                row.slots.set(slot,row.previousSite || 'положение уточняется');
                            }
                        }
                    }
                }
                const gave=/(?:^|\s)(?:передал[аи]?|отдал[аи]?|вернул[аи]?|вручил[аи]?)(?![а-я])/u.test(clause);
                const recipient=gave && names.find(n=>n!==actor && (normalize(n).endsWith('а') ?
                    words.includes(normalize(n).slice(0,-1)+'е') : false));
                const subj=(who.endsWith('а') && clause.startsWith('на '+who.slice(0,-1)+'е ')) || clause.startsWith('на '+who+' ') || /^на (ней|нем) /u.test(clause);
                const named=accessoriesIn(clause);
                if (named.length>1 && !/\sи\s/u.test(clause)) {last=null;continue;}
                const implicit=!named.length && last && (refer.test(clause) || /(?:^|\s)(?:вторую|другую|одну)(?![а-я])/u.test(clause)) &&
                    ![...layers,...objects].some(([,re])=>re.test(clause.replace(dest,'').replace(site,'')));
                const items=implicit?[last]:named;
                if (!items.length) {last=null;continue;}
                if (!take && !wear && !move && !gave && !site && !subj && !dest && !/расстегну|поправил|блестел|висел|сверкал/u.test(clause)) {last=null;continue;}
                for (const item of items) {
                    let {id}=item;
                    if (id==='пирсинг' && ledger.has(actor+'/пирсинг пупка') && !ledger.has(actor+'/пирсинг') && !/нос[ауе]|ух[ае]|бров[иь]|губ[уы]/u.test(clause)) id='пирсинг пупка';
                    const key=actor+'/'+id, old=ledger.get(key);
                    const row=old || {actor,id,tag:'',slots:new Map()};
                    if (item.tag) row.tag=item.tag;
                    let place='';
                    if (gave) place=recipient?'передано → '+recipient:'передано';
                    else if (/(?:^|\s)потерял[аи]?/u.test(clause)) place='потеряно';
                    else if (dest && (move || take || !wear && !site)) place=(move || take?'перемещено · ':'')+dest;
                    else if (take) place='снято';
                    else if (/расстегнул|расстегнута/u.test(clause)) place='расстёгнуто';
                    else if (site && !/лежит|лежат|лежал|держит|держал/u.test(clause)) place=site.replace(/^под свитер$/u,'под свитером').replace(/^под (футболк|рубашк|куртк)у$/u,'под $1ой').replace(/^на шею$/u,'на шее');
                    else if (wear || subj) place=id==='заколка' && /заколол|закрепил/u.test(clause)?'в волосах':'надето';
                    else if (/взял|держал|держит|сжал|зажал|достал/u.test(clause)) place='в руках';
                    else if (move) place='место неясно';
                    if (!place) {last=null;continue;}
                    // Left and right are separate. Never guess a side if just "one" was said.
                    let slot='';
                    if (id==='серьга') {
                        const side=clause.match(/(?:лев|прав)(?:ую|ая|ом|ое|ого|ой)\s+(?:[а-я]+ ){0,2}(?:ух|уш|серьг|сереж)/u)?.[0];
                        const pair=/серьги|сережки|сережек|серег(?![а-я])|серьгами|обе |пару |две /u.test(clause);
                        const next=/(?:^|\s)(?:вторую|другую)(?![а-я])/u.test(clause);
                        if (side) slot=side.startsWith('лев')?'Л':'П';
                        else if (next && last?.id===id && last.slot) slot=({'Л':'П','П':'Л','1':'2','2':'1'})[last.slot];
                        else if (implicit && last.slot==='обе' && /одну(?![а-я])/u.test(clause)) slot='1';
                        else if (implicit) slot=last.slot;
                        else if (/одну(?![а-я])/u.test(clause)) slot='1';
                        else if (pair) slot='обе';
                        else if (row.slots.has('обе')) slot='1';
                        if (slot==='обе' || !slot) row.slots.clear();
                        else if (row.slots.has('обе')) {
                            const val=row.slots.get('обе');
                            row.slots.clear();
                            row.slots.set(({'Л':'П','П':'Л','1':'2','2':'1'})[slot],val);
                        } else if (slot==='Л'||slot==='П') {
                            row.slots.delete('1');row.slots.delete('2');row.slots.delete('');
                        } else {row.slots.delete('Л');row.slots.delete('П');row.slots.delete('');}
                    }
                    if (/^(?:под|поверх) /u.test(place)) {
                        const prior=row.slots.get(slot);
                        if (prior && /^(?:на шее|в волосах|на запястье|надето)$/u.test(prior)) row.previousSite=prior;
                    } else delete row.previousSite;
                    row.at=offset;
                    row.slots.set(slot,place);
                    ledger.delete(key);ledger.set(key,row);
                    last=items.length===1 ? {id,slot} : null;
                }
            }
        }
    }
    if (state) {Object.assign(state,{ledger,prev,last});return;}
    return [...ledger.values()].reverse().map(formatAccessory);
}
export function formatAccessory({actor,id,tag,slots}) {
        const states=[...slots].map(([slot,where])=>{
            const which=({'Л':'левая','П':'правая','1':'одна','2':'другая','обе':'обе'})[slot];
            if (slot && where==='надето') where='на месте';
            if (slot && where==='в ушах' && slot!=='обе') where='в ухе';
            if (slot && where==='снято') where=slot==='обе'?'сняты':'снята';
            if (slot && where.startsWith('перемещено · ')) where=where.replace('перемещено · ','→ ');
            return (slot?which+' ':'')+where;
        });
        const what=id==='серьга' && (slots.size>1 || slots.has('обе'))?'серьги':id;
        return actor+' · '+what+(tag?(id==='пирсинг пупка'?' ('+tag+')':' '+tag):'')+' — '+states.join(', ')+'.';
}
export {accessoryRows};

export { normalize, objects, partitions, layers, geometry, movement, motion, bad, more, waiting, newScene, accessoriesIn, perception, uncertain };
