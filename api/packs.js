import {createHash} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';

const catalog={singapore:'Singapore',coder:'Coder',office:'Office Edition'};
const origin='https://one-of-us-is-an-ai.vercel.app';
const hash=value=>createHash('sha256').update(value).digest('hex');

export default async function packs(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).end();
 const {action,wallet,pack,code}=req.body||{};
 if(!/^[a-f0-9]{64}$/.test(wallet||'') || ((action==='select'||code) && !/^[A-F0-9]{8}$/.test(code||'')) ||
    !['list','buy','select','import'].includes(action) || (action==='buy'||(action==='select'&&pack!==null))&&!Object.hasOwn(catalog,pack))return res.status(400).end();
 const key=process.env.STRIPE_GAME_TEST_KEY;
 if(!/^(sk|rk|rkcs)_test_/.test(key||''))return res.status(503).json({error:'Test checkout is unavailable.'});
 const auth=req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
 if(!auth)return res.status(401).end();
 const db=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error}=await db.auth.getUser(auth);
 if(error||!user)return res.status(401).end();
 const account=Boolean(user.email_confirmed_at && user.email);
 const guestWallet=hash(wallet);
 const primary=account?hash('account:'+user.id):guestWallet;
 if(action==='import'&&!account)return res.status(403).end();
 let wallets=[primary];
 if(account){
  const links=await db.rpc('account_libraries',{account_id:user.id,import_hash:action==='import'?guestWallet:null});
  if(links.error)return res.status(503).end();
  wallets=wallets.concat(links.data);
  if(action==='import'&&!wallets.includes(guestWallet))return res.status(404).json({error:'No new guest purchases found for this code.'});
 }
 const rpc=async(op,params={})=>{
  const {data,error}=await db.rpc('pack_wallet',{op,wallet_hash:primary,actor:user.id,room_code:code||null,...params});
  if(error)throw Error('Database operation failed');
  return data;
 };
 async function stripe(path,form,id){
  const response=await fetch('https://api.stripe.com/v1/checkout/sessions'+path,{
   method:form?'POST':'GET',headers:{Authorization:'Bearer '+key,...(form?{'Idempotency-Key':id}:{})},
   body:form&&new URLSearchParams(form),signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('Checkout unavailable');
  return response.json();
 }
 try{
  let selected=null;
  const ownedBy=new Map(),pending=new Map();
  for(const wallet_hash of wallets){
   const state=await rpc('list',{wallet_hash});
   selected=state.selected;
   for(const receipt of state.receipts){
    if(receipt.paid){ownedBy.set(receipt.pack,wallet_hash);continue}
    const session=await stripe('/'+encodeURIComponent(receipt.session));
    if(session.livemode || session.metadata?.wallet!==wallet_hash || session.metadata?.pack!==receipt.pack ||
       session.mode!=='payment'||session.amount_total!==299||session.currency!=='sgd')throw Error('Invalid checkout');
    if(session.status==='complete'&&session.payment_status==='paid'){
     await rpc('paid',{wallet_hash,pack_id:receipt.pack,checkout:session.id});
     ownedBy.set(receipt.pack,wallet_hash);
    }else if(wallet_hash===primary)pending.set(receipt.pack,session);
   }
  }
  const owned=[...ownedBy.keys()];
  if(action==='select'){
   if(pack!==null&&!owned.includes(pack))return res.status(403).end();
   selected=(await rpc('select',{wallet_hash:ownedBy.get(pack)||primary,pack_id:pack})).selected;
  }
  if(action==='buy'&&!owned.includes(pack)){
   const current=pending.get(pack);
   if(current?.status==='open')return res.json({url:current.url});
   const target=code?origin+'/?room='+code+'&packs=1':origin+'/?shop=1';
   const session=await stripe('',{mode:'payment','allowed_payment_method_types[0]':'card',
    'line_items[0][quantity]':'1','line_items[0][price_data][currency]':'sgd',
    'line_items[0][price_data][unit_amount]':'299','line_items[0][price_data][product_data][name]':catalog[pack]+' prompt pack',
    'metadata[wallet]':primary,'metadata[pack]':pack,success_url:target,cancel_url:target},
    hash([primary,pack,current?.id||'first'].join(':')));
   const state=await rpc('pending',{pack_id:pack,checkout:session.id,previous:current?.id||null});
   if(!state.receipts.some(r=>r.pack===pack&&r.session===session.id))return res.status(409).json({error:'Reopen the pack shop to continue.'});
   return res.json({url:session.url});
  }
  return res.json({owned,selected,account});
 }catch{return res.status(503).json({error:'Could not update the pack. Reopen packs to retry.'})}
}
