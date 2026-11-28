// QA T-004 Playwright probe of videos.html at 1400 and 390. PASS/FAIL per check, exit 1 on any FAIL.
const {chromium}=require('playwright');const {open,state,PID}=require('./vw_lib.js');let fails=0;
const ok=(c,n,x)=>{console.log((c?'PASS ':'FAIL ')+n+(c?'':' :: '+JSON.stringify(x)));if(!c)fails++;};
const API=l=>l.some(u=>/script\.google\.com/.test(u));const CH='https://www.youtube.com/@danyeloz1554/videos';
const safe=s=>s.ids.every(u=>/^https:\/\/i\.ytimg\.com\/vi\/[\w-]{11}\//.test(u))&&s.links.every(u=>/^https:\/\/www\.youtube\.com\//.test(u));
(async()=>{const b=await chromium.launch();
for(const W of [1400,390]){const P='['+W+'] ';
 let r=await open(b,W,{query:'?list=mv'});let s=await state(r.page);
 ok(s.names.join('|')==='First Video|Second|Third <img src=x onerror=window.__x=3>',P+'list order by position, bad ids skipped, html as text',s.names);
 ok(s.brand.startsWith('<script>')&&s.brand.includes('TAG')&&s.doc.includes('Music <b id=pl1>Videos</b>'),P+'tagline/title from tab as text',[s.brand,s.doc]);
 ok(!s.planted&&!s.pwn,P+'no planted markup executed or parsed',s);ok(!API(r.log),P+'no apiUrl request in list mode');
 ok(safe(s),P+'thumb and link hosts',[s.ids,s.links]);ok(!s.sideways,P+'no sideways scroll');
 ok(s.meta.includes('1:02:05')&&s.meta.includes('1.5M views'),P+'meta duration/views',s.meta);
 ok(s.ls.includes('dz_carousel_list_mv'),P+'cache key per list',s.ls);
 await r.page.keyboard.press('ArrowRight');let c1=(await state(r.page)).count;
 await r.page.click('#dzNext');let c2=(await state(r.page)).count;await r.page.click('#dzPrev');await r.page.click('#dzPrev');let c0=(await state(r.page)).count;
 ok(c1.startsWith('02')&&c2.startsWith('03')&&c0.startsWith('01'),P+'keyboard and arrows',[c1,c2,c0]);
 const box=await r.page.locator('#dzStage').boundingBox();const y=box.y+box.height/2,x=box.x+box.width/2;
 await r.page.mouse.move(x,y);await r.page.mouse.down();await r.page.mouse.move(x-120,y,{steps:6});await r.page.mouse.move(x-W*0.6,y,{steps:6});await r.page.mouse.up();
 ok(!(await state(r.page)).count.startsWith('01'),P+'drag moves carousel',(await state(r.page)).count);
 await r.page.click('#dzPrev');await r.page.click('#dzPrev');await r.page.click('#dzPrev');
 while(!(await state(r.page)).count.startsWith('01'))await r.page.click('#dzNext');
 await r.page.click('#dzPlay');let f=await r.page.evaluate(()=>({src:(document.querySelector('#dzPlayer iframe')||{}).src,ext:document.getElementById('dzExt').href,open:document.getElementById('dzModal').classList.contains('open')}));
 ok(f.open&&f.src.startsWith('https://www.youtube-nocookie.com/embed/mvOne000001')&&f.ext==='https://www.youtube.com/watch?v=mvOne000001&list='+PID,P+'player host + watch link',f);
 await r.page.click('#dzMNext');let n=await r.page.evaluate(()=>document.querySelector('#dzPlayer iframe').src);await r.page.click('#dzMPrev');await r.page.click('#dzMPrev');
 let p=await r.page.evaluate(()=>document.querySelector('#dzPlayer iframe').src);ok(n.includes('mvTwo000002')&&p.includes('mvThree0003'),P+'modal next/prev wraps',[n,p]);
 await r.page.keyboard.press('Escape');ok(await r.page.evaluate(()=>!document.getElementById('dzModal').classList.contains('open')&&!document.querySelector('#dzPlayer iframe')),P+'Escape closes, iframe removed');
 ok(!r.errors.length,P+'no page errors',r.errors);
 // cache per list: sh in same context, then mv with gviz 500 uses own cache
 await r.ctx.close();
 for(const q of ['?list=nope','?list=hid','?list=../x','?list=','?list=evil']){const u=await open(b,W,{query:q});const t=await state(u.page);
  const exp=q==='?list=evil'?t.names.join()==='Evil One'&&t.links.every(l=>!l.includes('javascript')):t.msg.includes("isn't available")&&t.links.includes(CH);
  ok(exp&&!API(u.log)&&!t.names.length===(q!=='?list=evil'),P+'fallback '+q,t);await u.ctx.close();}
 let u=await open(b,W,{query:'?list=mv',tabs:{video_playlists:null,playlist_videos:null}});let t=await state(u.page);
 ok(!t.names.length&&t.msg.includes("Couldn't load")&&!t.links.includes(CH)&&!API(u.log),P+'Sheet1 for both tabs -> fallback, no channel',t);await u.ctx.close();
 u=await open(b,W,{query:'?list=mv',tabs:{playlist_videos:null}});t=await state(u.page);
 ok(t.links.includes('https://www.youtube.com/playlist?list='+PID)&&!t.links.includes(CH)&&!API(u.log),P+'videos tab missing -> playlist link only',t.links);await u.ctx.close();
 u=await open(b,W,{query:'?list=mv',tabs:{video_playlists:'lists_noshow'}});t=await state(u.page);ok(!t.names.length&&!API(u.log),P+'list tab without show column -> fallback',t.msg);await u.ctx.close();
 const old=JSON.stringify({t:1,items:[{id:'mvOne000001',title:'Cached <b>one</b>'},{id:'x"><img onerror=1>',title:'bad'}],meta:{playlist_id:'javascript:1',title:'C',tagline:'CT'}});
 u=await open(b,W,{query:'?list=mv',tabs:{video_playlists:500,playlist_videos:500},cache:{dz_carousel_list_mv:old,dz_carousel_list_sh:JSON.stringify({t:Date.now(),items:[{id:'shOne000001',title:'S'}]})}});t=await state(u.page);
 ok(t.names.join()==='Cached <b>one</b>'&&!t.links.some(l=>l.includes('javascript'))&&!API(u.log)&&safe(t),P+'gviz 500 -> own stale cache, cleaned',t);await u.ctx.close();
 u=await open(b,W,{query:'?list=sh',tabs:{video_playlists:500}});t=await state(u.page);ok(t.names.join()!=='First Video'&&!API(u.log),P+'other list never shows mv',t.names);await u.ctx.close();
 u=await open(b,W,{});t=await state(u.page);ok(API(u.log)&&!u.log.some(l=>/rss2json|allorigins/.test(l))&&t.names.length===2&&t.brand==='LATEST RELEASES'&&safe(t),P+'no ?list= -> channel API, proxies gone',t);await u.ctx.close();
 u=await open(b,W,{api:500});t=await state(u.page);ok(t.links.includes(CH)&&!u.errors.length,P+'channel API down -> channel fallback',t.links);await u.ctx.close();
 u=await open(b,W,{query:'?list=mv',clock:true,wait:300});await u.page.clock.runFor(1500);let a0=(await state(u.page)).count;await u.page.clock.runFor(6500);let a1=(await state(u.page)).count;
 await u.page.mouse.move(W/2,300);await u.page.clock.runFor(13000);let a2=(await state(u.page)).count;
 ok(a0.startsWith('01')&&a1.startsWith('02')&&a2===a1,P+'auto-rotate 6 s, pauses on hover',[a0,a1,a2]);await u.ctx.close();}
console.log(fails?'vw_probe: '+fails+' FAILED':'vw_probe: ALL PASSED');await b.close();process.exit(fails?1:0);})();
