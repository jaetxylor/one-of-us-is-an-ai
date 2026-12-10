const packs={
 singapore:['Singapore','Hawker centres, MRT announcements and HDB group chats.'],
 coder:['Coder','Rubber-duck debugging, mysterious builds and live-demo disasters.'],
 office:['Office Edition','Pantry politics, calendar invites and printers with demands.']
};
const storage='robot-pack-restore-v1';
export function buyerCode(){
 const saved=localStorage.getItem(storage);
 if(saved && /^[a-f0-9]{64}$/.test(saved))return saved;
 const bytes=crypto.getRandomValues(new Uint8Array(32));
 const code=Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
 localStorage.setItem(storage,code);
 return code;
}
export function forgetImportedGuestCode(code){
 if(localStorage.getItem(storage)===code)localStorage.removeItem(storage);
}
export async function libraryRequest(db,action='list',wallet=buyerCode()){
 const {data:{session}}=await db.auth.getSession();
 const result=await fetch('/api/packs',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({action,wallet})});
 if(!result.ok){const error=new Error(result.status===404?'No guest purchases found for this code.':'Could not load purchases. Try again.');error.status=result.status;throw error}
 return result.json();
}
export async function openPacks(db,room){
 if(document.querySelector('#pack-shop'))return;
 const {data:{session:active}}=await db.auth.getSession();
 if(!active){const auth=await db.auth.signInAnonymously();if(auth.error)throw auth.error}
 const signedIn=Boolean(active?.user.email_confirmed_at&&active.user.email);
 const dialog=document.createElement('dialog');dialog.id='pack-shop';dialog.setAttribute('aria-label','Prompt packs');dialog.className='card';
 dialog.innerHTML='<button class="secondary" data-close>Close</button><h2>Prompt pack shop</h2><p>Stripe sandbox · S$2.99 per pack, once. Each includes 25 prompts for rooms you host. Use a test card.</p><fieldset data-actions><section data-list>Loading packs…</section><details><summary>Restore purchases on another device</summary><p>Keep your private restore code somewhere safe. Anyone with it can use your packs.</p><button data-copy class="secondary">Copy my restore code</button><label>Restore from a saved code<input data-code type="password" autocomplete="off"></label><button data-restore class="secondary">Restore packs</button></details></fieldset><p role="status" data-message></p>';
 if(signedIn){
  dialog.querySelector('details').remove();
  dialog.querySelector('[data-list]').insertAdjacentHTML('beforebegin','<p class="saved-note">Purchases save to your account.</p>');
 }
 document.body.append(dialog);dialog.showModal();
 const find=s=>dialog.querySelector(s),message=find('[data-message]');
 dialog.onclose=()=>{dialog.remove();if(!room)history.replaceState(null,'','/')};find('[data-close]').onclick=()=>dialog.close();
 let busy=false;
 async function run(task){
  if(busy)return;busy=true;find('[data-actions]').disabled=true;message.textContent='';
  try{await task()}catch(e){message.textContent=e.message||'Try again.'}finally{busy=false;find('[data-actions]').disabled=false}
 }
 async function request(action,pack=null,wallet=buyerCode()){
  const {data:{session}}=await db.auth.getSession();
  const result=await fetch('/api/packs',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({action,pack,wallet,code:room?.code})});
  if(!result.ok)throw Error('Pack shop unavailable. Close and reopen it to retry.');
  return result.json();
 }
 function display(state){
  const list=find('[data-list]');list.replaceChildren();
  for(const [id,[title,description]] of Object.entries({classic:['Classic','40 free prompts for every room.'],...packs})){
   const owned=id==='classic'||state.owned.includes(id);
   const selected=(state.selected||'classic')===id;
   const article=document.createElement('article');
   article.innerHTML='<h3></h3><p></p><button></button>';
   article.querySelector('h3').textContent=title;article.querySelector('p').textContent=description;
   const button=article.querySelector('button');
   button.textContent=owned?(room?.host?(selected?'Selected':'Use '+title):(id==='classic'?'Free · included':'Owned')):'Test purchase · S$2.99';
   button.disabled=owned&&(selected||!room?.host);
   button.onclick=()=>run(async()=>{
    if(!owned){const result=await request('buy',id);if(result.url){location.assign(result.url);return}display(result);return}
    display(await request('select',id==='classic'?null:id));message.textContent=title+' selected for this room.';
   });
   list.append(article);
  }
 }
 if(!signedIn)find('[data-copy]').onclick=()=>run(async()=>{await navigator.clipboard.writeText(buyerCode());message.textContent='Private restore code copied.'});
 if(!signedIn)find('[data-restore]').onclick=()=>run(async()=>{
  const code=find('[data-code]').value.trim();
  if(!/^[a-f0-9]{64}$/.test(code))throw Error('Enter the full private restore code.');
  const state=await request('list',null,code);
  if(!state.owned.length)throw Error('No purchased packs were found for this code.');
  if(code!==buyerCode()&&(await request('list')).owned.length && !window.confirm('Switch pack libraries? Save your current restore code first.'))return;
  localStorage.setItem(storage,code);find('[data-code]').value='';display(state);message.textContent='Packs restored.';
 });
 await run(async()=>display(await request('list')));
}
