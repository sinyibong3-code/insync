const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
const err=(message,status=400)=>json({error:message},status);
const pagesOrigin='https://sinyibong3-code.github.io';
const token=()=>crypto.randomUUID()+crypto.randomUUID();
const makeCode=()=>Array.from(crypto.getRandomValues(new Uint8Array(10)),x=>'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x%32]).join('');
const trim=(v,max)=>typeof v==='string'?v.trim().slice(0,max):'';
const publicRoom=(s,id)=>({code:s.code,members:s.members.map(m=>({name:m.name,id:m.id,seen:m.seen})),me:id,queue:s.queue,current:s.current,playing:s.playing,position:s.position,changed:s.changed,messages:s.messages,serverTime:Date.now()});
function advance(s,now){s.current=s.queue.shift()||null;s.position=0;s.changed=now;s.playing=!!s.current;}
async function api(req,env){
 if(req.method!=='POST')return err('Method not allowed',405);
 if(!env.DB)return err('Room storage unavailable.',503);
 if(req.headers.get('origin')&&req.headers.get('origin')!==new URL(req.url).origin&&req.headers.get('origin')!==pagesOrigin)return err('Invalid origin',403);
 let b;try{const raw=await req.text();if(raw.length>12000)return err('Request too large',413);b=JSON.parse(raw);}catch{return err('Invalid request');}
 if(!b||typeof b!=='object')return err('Invalid request');
 const now=Date.now(),action=b.action, name=trim(b.name,24),code=trim(b.code,10).toUpperCase(),secret=trim(b.token,100);
 if(action==='create'){
   if(!name)return err('Enter your name');
   let s={code:makeCode(),members:[{name,id:crypto.randomUUID(),token:token(),seen:now}],queue:[],current:null,playing:false,position:0,changed:now,messages:[]};
   await env.DB.prepare('INSERT INTO rooms(code,state,version,expires) VALUES(?,?,0,?)').bind(s.code,JSON.stringify(s),now+86400000).run();
   return json({room:publicRoom(s,s.members[0].id),token:s.members[0].token});
 }
 if(!/^[A-Z2-9]{10}$/.test(code))return err('Enter a valid 10-character room code');
 for(let attempt=0;attempt<6;attempt++){
   const row=await env.DB.prepare('SELECT state,version,expires FROM rooms WHERE code=?').bind(code).first();
   if(!row||row.expires<now)return err('Room not found or expired',404);
   const s=JSON.parse(row.state);let m=s.members.find(x=>x.token===secret);
   if(action==='join'&&!m){
     if(!name)return err('Enter your name');
     s.members=s.members.filter(x=>now-x.seen<120000);
     if(s.members.length>=2)return err('This room already has two listeners',409);
     m={name,id:crypto.randomUUID(),token:token(),seen:now};s.members.push(m);
   }
   if(!m)return err('Your room session has ended. Join again.',403);
   let resultToken=action==='join'?m.token:undefined;
   m.seen=now;
   switch(action){
     case 'join': case 'poll':break;
     case 'leave':s.members=s.members.filter(x=>x.id!==m.id);break;
     case 'add':{
       const video=trim(b.video,11);if(!/^[\w-]{11}$/.test(video))return err('Invalid YouTube video ID');
       if(s.queue.length>=30)return err('Queue is full');
       const item={id:crypto.randomUUID(),video,title:trim(b.title,100)||'YouTube video',by:m.name};
       if(!s.current){s.current=item;s.position=0;s.changed=now;s.playing=false;}else s.queue.push(item);break;
     }
     case 'remove':s.queue=s.queue.filter(x=>x.id!==b.id);break;
     case 'play':case 'pause':case 'seek':case 'skip':{
       if(!s.current||s.current.id!==b.track)return err('Track changed; try again',409);
       if(action==='skip'){advance(s,now);break;}
       const target=Number(b.position);
       if(!Number.isFinite(target)||target<0||target>86400)return err('Invalid playback position');
       s.position=target;s.changed=now;if(action==='play')s.playing=true;if(action==='pause')s.playing=false;break;
     }
     case 'ended':if(s.current&&s.current.id===b.track&&s.playing)advance(s,now);break;
     case 'chat':{const message=trim(b.message,500);if(!message)return err('Enter a message');s.messages.push({id:crypto.randomUUID(),from:m.id,name:m.name,text:message,time:now});s.messages=s.messages.slice(-100);break;}
     default:return err('Unknown action');
   }
   const ran=await env.DB.prepare('UPDATE rooms SET state=?,version=version+1,expires=? WHERE code=? AND version=?').bind(JSON.stringify(s),now+86400000,code,row.version).run();
   if(ran.meta.changes===1)return json({room:publicRoom(s,m.id),token:resultToken});
 }
 return err('Room is busy, please retry',409);
}
export default {async fetch(req,env){
 const url=new URL(req.url);
 try{
 if(url.pathname==='/api/room'){
  const fromPages=req.headers.get('origin')===pagesOrigin;
  const cors={'Access-Control-Allow-Origin':pagesOrigin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Access-Control-Max-Age':'600','Vary':'Origin'};
  if(req.method==='OPTIONS')return fromPages?new Response(null,{status:204,headers:cors}):err('Invalid origin',403);
  let response;
  try{response=await api(req,env)}catch(e){console.error(e);response=err('Server unavailable. Please try again.',500)}
  if(fromPages){const headers=new Headers(response.headers);for(const [k,v] of Object.entries(cors))headers.set(k,v);return new Response(response.body,{status:response.status,headers})}
  return response;
 }
 if(url.pathname!=='/')return new Response('Not found',{status:404});
 return new Response(page,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'strict-origin-when-cross-origin'}});
 }catch(e){console.error(e);return err('Server unavailable. Please try again.',500);}
}};
const page=String.raw`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="strict-origin-when-cross-origin"><meta name="description" content="A private shared listening room."><title>inSync — Listen together</title>
<style>
:root{color-scheme:dark;--bg:#111018;--panel:#1c1a26;--panel2:#242130;--line:#34303f;--muted:#aaa6ba;--accent:#d1bbff;--ink:#f6f3fc;--green:#9cdac4;font-family:Inter,ui-sans-serif,system-ui,-apple-system,sans-serif;font-size:16px}
*{box-sizing:border-box}body{margin:0;color:var(--ink);background:radial-gradient(ellipse at 22% 0%,#27203b 0,transparent 42%),var(--bg);min-height:100vh}button,input{font:inherit}button{cursor:pointer;border:0;border-radius:12px;min-height:46px;padding:11px 16px;font-weight:700;color:var(--ink);background:var(--panel2)}button:hover{filter:brightness(1.13)}button:disabled{opacity:.45;cursor:not-allowed}button.primary{background:var(--accent);color:#201932}button.quiet{background:transparent;color:var(--muted);padding:9px}button.outline{border:1px solid var(--line);background:transparent}input{background:#13121b;border:1px solid var(--line);color:var(--ink);border-radius:12px;min-height:48px;padding:12px 14px;width:100%;min-width:0}input:focus,button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}label{display:block;font-size:14px;font-weight:650;margin:0 0 8px}p{line-height:1.6;margin:0;color:var(--muted)}h1,h2,h3{margin:0;letter-spacing:-.035em}h1{font-size:clamp(42px,7vw,76px);line-height:1.02}h2{font-size:25px}h3{font-size:18px}small,.small{font-size:13px;color:var(--muted);line-height:1.5}.hidden,[hidden]{display:none!important}
header{max-width:1160px;margin:auto;padding:24px 24px 12px;display:flex;align-items:center;justify-content:space-between}.brand{font-size:30px;letter-spacing:-.075em;font-weight:850;display:flex;align-items:center;gap:9px}.brand-mark{display:flex;align-items:center;gap:3px;transform:rotate(-13deg)}.brand-mark i{display:block;border-radius:5px;background:var(--accent);width:4px;height:18px}.brand-mark i:nth-child(2){height:26px}.brand-mark i:nth-child(3){height:13px}.brand em{font-style:normal;color:var(--accent)}.tag{font-size:13px;color:var(--muted);display:flex;gap:8px;align-items:center}.dot{width:8px;height:8px;border-radius:50%;background:var(--green);display:inline-block;box-shadow:0 0 9px #9cdac455}
main{max-width:1160px;margin:auto;padding:22px 24px 48px}.lobby{display:grid;grid-template-columns:1.15fr .85fr;gap:64px;align-items:center;min-height:70vh}.hero{padding:30px 0}.hero h1 span{color:var(--accent)}.hero p{font-size:18px;max-width:440px;margin:24px 0 0}.art{height:255px;position:relative;margin:32px 0 12px;display:grid;place-items:center;overflow:hidden;border:1px solid #4c3e6355;border-radius:28px;background:radial-gradient(ellipse,#51406c 0,#292239 56%,#211b2e 100%)}.record{width:207px;aspect-ratio:1;border-radius:50%;background:repeating-radial-gradient(circle,#252132 0px,#252132 2px,#342d43 3px,#1d1a28 5px);box-shadow:0 15px 60px #100b1b88;display:grid;place-items:center;border:1px solid #8c72b555;transform:rotate(-22deg)}.record:before{content:"";display:block;width:75px;aspect-ratio:1;background:linear-gradient(130deg,#bca4f1,#795da4);border-radius:50%;border:10px solid #e2cbff22;box-shadow:inset 0 0 0 20px #372a4b66}.record:after{content:"";width:10px;height:10px;position:absolute;background:#211b2e;border-radius:50%}.orb{position:absolute;width:58px;height:58px;border-radius:50%;display:grid;place-items:center;font-size:21px;font-weight:800;border:1px solid #fff2}.orb.a{left:12%;top:28%;background:#9d84d7;color:#211735;box-shadow:0 0 50px #a981ff44}.orb.b{right:12%;bottom:27%;background:#78a3a7;color:#11292c;box-shadow:0 0 50px #80e2bd33}.wave{position:absolute;bottom:18px;left:20px;font-size:11px;letter-spacing:.16em;color:#cfc4ea}.card{background:var(--panel);border:1px solid var(--line);border-radius:24px;padding:24px}.entry h2{margin-bottom:12px}.entry>p{margin-bottom:26px}.entry .primary,.entry .outline{width:100%}.entry input{margin-bottom:16px}.split{display:flex;align-items:center;gap:12px;margin:22px 0;color:#8d879d;font-size:13px}.split:before,.split:after{content:"";height:1px;background:var(--line);flex:1}.hint{padding:13px 0 0;line-height:1.5;font-size:13px;color:var(--muted)}.error{color:#ffb1bd;min-height:18px;font-size:14px;margin-top:10px}
.room-top{display:flex;align-items:center;justify-content:space-between;gap:16px;margin:12px 0 24px}.room-top h1{font-size:34px}.room-top p{margin-top:4px}.invite{display:flex;align-items:center;gap:10px}.room-code{font-size:14px;letter-spacing:.11em;font-weight:700;color:var(--accent);white-space:nowrap}.layout{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(310px,1fr);gap:22px;align-items:start}.column{display:flex;flex-direction:column;gap:20px}.panel-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:18px;gap:8px}.members{display:flex;align-items:center;gap:11px;flex-wrap:wrap}.member{display:flex;align-items:center;gap:8px;font-size:14px;font-weight:600;padding:8px 10px 8px 8px;border-radius:100px;background:#292437;max-width:100%;overflow:hidden}.avatar{width:30px;height:30px;border-radius:100%;display:grid;place-items:center;background:#c8b2ed;color:#292039;font-weight:800;font-size:13px;flex:none}.member:nth-child(2) .avatar{background:#9ac8c7;color:#203638}.member.waiting{color:var(--muted);border:1px dashed #514963;background:transparent}.waiting .avatar{background:#332e43;color:#aaa0c1}.playing-title{font-size:23px;font-weight:750;overflow-wrap:anywhere;margin:14px 0 3px}.video-shell{aspect-ratio:16/9;min-height:200px;border-radius:15px;overflow:hidden;position:relative;background:#14121d;display:grid;place-items:center;border:1px solid #352f47}.video-shell iframe{width:100%;height:100%;min-height:200px;border:0}.empty-video{display:grid;text-align:center;place-items:center;gap:12px;padding:22px}.music-symbol{font-size:48px;color:#bca6e9;line-height:1}.controls{display:flex;align-items:center;justify-content:center;gap:16px;margin:16px 0 10px}.play{border-radius:50%;width:60px;height:60px;padding:0;font-size:23px}.iconBtn{font-size:21px;width:48px;padding:0;border-radius:50%}.seek{padding:0;min-height:20px;height:20px;accent-color:var(--accent);border:0;outline:none;background:transparent}.times{display:flex;justify-content:space-between;gap:8px}.sync-note{margin-top:10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}.sync-note button{min-height:35px;padding:7px 11px;font-size:13px}.formstack{display:flex;flex-direction:column;gap:10px}.formstack button{align-self:stretch}.queue-list{margin-top:18px;display:flex;flex-direction:column;gap:9px}.queue-item{display:flex;gap:11px;align-items:center;padding:11px;background:#24212f;border-radius:12px}.q-icon{width:41px;height:41px;background:#39304c;display:grid;place-items:center;border-radius:9px;color:#d5bdf6;font-size:20px;flex:none}.q-copy{flex:1;min-width:0;overflow-wrap:anywhere}.q-copy strong{font-size:14px;display:block}.queue-item button{min-height:36px;padding:6px 9px}.messages{height:245px;overflow-y:auto;display:flex;flex-direction:column;gap:13px;scrollbar-width:thin;margin-bottom:16px}.message{align-self:flex-start;max-width:86%;min-width:0}.message.mine{align-self:flex-end}.message .bubble{background:#30283e;border-radius:13px 13px 13px 3px;padding:10px 13px;color:#efe8f7;overflow-wrap:anywhere;white-space:pre-wrap;font-size:15px}.message.mine .bubble{background:#5e4778;border-radius:13px 13px 3px 13px}.message small{display:block;margin-bottom:3px}.message.mine small{text-align:right}.chat-form{display:flex;gap:8px}.chat-form button{width:50px;padding:0;flex:none}.info{margin-top:26px;color:var(--muted);font-size:13px;line-height:1.6;border-top:1px solid var(--line);padding:15px 0}.info summary{cursor:pointer;font-weight:650;color:#d5cde7}.info p{margin-top:9px}.status{font-size:13px;color:var(--green)}.status.off{color:#ffb1bd}.toast{position:fixed;bottom:18px;left:50%;transform:translateX(-50%);z-index:5;background:#393047;border:1px solid #7a679b;padding:12px 18px;max-width:92vw;border-radius:13px;box-shadow:0 5px 30px #0006;font-size:14px}
@media(max-width:760px){header{padding:19px 16px 9px}main{padding:18px 16px 32px}.lobby{display:flex;flex-direction:column;gap:20px;align-items:stretch;min-height:0}.hero{padding:9px 0 0}.hero h1{font-size:48px}.hero p{margin:14px 0 0;font-size:16px}.art{height:186px;margin:20px 0 0}.record{width:158px}.record:before{width:58px}.orb{width:45px;height:45px;font-size:17px}.card{padding:18px;border-radius:20px}.layout{grid-template-columns:1fr;gap:16px}.column{gap:16px}.room-top{align-items:flex-start;flex-wrap:wrap;margin:4px 0 16px}.room-top h1{font-size:29px}.invite{flex-wrap:wrap}.tag{font-size:12px}.video-shell{min-height:200px}.panel-head{margin-bottom:14px}.messages{height:210px}}
</style></head><body>
<header><div class="brand"><span class="brand-mark"><i></i><i></i><i></i></span>in<em>Sync.</em></div><div class="tag"><span class="dot"></span>Listening rooms</div></header>
<main>
<section class="lobby" id="lobby">
<div class="hero"><h1>Different places.<br><span>Same song.</span></h1><p>A little closer, wherever you are. Share music in real time with your favourite person.</p><div class="art" aria-hidden="true"><div class="record"></div><div class="orb a">♪</div><div class="orb b">♫</div><div class="wave">ONE ROOM · TWO LISTENERS</div></div></div>
<div class="card entry"><h2>Start listening together</h2><p>Set up a room or enter your partner’s code.</p><form id="createForm"><label for="name">Your display name</label><input id="name" placeholder="e.g. Alex" maxlength="24" autocomplete="nickname" required><button class="primary" type="submit">Create a room</button></form><div class="split">or join a room</div><form id="joinForm"><label for="code">Room code</label><input id="code" placeholder="10-character code" maxlength="10" autocapitalize="characters" autocomplete="off" required><button class="outline" type="submit">Join room</button></form><p class="error" id="entryError" role="alert"></p><div class="hint">No YouTube account connection required. You’ll need a YouTube video that allows embedding.</div></div>
</section>
<section id="room" hidden>
<div class="room-top"><div><h1>Your listening room</h1><p id="connection" class="status">Connecting…</p></div><div class="invite"><span class="room-code" id="roomCode"></span><button class="outline" id="copy">Copy invite</button><button class="quiet" id="leave">Leave</button></div></div>
<div class="layout"><div class="column">
<section class="card"><div class="panel-head"><h3>Listening together</h3><span class="small" id="memberCount"></span></div><div class="members" id="members"></div></section>
<section class="card"><div class="panel-head"><h3>Now playing</h3><span class="small">YouTube</span></div><div class="video-shell" id="videoShell"><div id="emptyVideo" class="empty-video"><span class="music-symbol">♫</span><strong>No song playing</strong><p>Add an embeddable YouTube link to get started.</p></div><div id="ytMount" hidden></div></div><div class="playing-title" id="trackTitle">Choose your first song</div><span class="small" id="trackBy">Your room is ready.</span>
<div class="controls"><button class="iconBtn" id="back" aria-label="Back 10 seconds" disabled>↶</button><button class="primary play" id="play" aria-label="Play" disabled>▶</button><button class="iconBtn" id="skip" aria-label="Next song" disabled>⏭</button></div>
<input class="seek" type="range" id="seek" min="0" max="100" value="0" step="0.1" aria-label="Playback position" disabled><div class="times"><span class="small" id="time">0:00</span><span class="small" id="duration">–:–</span></div><div class="sync-note"><span class="small" id="playerStatus">Add a link to load the player.</span><button class="outline" id="enable" hidden>Enable listening</button><button class="quiet" id="resync" hidden>Resync</button></div></section>
</div><div class="column">
<section class="card"><div class="panel-head"><h3>Shared queue</h3><span class="small" id="queueCount">0 upcoming</span></div><form id="addForm" class="formstack"><label for="link">YouTube or YouTube Music link</label><input id="link" placeholder="Paste a video link" required><input id="title" placeholder="Song title (optional)" maxlength="100"><button class="primary" type="submit">＋ Add to queue</button></form><div class="queue-list" id="queue"></div></section>
<section class="card"><div class="panel-head"><h3>Private chat</h3><span class="small">Room members only</span></div><div class="messages" id="messages" role="log" aria-live="polite"></div><form class="chat-form" id="chatForm"><input id="message" maxlength="500" placeholder="Say something…" aria-label="Message" required><button class="primary" type="submit" aria-label="Send message">↑</button></form></section>
</div></div>
</section>
<details class="info"><summary>How playback and privacy work</summary><p>inSync synchronizes the visible YouTube embedded player approximately every 1–2 seconds. Each listener must enable playback manually; use the room controls to avoid drifting. Links that block embedding, require regional access or are unavailable will not play. A YouTube Music link may work when its underlying video is embeddable, but inSync cannot connect to or control the native YouTube Music app or use its audio-only, background-play or Premium features. Ads, buffering and device restrictions may cause differences.</p><p>Rooms accept up to two active listeners and expire after 24 hours of inactivity. Anyone with the code and an available seat can join. Chat is access-controlled, not end-to-end encrypted; avoid sensitive information. Website access is public; room codes limit membership.</p></details>
</main><div id="toast" class="toast" role="status" hidden></div>
<script>
const $=id=>document.getElementById(id);
let room=null,session=null,player=null,playerReady=false,apiReady=false,videoId=null,trackId=null,enabled=false,playerError=false,pollTimer=0,saving=false,offset=0,lastMessages='',toastTimer=0,dragging=false;
const stored=()=>{try{return JSON.parse(sessionStorage.getItem('insync-session'))}catch{return null}};
const save=s=>{try{if(s)sessionStorage.setItem('insync-session',JSON.stringify(s));else sessionStorage.removeItem('insync-session')}catch{}};
function toast(msg){$('toast').textContent=msg;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3500)}
async function send(action,data={}){const start=Date.now();const response=await fetch('/api/room',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,code:session?.code,token:session?.token,...data})});const r=await response.json();if(!response.ok){let e=new Error(r.error||'Request failed');e.status=response.status;throw e}if(r.room){offset=r.room.serverTime-(start+Date.now())/2; if(action==='create'||action==='join'){session={code:r.room.code,token:r.token};save(session)}room=r.room;render()}return r}
function status(s,off=false){$('connection').textContent=s;$('connection').classList.toggle('off',off)}
async function join(action){if(saving)return;const name=$('name').value.trim();if(!name){$('name').focus();$('entryError').textContent='Enter your display name first.';return}$('entryError').textContent='';saving=true;try{await send(action,{name,code:$('code').value.trim().toUpperCase()});openRoom()}catch(e){$('entryError').textContent=e.message}finally{saving=false}}
$('createForm').onsubmit=e=>{e.preventDefault();join('create')};$('joinForm').onsubmit=e=>{e.preventDefault();join('join')};
function openRoom(){$('lobby').hidden=true;$('room').hidden=false;status('Connected · room is live');clearInterval(pollTimer);pollTimer=setInterval(poll,1600);render()}
async function poll(){if(!session||saving)return;saving=true;try{await send('poll');status('Connected · room is live')}catch(e){status('Reconnecting…',true);if([403,404].includes(e.status)){reset();$('entryError').textContent=e.message}}finally{saving=false}}
async function act(action,data){if(saving){toast('Room syncing — try again in a moment.');return false}saving=true;try{await send(action,data);status('Connected · room is live');return true}catch(e){toast(e.message);return false}finally{saving=false}}
function reset(){clearInterval(pollTimer);room=null;session=null;save(null);try{player?.destroy()}catch{}player=null;playerReady=false;videoId=null;trackId=null;enabled=false;playerError=false;$('room').hidden=true;$('lobby').hidden=false;lastMessages=''}
$('leave').onclick=async()=>{if(saving)return;await act('leave');reset();toast('You left the room.')};
$('copy').onclick=async()=>{if(!room)return;const url=new URL(location.href);url.search='';url.searchParams.set('code',room.code);try{await navigator.clipboard.writeText(url.href);toast('Invite link copied')}catch{prompt('Copy this invite link:',url.href)}};
function el(tag,cls,text){let item=document.createElement(tag);if(cls)item.className=cls;if(text!==undefined)item.textContent=text;return item}
function render(){if(!room)return;$('roomCode').textContent=room.code;const memberList=$('members');memberList.replaceChildren();const live=room.members.filter(m=>room.serverTime-m.seen<15000);$('memberCount').textContent=live.length+' / 2 online';for(const m of live){const chip=el('div','member');chip.append(el('span','avatar',m.name[0].toUpperCase()),el('span','',m.name+(m.id===room.me?' (you)':'')));memberList.append(chip)}if(live.length<2){const wait=el('div','member waiting');wait.append(el('span','avatar','+'),el('span','','Waiting for partner'));memberList.append(wait)}
 const current=room.current;$('trackTitle').textContent=current?.title||'Choose your first song';$('trackBy').textContent=current?'Added by '+current.by:'Your room is ready.';$('play').disabled=!current||!playerReady||playerError;$('back').disabled=!current||!playerReady||playerError;$('skip').disabled=!current;$('seek').disabled=!current||!playerReady||playerError;$('play').textContent=room.playing?'Ⅱ':'▶';$('play').setAttribute('aria-label',room.playing?'Pause for everyone':'Play for everyone');
 if(current?.id!==trackId){trackId=current?.id||null;videoId=current?.video||null;playerError=false;if(player){try{player.destroy()}catch{}player=null;playerReady=false}loadPlayer()}else reconcile();
 $('queueCount').textContent=room.queue.length+' upcoming';const q=$('queue');q.replaceChildren();if(!room.queue.length)q.append(el('p','small','Nothing queued yet. Add a song to share.'));for(const song of room.queue){const row=el('div','queue-item');const copy=el('div','q-copy');copy.append(el('strong','',song.title),el('small','','Added by '+song.by));const remove=el('button','quiet','×');remove.setAttribute('aria-label','Remove '+song.title);remove.onclick=()=>act('remove',{id:song.id});row.append(el('div','q-icon','♪'),copy,remove);q.append(row)}
 const sig=room.messages.map(m=>m.id).join(',');if(sig!==lastMessages||!$('messages').children.length){lastMessages=sig;const chat=$('messages');chat.replaceChildren();if(!room.messages.length)chat.append(el('p','small','No messages yet. Say hi!'));for(const m of room.messages){const msg=el('div','message'+(m.from===room.me?' mine':''));msg.append(el('small','',m.name+' · '+new Date(m.time).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})),el('div','bubble',m.text));chat.append(msg)}chat.scrollTop=chat.scrollHeight}
}
function parseVideo(value){try{const u=new URL(value.trim());if(!['https:','http:'].includes(u.protocol))return null;const host=u.hostname.toLowerCase();let id;if(host==='youtu.be')id=u.pathname.split('/')[1];else if(['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com'].includes(host)){id=u.searchParams.get('v')||(/^\/(shorts|embed|live)\//.test(u.pathname)?u.pathname.split('/')[2]:null)}return /^[A-Za-z0-9_-]{11}$/.test(id||'')?id:null}catch{return null}}
$('addForm').onsubmit=async e=>{e.preventDefault();const video=parseVideo($('link').value);if(!video){toast('Paste a valid YouTube video link, not a playlist.');return}if(await act('add',{video,title:$('title').value})){$('link').value='';$('title').value=''}};
$('chatForm').onsubmit=async e=>{e.preventDefault();const message=$('message').value.trim();if(message&&await act('chat',{message}))$('message').value=''};
function expected(){return Math.max(0,room.position+(room.playing?Math.max(0,Date.now()+offset-room.changed)/1000:0))}
function localTime(){try{return player?.getCurrentTime()||0}catch{return 0}}
function fmt(v){if(!Number.isFinite(v))return '–:–';return Math.floor(v/60)+':'+String(Math.floor(v%60)).padStart(2,'0')}
function loadPlayer(){const shell=$('videoShell');shell.replaceChildren();if(!videoId){const empty=el('div','empty-video');empty.append(el('span','music-symbol','♫'),el('strong','','No song playing'),el('p','','Add an embeddable YouTube link to get started.'));shell.append(empty);$('playerStatus').textContent='Add a link to load the player.';$('enable').hidden=true;$('resync').hidden=true;return}
 const mount=el('div');mount.id='ytMount';shell.append(mount);$('playerStatus').textContent='Loading YouTube player…';$('enable').hidden=true;$('resync').hidden=true;
 if(!apiReady){if(!document.querySelector('#ytApi')){const script=el('script');script.id='ytApi';script.src='https://www.youtube.com/iframe_api';script.onerror=()=>{$('playerStatus').textContent='YouTube could not load. Check your network.'};document.head.append(script)}return}
 player=new YT.Player(mount,{width:'100%',height:'100%',videoId,playerVars:{playsinline:1,controls:1,origin:location.origin,rel:0},events:{onReady:()=>{playerReady=true;enabled=false;render();$('enable').hidden=!room?.playing;$('resync').hidden=false},onStateChange:e=>{if(e.data===YT.PlayerState.ENDED&&room?.playing&&enabled)act('ended',{track:trackId})},onError:()=>{playerError=true;$('playerStatus').textContent='This video is unavailable or blocks embedding. Skip and add another.';$('enable').hidden=true;render()},onAutoplayBlocked:()=>{enabled=false;$('enable').hidden=false;$('playerStatus').textContent='Tap Enable listening to start on this device.'}}});
}
window.onYouTubeIframeAPIReady=()=>{apiReady=true;if(videoId)loadPlayer()};
function reconcile(force=false){if(!room?.current||!playerReady||playerError)return;try{const target=expected(),state=player.getPlayerState(),duration=player.getDuration();if(duration&&target>duration+3)return;if(Math.abs(localTime()-target)>1.6||force){if(state!==YT.PlayerState.BUFFERING)player.seekTo(target,true)}
 if(room.playing){if(!enabled){$('enable').hidden=false;$('playerStatus').textContent='Tap Enable listening to join playback.'}else{if(state!==YT.PlayerState.PLAYING&&state!==YT.PlayerState.BUFFERING)player.playVideo();$('enable').hidden=true;$('playerStatus').textContent='Following shared playback';}}else{if(state===YT.PlayerState.PLAYING||state===YT.PlayerState.BUFFERING)player.pauseVideo();$('enable').hidden=true;$('playerStatus').textContent='Paused for everyone';}
 }catch{}}
$('enable').onclick=()=>{if(!playerReady)return;enabled=true;player.seekTo(expected(),true);player.playVideo();reconcile()};
$('resync').onclick=()=>{if(!playerReady)return;reconcile(true);toast('Resynchronized to room position')};
$('play').onclick=async()=>{if(!room?.current||!playerReady||saving)return;const target=expected();const play=!room.playing;enabled=true;if(play){player.seekTo(target,true);player.playVideo()}else player.pauseVideo();await act(play?'play':'pause',{track:trackId,position:target})};
$('skip').onclick=()=>act('skip',{track:trackId});
$('back').onclick=()=>act('seek',{track:trackId,position:Math.max(0,expected()-10)});
$('seek').oninput=()=>{dragging=true;$('time').textContent=fmt(Number($('seek').value))};
$('seek').onchange=()=>{dragging=false;act('seek',{track:trackId,position:Number($('seek').value)})};
setInterval(()=>{if(!room?.current||!playerReady)return;let dur=0;try{dur=player.getDuration()}catch{}if(dur){$('seek').max=dur;$('duration').textContent=fmt(dur);if(!dragging){$('seek').value=Math.min(dur,expected());$('time').textContent=fmt(Math.min(dur,expected()))}}},300);
const invite=new URL(location.href).searchParams.get('code');if(invite)$('code').value=invite.slice(0,10).toUpperCase();
(async()=>{const previous=stored();if(previous&&(!invite||invite===previous.code)){session=previous;try{await send('poll');openRoom()}catch{reset()}}})();
</script></body></html>`;
