import {createClient} from '@supabase/supabase-js';

export default async function generate(req,res) {
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST') return res.status(405).end();
  const bearer=req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
  if(!bearer) return res.status(401).end();
  const code=req.body?.code;
  if(typeof code!=='string'||!/^[0-9A-F]{8}$/.test(code)) return res.status(400).end();
  const db=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{
    auth:{persistSession:false,autoRefreshToken:false}
  });
  const {data:{user},error}=await db.auth.getUser(bearer);
  if(error||!user) return res.status(401).end();
  const args={room_code:code,actor:user.id};
  const {data:claim,error:denied}=await db.rpc('game_generation',args);
  if(denied) return res.status(403).end();
  if(!claim.token) return res.status(204).end();
  let answer;
  try {
    const response=await fetch('https://api.openai.com/v1/responses',{
      method:'POST', signal:AbortSignal.timeout(25000),
      headers:{Authorization:'Bearer '+process.env.OPENAI_API_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({model:'gpt-6-luna',reasoning:{effort:'none'},store:false,max_output_tokens:64,
        instructions:'You are playing a family-friendly party game. Give one casual, funny answer under 140 characters. Use only the answer, without quotes, labels, or explaining the joke.',
        input:claim.prompt})
    });
    if(!response.ok) throw Error('Generation failed');
    const data=await response.json();
    answer=data.output?.flatMap(item=>item.content??[]).find(item=>item.type==='output_text')?.text?.trim();
    if(!answer) throw Error('Empty answer');
    answer=Array.from(answer).slice(0,140).join('').trim();
  } catch {
    await db.rpc('game_generation',{...args,token:claim.token,answer:null});
    return res.status(503).json({error:'The AI missed its cue. Try again.'});
  }
  const saved=await db.rpc('game_generation',{...args,token:claim.token,answer});
  return res.status(saved.error?503:204).end();
}
