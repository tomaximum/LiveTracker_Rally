'use strict';
// Même moteur que le calcul local. Une seule trace en transit par calcul.
importScripts('geo.js'+self.location.search,'scoring.js'+self.location.search);
let engine;
self.onmessage=({data})=>{
    if(data.type==='init') {
        engine=new ScoringEngine(data.roadbook,data.config);
        self.postMessage({type:'ready'});
        return;
    }
    const result=engine.calculateCompetitor({tracks:data.tracks,passes:data.passes});
    self.postMessage({type:'result',index:data.index,result});
};
