import {buyerCode,forgetImportedGuestCode,libraryRequest} from './packs.js';
const names={singapore:'Singapore',coder:'Coder',office:'Office Edition'};
const signedIn=u=>Boolean(u?.email_confirmed_at&&u.email);

export async function openAccount(db,inRoom,update){
 if(document.querySelector('#account-sheet'))return;
 const sheet=document.createElement('dialog');sheet.id='account-sheet';sheet.setAttribute('aria-label','Player account');sheet.className='card';
 sheet.innerHTML='<button class="secondary close-sheet" aria-label="Close account">Close</button><section></section><p role="status"></p>';
 document.body.append(sheet);sheet.showModal();sheet.onclose=()=>sheet.remove();
 sheet.querySelector('button').onclick=()=>sheet.close();
 const panel=sheet.querySelector('section'),status=sheet.querySelector('[role=status]');
 let busy=false;
 async function run(fn){
  if(busy)return;busy=true;status.textContent='';
  const fields=panel.querySelector('fieldset');if(fields)fields.disabled=true;
  try{await fn()}catch(e){status.textContent=e.message||'Try again.'}
  finally{if(fields)fields.disabled=false;busy=false}
 }
 async function accountPage(user,saveGuest=false){
  panel.innerHTML='<h2>Your account</h2><p class="handle"></p><h3>Your prompt packs</h3><ul class="library"></ul><details><summary>Import a guest restore code</summary><form><fieldset><label>Private restore code<input name="code" type="password" required pattern="[a-f0-9]{64}" autocomplete="off"></label><button>Save guest packs</button></fieldset></form></details>';
  panel.querySelector('.handle').textContent='@'+user.email.split('@')[0];
  if(!inRoom){panel.insertAdjacentHTML('beforeend','<button class="secondary" data-exit>Sign out</button>');
   panel.querySelector('[data-exit]').onclick=()=>run(async()=>{const {error}=await db.auth.signOut({scope:'local'});if(error)throw error;update(null);sheet.close()})}
  function show(result){
   panel.querySelector('.library').replaceChildren(...(result.owned.length?result.owned.map(k=>names[k]):['No packs yet. Find them in the room lobby.']).map(text=>{const li=document.createElement('li');li.textContent=text;return li}));
  }
  panel.querySelector('form').onsubmit=e=>{e.preventDefault();run(async()=>{
   const code=panel.querySelector('[name=code]').value.trim();show(await libraryRequest(db,'import',code));forgetImportedGuestCode(code);panel.querySelector('form').reset();status.textContent='Packs saved to your account.';
  })};
  if(saveGuest){try{const code=buyerCode();show(await libraryRequest(db,'import',code));forgetImportedGuestCode(code);return}catch(e){if(e.status!==404)throw e}}
  show(await libraryRequest(db));
 }
 function authForm(mode){
  const create=mode==='create';
  panel.innerHTML='<h2>'+ (create?'Create account':'Welcome back')+'</h2><p>Save prompt packs and use them on any device.</p><form><fieldset><label>Username<input name="handle" autocomplete="username" autocapitalize="none" spellcheck="false" minlength="3" maxlength="24" pattern="[A-Za-z0-9_]{3,24}" required></label><label>Password<input name="password" type="password" autocomplete="'+(create?'new-password':'current-password')+'" minlength="'+(create?10:1)+'" maxlength="128" required></label>'+(create?'<small>Use at least 10 characters. Save your login in your password manager.</small>':'')+'<button>'+(create?'Create account':'Sign in')+'</button></fieldset></form>';
  if(!inRoom){const toggle=document.createElement('button');toggle.className='secondary';toggle.textContent=create?'Already registered? Sign in':'Create a new account';toggle.onclick=()=>{if(!busy){status.textContent='';authForm(create?'login':'create')}};panel.append(toggle)}
  else panel.insertAdjacentHTML('beforeend','<small>You can sign in to an existing account from home after this round.</small>');
  panel.querySelector('form').onsubmit=e=>{e.preventDefault();const values=new FormData(e.target);run(async()=>{
   const handle=values.get('handle').trim().toLowerCase(),password=values.get('password');
   if(create){
    let {data:{session}}=await db.auth.getSession();
    if(!session){const fresh=await db.auth.signInAnonymously();if(fresh.error)throw fresh.error;session=fresh.data.session}
    const result=await fetch('/api/register',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({handle,password})});
    if(!result.ok)throw Error((await result.json().catch(()=>({}))).error||'Registration failed. Try signing in.');
   }
   const signed=await db.auth.signInWithPassword({email:handle+'@players.invalid',password});
   if(signed.error)throw Error('Could not sign in. Check your username and password.');
   update(signed.data.user);await accountPage(signed.data.user,true);
  })};
 }
 const {data:{session}}=await db.auth.getSession();
 if(signedIn(session?.user))await run(()=>accountPage(session.user,true));else authForm('create');
}
