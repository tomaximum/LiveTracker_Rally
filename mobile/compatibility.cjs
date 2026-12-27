const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');

const xml=execFileSync(process.env.PYTHON || 'python3',['-B','-c',`
from sync import Recorder
import sys
phone=Recorder(':memory:','device-private')
for i in [1,1001,50001,51001]:
    phone.record(1700000000000+i,48,4+i/10000000,6)
sys.stdout.buffer.write(phone.export_gpx(role='directeur'))
`],{cwd:__dirname,encoding:'utf8'});
assert.ok(!xml.includes('device-private'));
const win=new JSDOM('',{runScripts:'outside-only'}).window;
for(const module of ['geo','gpx','parser'])
    win.eval(fs.readFileSync(path.join(__dirname,'../js',module+'.js'),'utf8')+
        (module==='geo'?'\nwindow.GeoTools=GeoTools;':''));
const {trackPoints}=win.GPXParser.parse(xml,{pilot:true});
assert.deepEqual(Array.from(trackPoints,p=>p.time),[1,1001,50001,51001].map(i=>1700000000000+i));
assert.ok(trackPoints[2].segmentStart);
assert.ok(!trackPoints[3].segmentStart);
win.close();
console.log('GPX mobile → Rally Control V4 : 4 points, 2 segments, heures exactes');
