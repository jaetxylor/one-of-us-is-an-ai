begin;
create table game.pack_receipts (
 wallet text not null check(length(wallet)=64),
 pack text not null check(pack in ('singapore','coder','office')),
 session_id text unique not null, paid boolean not null default false,
 primary key(wallet,pack)
);
alter table game.pack_receipts enable row level security;
alter table game.rooms add column pack text;
create table game.pack_prompts(pack text not null, prompt text primary key);
alter table game.pack_prompts enable row level security;
insert into game.pack_prompts values
('singapore','Someone has choped a hawker centre table with something stranger than tissues. What is it?'),
('singapore','The MRT doors open at a secret station. What does the announcement say?'),
('singapore','Pitch a new ERP gantry that charges people for something other than driving.'),
('singapore','What would a mynah bird complain about in the HDB residents’ group chat?'),
('singapore','The kaya toast set now comes with a third egg. What is the catch?'),
('singapore','You are the Merlion for one shift. What is your first request to HR?'),
('coder','Your rubber duck has resigned as debugging partner. What did its exit interview say?'),
('coder','Name a variable that would make the reviewer book an emergency meeting.'),
('coder','The build only passes on Uncle Ben’s laptop. What does the deployment guide say?'),
('coder','What is the worst thing autocomplete could finish during a live demo?'),
('coder','You fixed a bug by apologising to the server. Write the commit message.'),
('coder','What is the one error message a smart fridge should never show?'),
('office','The meeting room is fully booked by the office plant. What is on its agenda?'),
('office','Write the out-of-office reply you wish you could send.'),
('office','The printer has requested a pay rise. What achievement does it cite?'),
('office','You accidentally share your lunch order in the board deck. How do you pitch it?'),
('office','What is the worst possible name for a mandatory Friday fun session?'),
('office','The CEO asks for one slide on why the pantry kettle is missing. What is the title?');
create function game.use_pack_prompt() returns trigger language plpgsql set search_path='' as $$
begin
 if old.phase='lobby' and new.phase='write' and new.pack is not null then
   select p.prompt into strict new.prompt from game.pack_prompts p where p.pack=new.pack order by random() limit 1;
 end if;
 return new;
end $$;
create trigger use_pack_prompt before update of phase on game.rooms for each row execute function game.use_pack_prompt();

create function public.pack_wallet(op text, wallet_hash text, pack_id text default null, checkout text default null, previous text default null, room_code text default null, actor uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r game.rooms;
begin
 if wallet_hash is null or length(wallet_hash)<>64 then raise exception 'Invalid wallet'; end if;
 if op='pending' then
   insert into game.pack_receipts(wallet,pack,session_id) values(wallet_hash,pack_id,checkout)
   on conflict(wallet,pack) do update set session_id=excluded.session_id
   where not game.pack_receipts.paid and game.pack_receipts.session_id=previous;
 elsif op='paid' then
   update game.pack_receipts set paid=true where wallet=wallet_hash and pack=pack_id and session_id=checkout;
 elsif op='select' then
   select * into r from game.rooms where code=room_code and host=actor for update;
   if not found or r.phase<>'lobby' then raise exception 'Host an open lobby to choose a pack'; end if;
   if pack_id is not null and not exists(select from game.pack_receipts where wallet=wallet_hash and pack=pack_id and paid) then raise exception 'Pack is locked'; end if;
   update game.rooms set pack=pack_id where id=r.id;
 elsif op<>'list' then raise exception 'Unknown operation';
 end if;
 return jsonb_build_object('receipts',coalesce((select jsonb_agg(jsonb_build_object('pack',pack,'session',session_id,'paid',paid)) from game.pack_receipts where wallet=wallet_hash),'[]'::jsonb),
 'selected',(select pack from game.rooms where code=room_code and host=actor));
end $$;
revoke all on function public.pack_wallet(text,text,text,text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.pack_wallet(text,text,text,text,text,text,uuid) to service_role;
commit;
