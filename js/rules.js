'use strict';
// Liste fermée des champs transférables. Aucun nom, identifiant ni GPX.
window.RallyRules=(()=>{
    const defaults={'stage-max':'','stage-cap':'',category:'','reg-early':'0','reg-late':'1','speed-mode':'personnel','dz-start':'entree'};
    const keys=['late-rate', 'zone-max', 'dt-grace', 'dt-early', 'dt-late', 'dt-max',...Object.keys(defaults),'order','mode','source','maxtime','gap','speed','coef','early-coef','late-grace','window',
        'corridor-dist','corridor-coef',...['def','wpm','wpe','wpv','wps','wpn','wpc','wpp',
        'ass','dss','dz','fz','dn','fn','dt','ft','cp'].map(k=>'wp-'+k)];
    const inherited=new Set(['stage-max','stage-cap','category','zone-max','dt-max','wp-wpp','wp-dss','wp-fz','wp-dn','wp-fn','wp-dt','wp-ft']);
    const header='RallyControl-Reglement/2';
    const field=key=>document.getElementById('rr-cfg-'+key);
    const get=id=>document.getElementById('rules-'+id);
    function validate(key,value) {
        if(inherited.has(key) && value==='auto') return '';
        if(key==='speed-mode' && ['personnel','temps_gagne'].includes(value)) return value;
        if(key==='dz-start' && ['entree','sortie'].includes(value)) return value;
        if(['speed-mode','dz-start'].includes(key) || (['stage-max','category'].includes(key) && !(Number(value)>0))) throw Error('Valeur invalide pour '+key);
        if(key==='order') {
            if(['normal','sequentiel'].includes(value)) return value;
            throw Error('Choisissez un ordre de validation.');
        }
        if(key==='window' && ['legacy','strict'].includes(value)) return value;
        if(key==='mode' && ['time','precision','regularity'].includes(value)) return value;
        if(key==='source' && ['manual','track'].includes(value)) return value;
        if(key==='maxtime' && /^\d{1,3}:[0-5]\d:[0-5]\d$/.test(value) && /[1-9]/.test(value)) return value;
        if(!['mode','source','maxtime','window'].includes(key)) {
            const decimal=key==='coef' || key==='corridor-coef';
            if((decimal?/^\d+(\.\d)?$/:/^\d+$/).test(value) && Number.isSafeInteger(Number(value)*10)) return value;
        }
        throw Error('Valeur invalide pour '+key+' : '+value);
    }
    function parse(text) {
        const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/).map(s=>s.trim()).filter(s=>s&&!s.startsWith('#'));
        const version=lines.shift();
        const legacy=version==='RallyControl-Reglement/1';
        if(!legacy && version!==header) throw Error('Version de règlement non reconnue.');
        const rules=legacy?{window:'legacy'}:{};
        for(const line of lines) {
            const [key,value,...extra]=line.split('=').map(s=>s.trim());
            if(!keys.includes(key)||value===undefined||extra.length) throw Error('Ligne inconnue : '+line);
            if(Object.hasOwn(rules,key)) throw Error('Doublon : '+key);
            rules[key]=validate(key,value);
        }
        // Les anciens exports ne précisaient pas le mode. Aucune valeur implicite.
        rules.order ??= '';
        if(!keys.slice(0,6).some(k=>Object.hasOwn(rules,k))) Object.assign(rules,{
            'dt-grace':rules['late-grace'],'dt-early':rules['early-coef'],'dt-late':'1',
            'late-rate':'1','zone-max':'','dt-max':''
        });
        if(!Object.keys(defaults).some(k=>Object.hasOwn(rules,k))) Object.assign(rules,defaults);
        const missing=keys.filter(k=>!Object.hasOwn(rules,k));
        if(missing.length) throw Error('Champs absents : '+missing.join(', '));
        return rules;
    }
    function serialize() {
        if(!field('order').value) throw Error('Choisissez un ordre de validation.');
        const lines=[header,'# Durées et pénalités en secondes, vitesse en km/h, distance en mètres.',
            '# Modes possibles : time (scratch), regularity, precision. Source : manual ou track.',
            '# maxtime au format HH:MM:SS. gap et speed à 0 désactivent leur seuil.',
            '# window = legacy (arrondi historique) ou strict (fin de fenêtre exclue).',
            '# auto reprend le défaut, sauf DSS qui reprend ASS et FZ qui reprend DZ.',
            '# Coefficients décimaux avec un point, exemple 1.5.'];
        for(const key of keys) {
            const value=field(key).value.trim();
            lines.push(key+' = '+(value || (inherited.has(key)?'auto':'')));
        }
        const text=lines.join('\n')+'\n';
        parse(text);
        return text;
    }
    function preview(text) {
        const rules=parse(text);
        const changes=keys.filter(k=>field(k).value!==rules[k]);
        return {changes,rules};
    }
    function init() {
        const status=get('status');
        const list=get('changes');
        const apply=get('apply');
        let pending=null;
        function clear() {
            pending=null;
            list.replaceChildren();
            apply.hidden=true;
            status.textContent='';
        }
        function show(text) {
            clear();
            const {rules,changes}=preview(text);
            for(const key of changes) {
                const li=document.createElement('li');
                const labels={'stage-max':'Temps maximum (s)','stage-cap':'Plafond des pénalités (s)','category':'Limite de catégorie (km/h)','reg-early':'Régularité · avance par seconde','reg-late':'Régularité · retard par seconde','speed-mode':'Survitesse','dz-start':'Limite DZ','late-rate':'Neutralisation · retard par seconde','zone-max':'Neutralisation · maximum par zone','dt-grace':'Transfert · tolérance de retard (s)','dt-early':'Transfert · avance par seconde','dt-late':'Transfert · retard par seconde','dt-max':'Transfert · maximum par zone',order:'Ordre des waypoints',mode:'Classement',source:'Référence',maxtime:'Temps saisi',
                    gap:'Coupure GPS (s)',speed:'Limite (km/h)',coef:'Coefficient vitesse',
                    window:'Fenêtre de sortie','early-coef':'Avance','late-grace':'Tolérance retard (s)',
                    'corridor-dist':'Couloir (m)','corridor-coef':'Coefficient hors piste',
                    'wp-def':'Pénalité par défaut','wp-cp':'Checkpoint'};
                const label=labels[key] || key.slice(3).toUpperCase();
                const display=v=>key==='order'?(v||'choix requis'):key==='window'?(v==='strict'?'Stricte':'Historique'):(v||'auto');
                li.textContent=label+' · '+display(field(key).value)+' → '+display(rules[key]);
                list.append(li);
            }
            status.textContent=changes.length?changes.length+' modification(s) à vérifier.':'Règlement identique.';
            pending=rules;
            apply.hidden=!changes.length;
        }
        get('export').onclick=()=>{
            clear();
            try {
                const link=document.createElement('a');
                link.href=URL.createObjectURL(new Blob([serialize()],{type:'text/plain;charset=utf-8'}));
                link.download='Reglement_Rally.txt';
                link.click();
                setTimeout(()=>URL.revokeObjectURL(link.href),3000);
            } catch(error) {status.textContent=error.message;}
        };
        get('import').onclick=()=>get('file').click();
        get('file').onchange=async e=>{
            const file=e.target.files[0];
            if(!file) return;
            e.target.value='';
            clear();
            get('import').disabled=true;
            try {
                if(file.size>65536) throw Error('Fichier trop volumineux pour un règlement.');
                show(await file.text());
            } catch(error) {status.textContent=error.message;}
            finally {get('import').disabled=false;}
        };
        apply.onclick=()=>{
            if(!pending) return;
            for(const key of keys) field(key).value=pending[key];
            clear();
            field('mode').dispatchEvent(new Event('change'));
            invalidateResults();
            status.textContent='Règlement appliqué. Relancez le calcul.';
        };
        for(const key of keys) field(key).addEventListener('input',clear);
        for(const id of ['btn-close-rr-config','close-rr-config','btn-save-rr-config'])
            document.getElementById(id).addEventListener('click',clear);
    }
    document.addEventListener('DOMContentLoaded',init);
    return {parse,serialize,preview};
})();
