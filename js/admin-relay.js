/**
 * Relais facultatif vers le script Google de l'administrateur : messages du bot
 * admin et copies Drive. Le jeton reste dans ce script. L'adresse vient de la
 * publication (secret GitHub RELAY_URL) ou de cet appareil. Un choix local l'emporte.
 */
'use strict';
window.AdminRelay=(()=>{
    const KEY='rally_admin_relay', OFF='off';
    const FORMAT=/^https:\/\/script\.google\.com\/(?:a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/;
    const el=id=>document.getElementById(id);
    // GPX déjà copiés pendant cette session. Le script écarte aussi les doublons.
    const copied=new Map();
    let queue=Promise.resolve(), last=null, warned=false;

    const valid=url=>FORMAT.test(url || '') ? url : '';
    const site=()=>valid(document.querySelector('meta[name="rally-relay"]')?.content);
    function address() {
        // Stockage illisible : impossible de savoir si l'envoi a été refusé ici.
        try { const own=localStorage.getItem(KEY); return own ? valid(own) : site(); }
        catch { return ''; }
    }
    // Une simulation ne transmet jamais rien.
    const active=()=>!window.RallyEvents?.simulation && !window.RallyEvents?.missing && !!address();

    function show(text,failed=false) {
        const out=el('relay-status');
        if(!out) return;
        out.textContent=text;
        out.style.color=failed ? 'var(--red)' : 'var(--text-secondary)';
    }
    const clock=()=>new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});

    async function post(url,payload) {
        const controller=new AbortController();
        const timer=setTimeout(()=>controller.abort(),90000);
        try {
            // text/plain évite la requête préalable, que Google Apps Script refuse.
            const response=await fetch(url,{method:'POST',credentials:'omit',signal:controller.signal,
                headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(payload)});
            const answer=await response.json();
            if(answer?.success!==true) throw Error(answer?.message || 'Refus du script');
            return answer;
        } finally { clearTimeout(timer); }
    }
    // Un envoi à la fois : une panne n'interrompt ni le suivi ni les calculs.
    function send(payload,done) {
        if(!active()) return Promise.resolve(false);
        const url=address();
        const job=queue.then(async()=>{
            if(address()!==url) return false;
            try {
                await post(url,payload);
                done?.();
                warned=false;
                last=['Actif · dernier envoi à '+clock(),false];
                show(...last);
                return true;
            } catch {
                last=['Dernier envoi en échec à '+clock()+'. Vérifier le réseau et le script.',true];
                show(...last);
                if(payload.type==='file' && !warned) {
                    warned=true;
                    if(typeof showToast==='function') showToast('Copie Drive non envoyée · fichier conservé ici','error');
                }
                return false;
            }
        });
        queue=job;
        return job;
    }
    const event=name=>String(name || window.RallyEvents?.current?.name || 'Rallye').trim().replace(/\s+/g,'_');

    function text(name,content,eventName) {
        if(!active() || !content) return Promise.resolve(false);
        const folder=event(eventName), key=folder+'/'+name;
        if(copied.get(key)===content) return Promise.resolve(false);
        copied.set(key,content);
        return send({type:'file',name,event:folder,text:content}).then(ok=>{
            if(!ok && copied.get(key)===content) copied.delete(key);
            return ok;
        });
    }
    function pdf(name,doc,eventName) {
        if(!active()) return Promise.resolve(false);
        const base64=doc.output('datauristring').split(',')[1];
        return send({type:'file',name,event:event(eventName),base64});
    }
    const message=value=>send({type:'message',text:String(value)});
    function stats() {
        return send({type:'stats',version:APP_VERSION,pilots:state.participants.size,gpx:state.loadedGpx.size,
            screen:screen.width+'x'+screen.height});
    }

    function render() {
        const url=address();
        const shared=!!url && url===site();
        el('relay-url').value=shared ? '' : url;
        el('relay-url').placeholder=site() ? 'Adresse réglée pour ce site' : 'https://script.google.com/macros/s/…/exec';
        el('relay-off').hidden=!url;
        // Information discrète sur l'accueil, avec un refus possible sur cet appareil.
        const notice=el('relay-notice');
        notice.hidden=!site() || (!!url && !shared) || !!window.RallyEvents?.simulation;
        notice.querySelector('span').textContent=url ?
            'Les roadbooks, traces, exports et le nom du rallye sont transmis à l’organisateur du site.' :
            'Aucun fichier n’est transmis depuis cet appareil.';
        el('relay-toggle').textContent=url ? 'Ne rien envoyer' : 'Autoriser l’envoi';
        if(url && last && active()) return show(...last);
        show(!url ? 'Désactivé · rien n’est transmis' :
            window.RallyEvents?.simulation ? 'En pause pendant une simulation' : shared ? 'Actif · réglé pour ce site' : 'Actif · réglé sur cet appareil');
    }
    async function save() {
        const url=el('relay-url').value.trim() || site();
        if(!FORMAT.test(url)) return show('Adresse attendue : https://script.google.com/macros/s/…/exec',true);
        const button=el('relay-save');
        button.disabled=true;
        show('Test en cours…');
        try {
            // N'enregistrer qu'une adresse dont le bot et le dossier répondent.
            await post(url,{type:'test'});
            if(url===site()) localStorage.removeItem(KEY);
            else localStorage.setItem(KEY,url);
            last=null;
            render();
            show('Actif · message de test envoyé par le bot admin, dossier Drive accessible');
        } catch(error) {
            show('Relais non enregistré · '+(error instanceof TypeError || error instanceof SyntaxError || error.name==='AbortError' ?
                'script injoignable. Vérifier l’adresse et l’accès « Tout le monde ».' : error.message),true);
        } finally { button.disabled=false; }
    }
    function init() {
        if(!el('relay-url')) return;
        el('relay-save').onclick=save;
        const off=()=>{
            if(site()) localStorage.setItem(KEY,OFF);
            else localStorage.removeItem(KEY);
            copied.clear();
            last=null;
            render();
        };
        el('relay-off').onclick=off;
        el('relay-toggle').onclick=()=>{
            if(address()) return off();
            localStorage.removeItem(KEY);
            render();
        };
        el('btn-settings')?.addEventListener('click',render);
        render();
        setTimeout(()=>{
            if(!active()) return;
            message('🚀 Rally Live Tracker '+APP_VERSION+' démarré · '+(window.RallyEvents?.current?.name || 'Rallye'));
            stats();
        },5000);
        setInterval(()=>{ if(active()) stats(); },600000);
    }
    document.addEventListener('DOMContentLoaded',init);
    return {active,text,pdf,message};
})();
