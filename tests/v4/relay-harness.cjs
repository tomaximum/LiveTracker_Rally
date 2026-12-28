'use strict';
// Exécute scripts/admin_relay.gs avec un Drive, un Telegram et une feuille simulés.
const fs=require('fs'), path=require('path'), vm=require('vm');
module.exports=function(props={BOT_TOKEN:'1:mock',CHAT_ID:'7',FOLDER_ID:'racine',SHEET_ID:'feuille'},telegram=200) {
    let time=0;
    const list=a=>{let i=0; return {hasNext:()=>i<a.length,next:()=>a[i++]};};
    const folder=name=>({name,folders:[],files:[],
        getFoldersByName(n) {return list(this.folders.filter(f=>f.name===n));},
        createFolder(n) {const f=folder(n); this.folders.push(f); return f;},
        getFiles() {return list(this.files);},
        createFile(blob) {const t=++time; this.files.push({getName:()=>blob.name,getBlob:()=>blob,mime:blob.mime,getLastUpdated:()=>new Date(t)});}});
    const root=folder('racine'), messages=[], sheets={}, errors=[];
    const blob=(data,mime,name)=>({mime,name,getBytes:()=>[...Buffer.from(data)]});
    const context=vm.createContext({console:{error:e=>errors.push(e)},
        PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k] ?? null})},
        DriveApp:{getFolderById:id=>{if(id!=='racine') throw Error('absent'); return root;}},
        UrlFetchApp:{fetch:(url,o)=>{messages.push({url,...JSON.parse(o.payload)}); return {getResponseCode:()=>telegram};}},
        Utilities:{newBlob:blob,base64Decode:s=>[...Buffer.from(s,'base64')],formatDate:()=>'28-12_10h00m00'},
        Session:{getScriptTimeZone:()=>'Europe/Paris'},
        LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},
        SpreadsheetApp:{openById:()=>({getName(){},getSheetByName:n=>sheets[n],
            insertSheet:n=>sheets[n]={rows:[],appendRow(r){this.rows.push(r);}}})},
        ContentService:{MimeType:{JSON:'json'},createTextOutput:text=>({text,setMimeType(){return this;}})}});
    vm.runInContext(fs.readFileSync(path.join(__dirname,'../../scripts/admin_relay.gs'),'utf8'),context);
    const tree=(f=root,at='')=>[...f.files.map(x=>at+x.getName()),...f.folders.flatMap(x=>tree(x,at+x.name+'/'))];
    return {post:data=>JSON.parse(context.doPost({postData:{contents:JSON.stringify(data)}}).text),tree,root,messages,sheets,errors};
};
