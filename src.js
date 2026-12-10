import {openAccount} from './account.js';
import {openPacks} from './packs.js';
import {createClient} from '@supabase/supabase-js';
import QRCode from 'qrcode';

const root=document.querySelector('#app'),error=document.querySelector('#error');
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const button=(id,label,secondary=false)=>'<button id="'+id+'" class="'+(secondary?'secondary':'')+'">'+label+'</button>';
const on=(id,fn)=>document.getElementById(id)?.addEventListener('click',async event=>{
  const el=event.currentTarget;el.disabled=true;error.textContent='';
  try{await fn()}catch(e){error.textContent=e.message||'Please try again.'}finally{el.disabled=false}
});
const url=new URL(location.href);
let db,state,channel,selection='',draft='',loading,createId,aiBusy=false;
function client(){return db??=createClient(import.meta.env.VITE_SUPABASE_URL,import.meta.env.VITE_SUPABASE_ANON_KEY)}
function accountLabel(user){document.querySelector('#account').textContent=user?.email_confirmed_at?'My account':'Account'}
on('account',()=>openAccount(client(),Boolean(state),accountLabel));
document.querySelector('.shop-nav').onclick=event=>{
 if(!state)return;
 event.preventDefault();
 openPacks(client(),{...state,host:state.host&&state.phase==='lobby'}).catch(e=>error.textContent=e.message);
};
if(import.meta.env.VITE_SUPABASE_URL)client().auth.getSession().then(({data})=>accountLabel(data.session?.user));
function home(){
 root.innerHTML='<section class="poster"><div class="hero"><h1>One of us<br>is an <em>AI.</em></h1><p>Everyone writes. One answer is AI. Can your friends spot the impostor?</p></div><div class="poster-art" aria-hidden="true"><i class="orbit"></i><div class="portrait"><div class="bot-body"></div><div class="bot-head"><i class="antenna"></i><span class="visor"><i></i><i></i></span><i class="smirk"></i></div></div></div></section><section class="home-actions">'+button('create','Host a room')+'<form class="join-panel"><label for="code">Join your friends</label><div><input id="code" maxlength="8" required autocapitalize="characters" autocomplete="off" placeholder="Room code"><button>Join room</button></div></form>'+button('sample','Try a sample round',true)+'</section>';

 root.insertAdjacentHTML('beforeend','<a class="shop-entry" href="/?shop=1"><strong>Prompt pack shop ↗</strong><span>Singapore · Coder · Office Edition</span></a>');
 on('sample',sample);
 on('create',()=>enter('create',''));
 root.querySelector('form').onsubmit=async e=>{e.preventDefault();try{await enter('join',document.querySelector('#code').value.trim().toUpperCase())}catch(e){error.textContent=e.message}};
}
const disguises={Otter:'🦦',Toaster:'🍞',Gecko:'🦎',Waffle:'🧇',Penguin:'🐧',Mango:'🥭'};
function robotVictory(seed,players){
 const number=parseInt(seed.slice(0,8),16);
 const masked=number%2===1 && players.length>0;
 const alias=players[Math.floor(number/2)%players.length]||'';
 const mask=disguises[alias.split(' ')[1]]||'🥸';
 const label=masked?'The robot wears a '+alias+' mask and gives the room a thumbs up.':'The robot smirks and raises its pint for a sip.';
 return '<figure class="victory '+(masked?'masked':'sip')+'" role="img" aria-label="'+escape(label)+'"><div class="bot-scene" aria-hidden="true"><div class="bot-body"></div><div class="bot-head"><i class="antenna"></i><span class="visor"><i></i><i></i></span><i class="smirk"></i>'+(masked?'<span class="disguise">'+mask+'</span>':'')+'</div><div class="bot-hand">'+(masked?'👍':'🍺')+'</div></div><figcaption aria-hidden="true">'+(masked?'Disguised as '+escape(alias):'“Cheers, humans.”')+'</figcaption></figure>';
}
function splash(personal){
 const caption=personal?'You spotted the AI. Drinks are on the bot.':'The room caught the AI. Splash!';
 return '<figure class="victory splash" role="img" aria-label="Beer splashes over the surprised robot. '+caption+'"><div class="bot-scene" aria-hidden="true"><div class="bot-body"></div><div class="bot-head"><i class="antenna"></i><span class="visor"><i></i><i></i></span><i class="gasp"></i><i class="foam"></i></div><span class="thrown-pint">🍺</span><i class="beer-arc"></i><i class="droplets"></i></div><figcaption>'+caption+'</figcaption></figure>';
}
function sample(){
 const answers=['Borrowed the forklift to parallel park my sandwich.','Told the self-checkout it was adopted.','Gave the mannequins a lunch break.'];
 const machine=2;
 root.innerHTML='<p class="eyebrow">Sample round · Prewritten answers</p><h2>What got you fired from the supermarket?</h2><p>Pick the answer playing the AI. All three were written in advance for this demo.</p>'+answers.map((text,i)=>button('demo'+i,text,true)).join('')+'<p id="demo-result" role="status"></p>'+button('back','Back to home',true);
 for(const [i,answer] of answers.entries()) on('demo'+i,()=>{
   document.querySelector('#demo-result').textContent=(i===machine?'You caught it! ':'The AI got away. ')+'The sample AI answer was “'+answers[machine]+'”';
   document.querySelector('#demo-result').insertAdjacentHTML('afterend',i===machine?splash(true):robotVictory(i===0?'00000000':'00000001',['Disco Otter 1']));
   answers.forEach((_,j)=>{document.querySelector('#demo'+j).onclick=null;document.querySelector('#demo'+j).hidden=true});
 });
 on('back',home);
}
async function enter(action,code){
 if(loading)return;loading=true;
 try{
 if(!import.meta.env.VITE_SUPABASE_URL||!import.meta.env.VITE_SUPABASE_ANON_KEY) throw Error('Live rooms need a configured Supabase project.');
 db??=createClient(import.meta.env.VITE_SUPABASE_URL,import.meta.env.VITE_SUPABASE_ANON_KEY);
 const {data:{session}}=await db.auth.getSession();
 if(!session){const {error}=await db.auth.signInAnonymously();if(error)throw error}
 createId??=crypto.randomUUID();
 const {data,error:err}=await db.rpc('play',{action,room_code:code,input:action==='create'?createId:''});if(err)throw err;
 state=data;url.searchParams.set('room',state.code);history.replaceState(null,'',url);render();
 channel=db.channel('room-'+state.id).on('postgres_changes',{event:'UPDATE',schema:'public',table:'game_rooms',filter:'id=eq.'+state.id},()=>refresh()).subscribe(status=>{if(status==='SUBSCRIBED')refresh()});
 }finally{loading=false}
}
async function act(action,input=''){
 const {data,error:err}=await db.rpc('play',{action,input,room_code:state.code});if(err)throw err;
 if(data.version>=state.version && (action!=='read'||data.version>state.version)){state=data;render()}
}
async function refresh(){try{await act('read')}catch(e){error.textContent=e.message}}
window.addEventListener('online',()=>state&&refresh());
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state)refresh()});
async function generate(){
 if(aiBusy)return;aiBusy=true;
 try{
 const {data:{session}}=await db.auth.getSession();
 const response=await fetch('/api/generate',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify({code:state.code})});
 if(!response.ok)throw Error('The AI missed its cue. Tap Retry AI answer.');
 await refresh();
 }catch(e){error.textContent=e.message}finally{aiBusy=false}
}
function render(){
 const s=state,phase=s.phase;
 root.dataset.phase=phase;
 const meta='<p class="eyebrow">'+escape(s.alias)+' · '+(s.host?'Host':'Guest')+'</p>';
 if(phase==='lobby'){
 root.innerHTML=meta+'<h2>Gather your suspects.</h2><section class="card"><p>Scan to join or enter the room code</p><strong class="code">'+escape(s.code)+'</strong><img id="qr" width="168" height="168" alt="Scan to join this room">'+button('copy','Copy invite link',true)+'</section><h3>In the room · '+s.players.length+'</h3><ul class="suspects">'+s.players.map(x=>'<li>'+escape(x)+'</li>').join('')+'</ul>'+(s.host?button('start','Start round'):'<p>Waiting for the host to start.</p>');
 const qr=document.querySelector('#qr');QRCode.toDataURL(url.href,{width:252,margin:4}).then(src=>qr.src=src);
 root.insertAdjacentHTML('beforeend',button('packs','Prompt packs',true));
 on('packs',()=>openPacks(db,state));
 if(url.searchParams.has('packs')){url.searchParams.delete('packs');history.replaceState(null,'',url);void openPacks(db,state)}
 on('copy',async()=>{await navigator.clipboard.writeText(url.href);document.querySelector('#copy').textContent='Link copied'});
 if(s.host){document.querySelector('#start').disabled=s.players.length<2;on('start',()=>act('start'))}
 return;
 }
 if(phase==='write'){
 const focus=document.activeElement?.id==='draft',pos=document.activeElement?.selectionStart;
 root.innerHTML=meta+'<p class="eyebrow">Write your answer</p><h2>'+escape(s.prompt)+'</h2><div class="card">'+(s.answered?'<p>Your answer is locked in.</p>':'<label for="draft">Your answer · 140 characters max</label><textarea id="draft" maxlength="140" rows="3"></textarea>'+button('submit','Lock in answer'))+'<small>'+s.written+' of '+s.players.length+' players have answered.</small></div>'+(s.host&&s.written===s.players.length?button('retry','Retry AI answer',true):'');
 const box=document.querySelector('#draft');if(box){box.value=draft;box.oninput=()=>draft=box.value;if(focus){box.focus();box.setSelectionRange(pos,pos)}}
 on('submit',()=>act('answer',draft.trim()));on('retry',generate);
 if(s.host && !sessionStorage.getItem('ai-'+s.id)){sessionStorage.setItem('ai-'+s.id,'1');void generate()}
 return;
 }
 const revealed=phase==='reveal';
 const ai=s.options.find(x=>x.ai);
 const caught=revealed&&ai.votes>Math.max(...s.options.filter(x=>!x.ai).map(x=>x.votes));
 root.innerHTML=meta+'<p class="eyebrow">'+(revealed?'The reveal':'Private ballot')+'</p><h2>'+(revealed?(caught?'You caught the AI!':'The AI got away.'):'Which answer is AI?')+'</h2>'+(revealed?(s.guessedRight||caught?splash(s.guessedRight):'')+(!caught?robotVictory(s.id,s.players):''):'')+'<p>'+escape(s.prompt)+'</p>'+s.options.map((o,i)=>'<button class="answer" id="opt'+i+'" aria-pressed="'+(o.id===selection)+'" '+(revealed||s.voted?'disabled':'')+'><strong>'+String.fromCharCode(65+i)+(revealed?' · '+(o.ai?'AI':'Human')+' · '+o.votes+' vote'+(o.votes===1?'':'s'):'')+'</strong>'+escape(o.body)+'</button>').join('')+(revealed?'<p>The humans win when the AI gets the most votes outright. A tie lets it escape.</p><a href="/">Back to home</a>': '<p>'+s.ballots+' of '+s.players.length+' votes locked in.</p>'+(s.voted?'<p>Your vote is private until the reveal.</p>':button('vote','Lock in my vote'))+(s.host?button('reveal','Reveal',true):''));
 if(!revealed){s.options.forEach((o,i)=>on('opt'+i,()=>{selection=o.id;render()}));on('vote',()=>act('vote',selection));if(!s.voted)document.querySelector('#vote').disabled=!selection;
 if(s.host){document.querySelector('#reveal').disabled=s.ballots!==s.players.length;on('reveal',()=>act('reveal'))}}
}
home();
if(url.searchParams.has('room'))enter('join',url.searchParams.get('room')).catch(e=>error.textContent=e.message);

if(url.searchParams.has('shop')&&!url.searchParams.has('room'))openPacks(client(),null).catch(e=>error.textContent=e.message);
