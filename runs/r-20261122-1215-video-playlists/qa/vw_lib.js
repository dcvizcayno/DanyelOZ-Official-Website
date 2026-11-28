// QA T-004 own Playwright harness for videos.html: own CSV fixtures, own routes, no network.
const fs=require('fs');
const FILE='E:/Projects/danyeloz-embeds/videos.html',PAGE='https://dcvizcayno.github.io/danyeloz-embeds/videos.html';
const PID='PLd786SAFI2_utuzmRXPE1-uN2-vQbdAE3';
const CSV={
 lists:'key,playlist_id,title,tagline,show\n'+
  'mv,'+PID+',"Music <b id=pl1>Videos</b>","<script>window.__x=1</script>TAG <img src=x onerror=window.__x=2>",TRUE\n'+
  'sh,PLshortsShorts000001,Shorts,SHORTS,true\n'+
  'hid,PLhiddenHidden000001,Hidden,HIDDEN,FALSE\n'+
  'evil,"javascript:alert(1)",Evil,EVIL,TRUE\n',
 vids:'key,position,video_id,title,published,seconds,views,embeddable,updated\n'+
  'mv,3,mvThree0003,"Third <img src=x onerror=window.__x=3>",2026-01-03T00:00:00Z,61,10,TRUE,x\n'+
  'mv,1,mvOne000001,First Video | Official,2026-01-01T00:00:00Z,3725,1500000,TRUE,x\n'+
  'mv,2,"bad id!",Bad,,,,TRUE,x\n'+
  'mv,4,"""><svg onload=window.__x=4>",Html id,,,,TRUE,x\n'+
  'mv,2,mvTwo000002,Second,2026-01-02T00:00:00Z,abc,-5,,x\n'+
  'sh,1,shOne000001,Short One,2026-02-01T00:00:00Z,30,1,TRUE,x\n'+
  'evil,1,evOne000001,Evil One,,,,TRUE,x\n',
 sheet1:'title,artist,isrc\nSome Song,Danyel OZ,X\n',
 lists_noshow:'key,playlist_id,title\nmv,'+PID+',Music\n'};
const API={videos:[{id:'chOne000001',title:'Chan <i>One</i>',published:'2026-05-01T00:00:00Z',seconds:100,views:3,embeddable:true},{id:'zz',title:'bad'},{id:'chTwo000002',title:'Chan Two',seconds:50}]};
// o: {query, tabs:{name:csvKey|null|500}, api, cache, clock}
async function open(browser,width,o){o=o||{};const ctx=o.ctx||await browser.newContext({viewport:{width,height:900}});
 const log=[];const tabs=Object.assign({video_playlists:'lists',playlist_videos:'vids'},o.tabs||{});
 if(o.cache)await ctx.addInitScript(c=>{for(const k in c)localStorage.setItem(k,c[k]);},o.cache);
 await ctx.route(/^https?:\/\//,r=>{const u=r.request().url();log.push(u);const h={'Access-Control-Allow-Origin':'*'};
  if(u.split('?')[0]===PAGE)return r.fulfill({status:200,contentType:'text/html',body:fs.readFileSync(FILE,'utf8')});
  if(/^https:\/\/script\.google\.com\//.test(u)){const a=o.api===undefined?API:o.api;return typeof a==='number'?r.fulfill({status:a,body:'',headers:h}):r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(a),headers:h});}
  if(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/[\w-]+\/gviz\/tq\?/.test(u)){const n=new URL(u).searchParams.get('sheet');const t=n in tabs?tabs[n]:null;
   if(t===500)return r.fulfill({status:500,body:'',headers:h});return r.fulfill({status:200,contentType:'text/csv',body:CSV[t||'sheet1'],headers:h});}
  return r.abort();});
 const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 page.on('console',m=>{if(m.type()==='error'&&!/net::|Failed to load resource/.test(m.text()))errors.push(m.text());});
 if(o.clock)await page.clock.install();
 await page.goto(PAGE+(o.query||''));await page.waitForTimeout(o.wait||700);return {ctx,page,log,errors};}
async function state(page){return page.evaluate(()=>({
 names:[...document.querySelectorAll('.dz-card:not(.skel) .dz-name')].map(n=>n.firstChild&&n.firstChild.textContent),
 ids:[...document.querySelectorAll('.dz-card img')].map(i=>i.getAttribute('src')),
 brand:document.querySelector('#dzBrand small').textContent,doc:document.title,
 title:document.getElementById('dzTitle').textContent,meta:document.getElementById('dzMeta').textContent,
 count:document.getElementById('dzCount').textContent,
 msg:(document.querySelector('.dz-msg')||{}).textContent||'',
 links:[...document.querySelectorAll('a[href]')].map(a=>a.href),
 planted:document.querySelectorAll('.dz script,.dz b#pl1,.dz svg[onload],img[onerror],#dzBrand img').length,
 pwn:window.__x||0,sideways:document.documentElement.scrollWidth>document.documentElement.clientWidth,
 ls:Object.keys(localStorage)}));}
module.exports={open,state,CSV,PID,PAGE};
