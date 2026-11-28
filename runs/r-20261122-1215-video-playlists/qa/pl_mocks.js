// QA T-004 own mocks for Playlists.gs (independent of tests/unit/test_playlists.js)
const fs=require('fs'),vm=require('vm'),path=require('path');
const DIR='E:/Projects/Danyel OZ Official Website/apps-script';
function Sheet(name){const s={name,data:[],fmt:{},frozen:0,max:1000,writes:0,
 getName:()=>name,getMaxRows:()=>s.max,insertRowsAfter:(a,n)=>{s.max+=n;},setFrozenRows:n=>{s.frozen=n;},
 getLastRow:()=>{for(let r=s.data.length;r>0;r--)if((s.data[r-1]||[]).some(v=>v!==''&&v!=null))return r;return 0;},
 getLastColumn:()=>{let m=0;s.data.forEach(row=>row.forEach((v,i)=>{if(v!==''&&v!=null)m=Math.max(m,i+1);}));return m;},
 getRange:(r,c,nr,nc)=>{nr=nr||1;nc=nc||1;if(r+nr-1>s.max)throw new Error('range past max rows');const g={
  getValues:()=>{const o=[];for(let i=0;i<nr;i++){const row=[];for(let j=0;j<nc;j++)row.push(((s.data[r-1+i]||[])[c-1+j])??'');o.push(row);}return o;},
  setValues:v=>{if(v.length!==nr||v.some(x=>x.length!==nc))throw new Error('setValues size');s.writes++;v.forEach((row,i)=>row.forEach((x,j)=>{s.data[r-1+i]=s.data[r-1+i]||[];s.data[r-1+i][c-1+j]=x;}));return g;},
  setValue:x=>g.setValues([[x]]),setFontWeight:()=>g,
  setNumberFormat:f=>{for(let i=0;i<nr;i++)for(let j=0;j<nc;j++)s.fmt[(r+i)+','+(c+j)]=f;return g;},
  clearContent:()=>{s.writes++;for(let i=0;i<nr;i++)for(let j=0;j<nc;j++){if(s.data[r-1+i])s.data[r-1+i][c-1+j]='';}return g;}};return g;}};return s;}
function make(opts){opts=opts||{};const sheets={};const logs=[];let locks=0,lockHeld=0;const trig=[];
 const book={getSheetByName:n=>sheets[n]||null,insertSheet:n=>{if(sheets[n])throw new Error('exists');return sheets[n]=Sheet(n);}};
 const yt={calls:[],lists:opts.lists||{},vids:opts.vids||{},fail:opts.fail||{}};
 const ctx={console,Logger:{log:m=>logs.push(String(m))},
  SpreadsheetApp:{getActiveSpreadsheet:()=>book},
  LockService:{getScriptLock:()=>({tryLock:()=>{locks++;lockHeld++;return true;},releaseLock:()=>{lockHeld--;}})},
  Utilities:{formatDate:()=>'2026-11-22T00:00:00Z'},
  ScriptApp:{getProjectTriggers:()=>trig.slice(),deleteTrigger:t=>{trig.splice(trig.indexOf(t),1);},
   newTrigger:h=>{const b={timeBased:()=>b,atHour:()=>b,everyDays:()=>b,everyHours:()=>b,create:()=>{const t={getHandlerFunction:()=>h};trig.push(t);return t;}};return b;}},
  YouTube:{Channels:{list:()=>({items:[{id:'UCown0000000000000000000'}]})},
   PlaylistItems:{list:(part,q)=>{yt.calls.push(['pi',part,JSON.stringify(q)]);if(yt.fail[q.playlistId]==='pi')throw new Error('boom');
     const all=yt.lists[q.playlistId]||[];const start=q.pageToken?+q.pageToken:0;const per=Math.min(q.maxResults||5,50);
     const items=all.slice(start,start+per);return {items,nextPageToken:start+per<all.length?String(start+per):undefined};}},
   Videos:{list:(part,q)=>{yt.calls.push(['v',part,q.id.split(',').length]);const ids=q.id.split(',');
     if(ids.some(i=>yt.fail[i]==='v'))throw new Error('boom');return {items:ids.filter(i=>yt.vids[i]!==null).map(i=>Object.assign({id:i},yt.vids[i]||{status:{privacyStatus:'public',uploadStatus:'processed',embeddable:true},contentDetails:{duration:'PT3M5S'},statistics:{viewCount:'42'}}))};}}}};
 vm.createContext(ctx);
 for(const f of ['Code.gs','Singles.gs','Playlists.gs'])vm.runInContext(fs.readFileSync(path.join(DIR,f),'utf8'),ctx,{filename:f});
 return {ctx,sheets,logs,yt,trig,book,locks:()=>locks,held:()=>lockHeld};}
const own='UCown0000000000000000000';
function item(id,o){o=o||{};return {snippet:{title:o.title||('Title '+id),videoOwnerChannelId:o.ch||own,resourceId:{videoId:id}},contentDetails:{videoId:id,videoPublishedAt:'2026-01-01T00:00:00Z'}};}
function vid(i){return ('v'+String(i).padStart(10,'0')).slice(0,11);}
module.exports={make,item,vid,own};
