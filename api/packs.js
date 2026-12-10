import {createHash} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';

const catalog={singapore:'Singapore',coder:'Coder',office:'Office Edition'};
const origin='https://one-of-us-is-an-ai.vercel.app';
const hash=value=>createHash('sha256').update(value).digest('hex');

export default async function packs(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).end();
 const {action,wallet,pack,code}=req.body||{};
 if(!/^[a-f0-9]{64}$/.test(wallet||'') || !/^[A-F0-9]{8}$/.test(code||'') ||
    !['list','buy','select'].includes(action) || (action==='buy'||(action==='select'&&pack!==null))&&!Object.hasOwn(catalog,pack))return res.status(400).end();
 const key=process.env.STRIPE_GAME_TEST_KEY;
 if(!/^(sk|rk|rkcs)_test_/.test(key||''))return res.status(503).json({error:'Test checkout is unavailable.'});
 const auth=req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
 if(!auth)return res.status(401).end();
 const db=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error}=await db.auth.getUser(auth);
 if(error||!user)return res.status(401).end();
 const wallet_hash=hash(wallet);
 const rpc=async(op,params={})=>{
  const {data,error}=await db.rpc('pack_wallet',{op,wallet_hash,actor:user.id,room_code:code,...params});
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
  let state=await rpc('list');
  const pending=new Map();
  for(const receipt of state.receipts.filter(r=>!r.paid)){
   const session=await stripe('/'+encodeURIComponent(receipt.session));
   if(session.livemode || session.metadata?.wallet!==wallet_hash || session.metadata?.pack!==receipt.pack ||
      session.mode!=='payment'||session.amount_total!==299||session.currency!=='sgd')throw Error('Invalid checkout');
   if(session.status==='complete'&&session.payment_status==='paid')state=await rpc('paid',{pack_id:receipt.pack,checkout:session.id});
   else pending.set(receipt.pack,session);
  }
  const owned=state.receipts.filter(r=>r.paid).map(r=>r.pack);
  if(action==='select'){
   if(pack!==null&&!owned.includes(pack))return res.status(403).end();
   state=await rpc('select',{pack_id:pack});
  }
  if(action==='buy'&&!owned.includes(pack)){
   const current=pending.get(pack);
   if(current?.status==='open')return res.json({url:current.url});
   const target=origin+'/?room='+code;
   const session=await stripe('',{mode:'payment','allowed_payment_method_types[0]':'card',
    'line_items[0][quantity]':'1','line_items[0][price_data][currency]':'sgd',
    'line_items[0][price_data][unit_amount]':'299','line_items[0][price_data][product_data][name]':catalog[pack]+' prompt pack',
    'metadata[wallet]':wallet_hash,'metadata[pack]':pack,success_url:target+'&packs=1',cancel_url:target+'&packs=1'},
    hash([wallet_hash,pack,current?.id||'first'].join(':')));
   state=await rpc('pending',{pack_id:pack,checkout:session.id,previous:current?.id||null});
   if(!state.receipts.some(r=>r.pack===pack&&r.session===session.id))return res.status(409).json({error:'Reopen the pack shop to continue.'});
   return res.json({url:session.url});
  }
  return res.json({owned,selected:state.selected});
 }catch{return res.status(503).json({error:'Could not update the pack. Reopen packs to retry.'})}
}
