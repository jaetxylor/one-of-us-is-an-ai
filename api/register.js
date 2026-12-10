import {createClient} from '@supabase/supabase-js';

export default async function register(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).end();
 const {handle,password}=req.body||{};
 if(typeof handle!=='string'||!/^[a-z0-9_]{3,24}$/.test(handle)||typeof password!=='string'||password.length<10||password.length>128)
  return res.status(400).json({error:'Use a 3–24 character username and a password of at least 10 characters.'});
 const token=req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
 if(!token)return res.status(401).end();
 const db=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error}=await db.auth.getUser(token);
 if(error||!user?.is_anonymous||user.email)return res.status(403).end();
 // The address is an internal username identifier. No messages go to this domain.
 const saved=await db.auth.admin.updateUserById(user.id,{email:handle+'@players.invalid',email_confirm:true,password});
 if(saved.error)return res.status(409).json({error:'Could not register this username. Try a different one.'});
 return res.status(204).end();
}
