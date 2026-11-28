// QA T-004: videos.html inside the Google Sites style sandbox (mock-sheet.js sandboxPage) at 1400 and 390.
const {chromium}=require('playwright');const mock=require('E:/Projects/Danyel OZ Official Website/tests/widgets/mock-sheet.js');
(async()=>{const b=await chromium.launch();let bad=0;
 for(const W of [1400,390]){const s=await mock.sandboxPage(b,W,'videos.html?list=music-videos',{tabs:{video_playlists:'video_playlists.csv',playlist_videos:'video_playlist_videos.csv'}});
  await s.frame.waitForTimeout(1200);
  const st=await s.frame.evaluate(()=>({n:document.querySelectorAll('.dz-card:not(.skel)').length,brand:document.querySelector('#dzBrand small').textContent,pwn:window.__pwn||0,
   side:document.documentElement.scrollWidth>document.documentElement.clientWidth}));
  await s.frame.click('#dzPlay');const src=await s.frame.evaluate(()=>(document.querySelector('#dzPlayer iframe')||{}).src||'');
  const api=s.log.some(u=>/script\.google\.com/.test(u));
  const pass=st.n>0&&!st.pwn&&!st.side&&!api&&!s.errors.length&&/^https:\/\/www\.youtube-nocookie\.com\/embed\/[\w-]{11}\?/.test(src);
  if(!pass)bad++;console.log((pass?'PASS':'FAIL')+' sandbox '+W,JSON.stringify({st,api,errors:s.errors,src:src.slice(0,60)}));await s.ctx.close();}
 await b.close();process.exit(bad?1:0);})();
