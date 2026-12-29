"""Contrôle du contenu réel des PDF A4. Dépendances de browser.py et PyMuPDF."""
import os
from pathlib import Path
import tempfile
import fitz
from playwright.sync_api import sync_playwright
from browser import serve

def check(page,folder,name,command):
    with page.expect_download() as download:
        page.evaluate(command)
    path=folder/(name+'.pdf')
    download.value.save_as(path)
    doc=fitz.open(path)
    texts=[]
    for p in doc:
        words=p.get_text('words')
        assert words and all(0<=x0<x1<=p.rect.width and 0<=y0<y1<=p.rect.height
                             for x0,y0,x1,y1,*_ in words)
        text=p.get_text()
        if 'Carte du parcours' in text:
            assert p.get_image_info() and 'Carte indisponible' not in text
        assert 'Page ' in text and 'RALLY LIVE TRACKER' in text
        texts.append(' '.join(text.split()))
    print(name,len(doc),'pages')
    return texts

def exercise(browser,folder):
    p=browser.new_page(service_workers='block')
    p.route('**/*',serve)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.goto('https://rally.test/')
    p.evaluate("""()=>{
        window.demo=RallySimulator.demo();
        const raw=RallySimulator.generate(demo,1).ranking.pilots[0];
        window.engine=new ScoringEngine(demo,{mode:'regularity',maxTimeSeconds:60,wptPenalties:{default:0}});
        const tracks=GPXParser.parse(raw.xml,{pilot:true}).trackPoints;
        const result=engine.calculateCompetitor({tracks});
        window.pilot={...result,rank:1,name:'Équipe des Ardennes',tracks};
        window.info={name:'Raid de Champagne',date:'26/12/2026'};
        window.paper=document.createElement('canvas');
        window.single={...pilot,name:'Uniquement temps',grossTime:130,neutralizedTime:10,netTime:120,
            totalPenalties:0,timePenalty:60,score:60,penaltiesBox:[],stages:[{
            start:Date.UTC(2026,11,26,23,59,0),end:Date.UTC(2026,11,27,0,1,10,123),gross:130.123,neutral:10,net:120.123}]};
        window.long={...single,name:'Équipe longue',wpLog:Array.from({length:94},(_,i)=>({
            waypoint:{name:'Balise '+i+' '+('secteur '.repeat(5))+'FIN'+i,roles:['DZ','DN']},
            time:Date.UTC(2026,11,27,1,0,i),status:'VALID',dist:9
        })),penaltiesBox:Array.from({length:64},(_,i)=>({type:'OVERSPEED',
            desc:'Limite dépassée dans le secteur de contrôle de vitesse à hauteur du repère REF'+i,
            durationSeconds:1.75,cost:2.4,startTime:Date.UTC(2026,11,27,1,0,i)})),totalPenalties:128,score:188};
        window.out=[{name:'Trace incomplète',reasons:['Rupture GPS au point 2']}];
    }""")
    pages=check(p,folder,'classement',"ExportTools.generateRankingPDF([single],engine,info,out)")
    assert 'Dépassement de la référence' in pages[0] and '+60 s' in pages[0]
    assert 'Trace incomplète' in pages[0] and 'Rupture GPS' in pages[0]
    empty=check(p,folder,'hors-classement',"ExportTools.generateRankingPDF([],engine,info,out)")
    assert '0 classé' in empty[0] and 'Trace incomplète' in empty[0]
    pages=check(p,folder,'fiches',"ExportTools.generateAllFichesPDF([pilot,long],engine,demo,paper,info)")
    assert 'Carte du parcours' in pages[0] and 'Page 1 / 1' in pages[0]
    assert 'Équipe longue' in pages[1] and '2026-12-27 00:01:10.123' in pages[1] and '00:02:00,123' in pages[1]
    assert '188 s' in pages[1] and 'DZ / DN' in pages[1]
    for text in pages[1:]:
        assert 'Équipe longue' in text
        if 'Balise' in text: assert 'Passage UTC' in text
        if 'Survitesse' in text: assert 'Début UTC' in text
    assert 'FIN93' in ' '.join(pages) and 'REF63' in ' '.join(pages)
    assert ' '.join(pages[1:]).count('+2 s')==64
    many=check(p,folder,'grand-classement',"""ExportTools.generateRankingPDF(
        Array.from({length:70},(_,i)=>({...single,rank:i+1,name:'Équipage '+i+' '+('nom composé '.repeat(4)),
        timePenalty:0,score:0})),engine,info)""")
    assert len(many)>=2 and all('Concurrent' in text for text in many)
    p.evaluate("""()=>{
        window.closeRace=[59.999,59.999,60.001].map((score,i)=>({...single,
            rank:i+1,name:'Concurrent '+(i+1),grossTime:70+score,netTime:60+score,
            timePenalty:score,score,stages:[]}));
    }""")
    tight=check(p,folder,'ecarts',"ExportTools.generateRankingPDF(closeRace,engine,info)")
    assert 'Même score' in tight[0] and '+0,002 s' in tight[0]
    assert '+60,001 s' in tight[0] and '59,999 s' in tight[0]
    assert '00:01:59,999' in tight[0] and '00:02:00,001' in tight[0]
    grouped=check(p,folder,'fiches-ecarts',"ExportTools.generateAllFichesPDF(closeRace,engine,demo,paper,info)")
    assert 'Même score' in grouped[1] and 'Écart au 1er +0,002 s' in grouped[2]
    for mode in ('time','precision'):
        p.evaluate("(mode)=>{engine.config.mode=mode}",mode)
        text=check(p,folder,mode,"ExportTools.generatePDF({...single,score:120,timePenalty:0},engine,demo,paper,info)")
        assert 'WP manqués' in text[0] and 'Temps corrigé' in text[0]
        assert '00:02:00' in text[0] and 'Dépassement' not in text[0]
        assert ('Scratch' if mode=='time' else 'Précision') in text[0]
    p.evaluate("engine.config.mode='time'")
    scratch=check(p,folder,'scratch-ecarts',"""ExportTools.generateRankingPDF(
        closeRace.map(r=>({...r,score:r.netTime,timePenalty:0})),engine,info)""")
    assert '+00:00:00,002' in scratch[0] and 'Même score' in scratch[0]
    detail=check(p,folder,'detail-ecarts',"""ExportTools.generatePDF({...closeRace[2],
        score:120.001,timePenalty:0},engine,demo,paper,info,119.999)""")
    assert 'Écart au 1er +00:00:00,002' in detail[0]
    assert not errors,errors

if __name__=='__main__':
    with sync_playwright() as pw,tempfile.TemporaryDirectory() as tmp:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN'))
        exercise(browser,Path(tmp))
        browser.close()
