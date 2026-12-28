'use strict';
// Invitations belong to one event and one bot. Never include a bot credential in a link or export.
window.TelegramDesk = (() => {
    const el=id=>document.getElementById(id);
    const key=()=>RallyEvents.scoped('rc-telegram-desk');
    const botId=()=>String(state.settings.telegramToken||'').split(':')[0];
    const validBot=()=>/^\d+$/.test(botId()) && !RallyEvents.simulation;
    const active=row=>row.uid || row.expires>Date.now();
    const inUse=(bib,except)=>[...state.participants.values()].some(p=>
        p.data.id!==except && p.data.bib && Number(p.data.bib)===Number(bib));
    let username='', request=0, refreshTimer, shown='';
    function load() {
        const data=JSON.parse(localStorage.getItem(key())||'null');
        if(!data || data.bot!==botId()) return {bot:botId(),rows:[],restricted:!!data?.restricted,chosen:!!data?.chosen};
        return data;
    }
    function write(data) {
        localStorage.setItem(key(),JSON.stringify(data));
        if(el('modal-pilots-overlay').classList.contains('open')) safeRefresh(true);
    }
    function reserved(bib,id) {
        return !!bib && load().rows.some(r=>active(r) && Number(r.bib)===Number(bib) && r.uid!==id);
    }
    function issue(bib,name) {
        const data=load();
        if(!validBot() || !username) throw Error('Vérifier le bot avant de créer une invitation.');
        if(!/^\d{1,4}$/.test(bib) || !name || name.length>80) throw Error('Nom et dossard requis.');
        if(inUse(bib) || reserved(bib)) throw Error('Dossard déjà attribué ou réservé.');
        const code='rc_'+crypto.randomUUID().replaceAll('-','');
        data.rows=data.rows.filter(active);
        data.rows.push({name,bib,code,expires:Date.now()+86400000});
        write(data);
        return code;
    }
    let group=null;
    function resetGroup() {
        group=null;
        el('tg-choose').hidden=true;
        el('tg-choose').removeAttribute('href');
        el('tg-approve').hidden=true;
        el('tg-approve').textContent='';
    }
    function claim(msg) {
        if(!validBot() || !Number.isSafeInteger(msg.date) || msg.forward_origin || msg.from?.is_bot) return;
        if(group && group.expires>Date.now() && !group.id && group.bot===botId() &&
           ['group','supergroup'].includes(msg.chat?.type) && Number.isSafeInteger(msg.chat.id) &&
           (msg.text==='/start@'+username+' '+group.code || msg.text==='/start '+group.code)) {
            group.id=String(msg.chat.id);
            group.title=msg.chat.title || 'Groupe';
            el('tg-choose').hidden=true;
            el('tg-approve').textContent='Confirmer '+group.title+' ('+group.id+')';
            el('tg-approve').hidden=false;
            return;
        }
        const match=/^\/start (rc_[0-9a-f]{32})$/.exec(msg?.text||'');
        if(!match || msg.chat?.type!=='private' ||
            !Number.isSafeInteger(msg.from?.id) || msg.from.id!==msg.chat.id) return;
        const data=load(), row=data.rows.find(r=>r.code===match[1]);
        const uid='tg_'+msg.from.id;
        if(!row || !active(row) || data.rows.some(r=>r.uid===uid) || inUse(row.bib,uid)) return;
        const current=state.participants.get(uid)?.data;
        if(current?.bib && Number(current.bib)!==Number(row.bib)) return;
        // A replayed /start cannot reassign a bib. Commit before acknowledging the update.
        row.uid=uid;
        row.since=msg.date*1000;
        delete row.code;
        delete row.expires;
        write(data);
    }
    function identify(point,msg) {
        if(!validBot()) return point;
        const data=load(), row=data.rows.find(r=>r.uid===point.id);
        const direct=msg.chat?.type==='private' && msg.chat.id===msg.from.id && !msg.forward_origin &&
            !msg.from.is_bot && Number.isFinite(point.sourceTime);
        if(data.restricted && (!row || !direct || point.sourceTime<row.since)) return null;
        if(row && direct && point.sourceTime>=row.since && !inUse(row.bib,row.uid)) {
            point.bib=row.bib;
            point.alias=row.name;
            point.name=row.name;
        }
        return point;
    }
    function status(row) {
        if(!row.uid) return active(row)?'À scanner':'Invitation expirée';
        const p=state.participants.get(row.uid)?.data;
        if(!p || p.lastUpdate<row.since) return 'Inscrit · GPS attendu';
        if(collectionUncertain(p)) return 'Collecte à vérifier';
        if(!p.telegramUntil) return 'Position ponctuelle ou partage arrêté';
        if(p.telegramUntil<=Date.now()) return 'Partage expiré ou arrêté';
        if(Date.now()-p.lastUpdate>(state.settings.offlineThresh||2)*60000) return 'Position ancienne';
        return 'Direct récent';
    }
    function showLink(code='') {
        shown=code;
        const row=code && load().rows.find(r=>r.code===code && active(r));
        if(code && !row) throw Error('Invitation expirée ou déjà utilisée.');
        const box=el('qr-code-box');
        box.replaceChildren();
        const link=username?'https://t.me/'+username+(code?'?start='+code:''):'';
        el('tg-link').value=link;
        el('tg-share').hidden=!link;
        if(!link) return;
        el('tg-caption').textContent=code?'N° '+row.bib+' · '+row.name+' · usage unique avant le '+new Date(row.expires).toLocaleString('fr-FR'):'Lien général · sans dossard';
        new QRCode(box,{text:link,width:196,height:196,correctLevel:QRCode.CorrectLevel.M});
    }
    function button(text,action) {
        const b=document.createElement('button');
        b.type='button'; b.className='btn'; b.textContent=text;
        b.onclick=()=>safe(action);
        return b;
    }
    function safe(action) {
        try { el('tg-error').textContent=''; action(); }
        catch(e) { el('tg-error').textContent=e.name==='Error'?e.message:'Opération impossible. Vérifier le stockage local.'; }
    }
    function render() {
        if(group && group.expires<=Date.now()) resetGroup();
        el('tg-destination').textContent=state.settings.alertChatId?'Destination actuelle · '+state.settings.alertChatId:'Aucun groupe configuré';
        const data=load(), list=el('tg-list');
        el('tg-restricted').checked=data.restricted;
        el('tg-general').hidden=data.restricted || !username;
        if((shown && !data.rows.some(r=>r.code===shown && active(r))) || (!shown && data.restricted)) {
            shown=''; el('tg-share').hidden=true; el('tg-link').value=''; el('qr-code-box').replaceChildren();
        }
        el('tg-health').textContent=el('feed-status').textContent;
        const rows=data.rows.slice().sort((a,b)=>a.bib-b.bib);
        const n=rows.filter(r=>r.uid).length;
        el('tg-count').textContent=n+(n===1?' inscrit · ':' inscrits · ')+rows.filter(r=>status(r)==='Direct récent').length+
            ' en direct récent · '+rows.filter(r=>!r.uid && active(r)).length+' en attente';
        list.replaceChildren();
        for(const row of rows) {
            const item=document.createElement('li');
            const title=document.createElement('strong');
            title.textContent='N° '+row.bib+' · '+row.name;
            const label=document.createElement('span');
            const pilot=row.uid && state.participants.get(row.uid)?.data;
            label.textContent=status(row);
            if(pilot && pilot.lastUpdate>=row.since) {
                label.textContent+=' · GPS '+new Date(pilot.lastUpdate).toLocaleTimeString('fr-FR');
            }
            item.append(title,label);
            if(!row.uid && active(row) && username) item.append(button('QR',()=>showLink(row.code)));
            item.append(button(row.uid?'Dissocier':'Révoquer',()=>{
                if(!confirm('Retirer cette association ou invitation ? Les traces déjà reçues restent conservées.')) return;
                const latest=load();
                latest.rows=latest.rows.filter(r=>row.uid?r.uid!==row.uid:r.code!==row.code);
                write(latest);
            }));
            list.append(item);
        }
    }
    // Le mode ouvert reste possible, mais seulement après un choix explicite.
    function askMode() {
        const box=el('tg-mode');
        if(!box) return;
        let data=null;
        try { data=validBot() && load(); } catch {}
        box.hidden=!data || data.restricted || data.chosen===true;
    }
    function setMode(restricted,token=state.settings.telegramToken) {
        const bot=String(token||'').split(':')[0];
        const data=JSON.parse(localStorage.getItem(key())||'null');
        write({...(data?.bot===bot?data:{bot,rows:[]}),restricted,chosen:true});
        askMode();
    }
    function chooseMode(restricted) {
        if(restricted && !confirm('Ignorer les prochaines positions des comptes non inscrits, y compris les pilotes déjà visibles ?')) return;
        setMode(restricted);
    }
    async function open() {
        close();
        el('modal-pilots-overlay').classList.add('open');
        const ticket=request;
        const token=state.settings.telegramToken;
        const out=el('tg-bot');
        el('tg-group').disabled=el('tg-invite').disabled=true;
        el('tg-restricted').disabled=!validBot();
        safe(render);
        refreshTimer=setInterval(()=>safeRefresh(),5000);
        if(!validBot()) {
            out.textContent=RallyEvents.simulation?'Simulation · bot désactivé':'Configurer le bot dans Paramètres.';
            return;
        }
        out.textContent='Vérification du bot…';
        try {
            const call=async method=>{
                const response=await fetch('https://api.telegram.org/bot'+token+'/'+method,
                    {cache:'no-store',signal:AbortSignal.timeout(10000)});
                const payload=await response.json();
                if(!response.ok || !payload.ok) throw Error();
                return payload.result;
            };
            const info=await call('getMe');
            if(ticket!==request || token!==state.settings.telegramToken) return;
            if(String(info.id)!==botId() || !info.is_bot || !/^\w{5,32}$/.test(info.username||'')) throw Error();
            out.textContent='@'+info.username+' · Vérification de la collecte…';
            const hook=await call('getWebhookInfo');
            if(ticket!==request || token!==state.settings.telegramToken) return;
            out.textContent='@'+info.username;
            if(hook.url) {
                out.textContent+=' · Webhook actif, collecte locale incompatible';
                return;
            }
            username=info.username;
            const pending=Number(hook.pending_update_count||0);
            out.textContent+=' · '+pending+(pending===1?' message en attente':' messages en attente');
            el('tg-group').disabled=el('tg-invite').disabled=false;
            safe(()=>{render(); if(!load().restricted) showLink();});
        } catch {
            if(ticket===request) out.textContent=username?'@'+username+' · Diagnostic indisponible':'Bot inaccessible. Vérifier le jeton et le réseau.';
        }
    }
    function safeRefresh(force=false) {
        // Keep keyboard focus while the operator is using a row action.
        if(!force && el('tg-list').contains(document.activeElement)) {
            if(!shown || load().rows.some(r=>r.code===shown && active(r))) return;
        }
        try {render();} catch {el('tg-error').textContent='Lecture des invitations impossible.';}
    }
    function close() {
        request++;
        clearInterval(refreshTimer);
        resetGroup();
        el('tg-error').textContent='';
        username='';
        showLink();
        el('modal-pilots-overlay').classList.remove('open');
    }
    document.addEventListener('DOMContentLoaded',()=>{
        el('tg-group').onclick=()=>safe(()=>{
            resetGroup();
            group={code:'alerts_'+crypto.randomUUID().replaceAll('-',''),expires:Date.now()+600000,bot:botId()};
            el('tg-choose').href='https://t.me/'+username+'?startgroup='+group.code;
            el('tg-choose').hidden=false;
        });
        el('tg-approve').onclick=()=>safe(()=>{
            if(!group?.id || group.expires<=Date.now() || group.bot!==botId()) {
                resetGroup();
                throw Error('Lien expiré. Recommencer.');
            }
            const previous=state.settings.alertChatId;
            state.settings.alertChatId=group.id;
            try { saveSettings(); } catch(error) { state.settings.alertChatId=previous; throw error; }
            resetGroup();
            render();
        });
        el('tg-form').onsubmit=e=>{
            e.preventDefault();
            safe(()=>{
                const code=issue(el('tg-bib').value.trim(),el('tg-name').value.trim());
                showLink(code);
                e.target.reset();
                el('tg-link').focus();
            });
        };
        el('tg-general').onclick=()=>safe(()=>showLink());
        el('tg-restricted').onchange=e=>safe(()=>{
            const next=e.target.checked;
            e.target.checked=load().restricted;
            chooseMode(next);
        });
        const choose=restricted=>{
            try { chooseMode(restricted); }
            catch { showToast('Choix non enregistré. Vérifier le stockage local.','error'); }
        };
        el('tg-mode-private').onclick=()=>choose(true);
        el('tg-mode-open').onclick=()=>choose(false);
        el('tg-link').onclick=e=>e.target.select();
        window.addEventListener('storage',e=>{
            if(e.key!==key()) return;
            // Un autre onglet a pu choisir le mode : ne pas laisser un bandeau périmé l'annuler.
            askMode();
            if(el('modal-pilots-overlay').classList.contains('open')) safeRefresh(true);
        });
        el('tg-copy').onclick=async()=>{
            const field=el('tg-link');
            if(shown && !load().rows.some(r=>r.code===shown && active(r))) {
                safeRefresh(true);
                el('tg-error').textContent='Invitation expirée ou déjà utilisée.';
                return;
            }
            try {await navigator.clipboard.writeText(field.value);el('tg-error').textContent='Lien copié.';}
            catch {field.focus();field.select();el('tg-error').textContent='Copier le lien sélectionné.';}
        };
        el('tg-refresh').onclick=open;
    });
    return {open,close,claim,identify,reserved,load,askMode,setMode,clear:()=>localStorage.removeItem(key())};
})();
