import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';

test('two guests complete one private round, including repeated actions', async () => {
 const db=new PGlite();
 try {
 await db.exec(`create role anon; create role authenticated; create role service_role;
 create schema auth; create function auth.uid() returns uuid language sql stable as
 $$ select current_setting('test.uid',true)::uuid $$; create publication supabase_realtime;`);
 await db.exec(await readFile(new URL('../supabase/migrations/001_round.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../supabase/migrations/002_packs.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../supabase/migrations/003_accounts.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../supabase/migrations/004_catalog.sql',import.meta.url),'utf8'));
 const counts=(await db.query('select pack,count(distinct prompt)::int as n from game.pack_prompts group by pack')).rows;
 assert.deepEqual(Object.fromEntries(counts.map(r=>[r.pack,r.n])),{classic:40,coder:25,office:25,singapore:25});
 const prompts=(await db.query("select prompt from game.pack_prompts where pack='coder'")).rows.map(r=>r.prompt);
 const host=randomUUID(),guest=randomUUID(),outside=randomUUID();
 const as=async(user,role='authenticated')=>{
   await db.exec('reset role');
   await db.query("select set_config('test.uid',$1,false)",[user]);
   await db.exec('set role '+role);
 };
 let code=''; const request=randomUUID();
 const act=async(action,input='')=>(await db.query('select public.play($1,$2,$3) as state',[action,code,action==='create'?request:input])).rows[0].state;
 await as(host); const room=await act('create');code=room.code;
 assert.equal((await act('create')).id,room.id);
 await as(guest);await act('join'); await assert.rejects(act('start'));
 await as(outside);await assert.rejects(act('read'));
 assert.equal((await db.query('select * from public.game_rooms')).rows.length,0);
 const receipt=(op,actor=host,checkout=null)=>db.query('select public.pack_wallet($1,$2,$3,$4,null,$5,$6) as wallet',[op,'a'.repeat(64),'coder',checkout,code,actor]);
 await assert.rejects(receipt('paid',outside,'test_session'));
 await as(host,'service_role');
 await receipt('pending',host,'test_session');
 await assert.rejects(receipt('select'));
 const linked=async(id)=>(await db.query('select * from public.account_libraries($1,$2)',[id,'a'.repeat(64)])).rows;
 assert.equal((await linked(host)).length,1);assert.equal((await linked(guest)).length,0);
 await receipt('paid',host,'test_session');await receipt('paid',host,'test_session');
 await assert.rejects(receipt('select',guest));
 await receipt('select');
 await as(host);assert.ok(prompts.includes((await act('start')).prompt));await act('answer','I ate the receipt.');await act('answer','I ate the receipt.');
 await as(guest);await act('answer','It was the pigeon.');await assert.rejects(act('answer','Second answer'));
 await assert.rejects(db.query('select * from game.answers'));
 const generate=async(token=null,body=null)=>(await db.query('select public.game_generation($1,$2,$3,$4) as result',[code,host,token,body])).rows[0].result;
 await assert.rejects(generate());await as(host,'service_role');
 const claim=await generate();assert.ok(claim.token);assert.deepEqual(await generate(),{});
 await generate(claim.token,'My toaster called in sick.');await generate(claim.token,'Duplicate');
 await as(host);const ballot=await act('read');assert.equal(ballot.options.length,3);
 assert.ok(ballot.options.every(x=>Object.keys(x).sort().join()==='body,id'));
 const pick=ballot.options[0].id;await act('vote',pick);await act('vote',pick);await assert.rejects(act('reveal'));
 await as(guest);await act('vote',pick);await assert.rejects(act('reveal'));
 await as(host);const result=await act('reveal');
 assert.equal(result.guessedRight,result.options.find(x=>x.id===pick).ai);assert.equal('guessedRight' in ballot,false);
 assert.equal(result.options.filter(x=>x.ai).length,1);
 assert.equal(result.options.find(x=>x.id===pick).votes,2);
 await as(guest);assert.deepEqual((await act('read')).options,result.options);
 } finally { await db.close(); }
});
