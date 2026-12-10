begin;
create schema game;
revoke all on schema game from public, anon, authenticated;
create table public.game_rooms (
  id uuid primary key default gen_random_uuid(),
  version bigint not null default 0
);
create table game.rooms (
  id uuid primary key references public.game_rooms,
  code text unique not null,
  host uuid not null,
  request_id uuid not null, unique(host,request_id),
  phase text not null default 'lobby' check(phase in ('lobby','write','vote','reveal')),
  prompt text,
  lease uuid,
  lease_until timestamptz
);
create table game.players (
  room uuid references game.rooms, player uuid not null, alias text not null,
  primary key(room,player), unique(room,alias)
);
create table game.answers (
  id uuid primary key default gen_random_uuid(), room uuid not null references game.rooms,
  author uuid, body text not null check(char_length(body) between 1 and 140),
  foreign key(room,author) references game.players, unique nulls not distinct(room,author),
  unique(room,id)
);
create table game.votes (
  room uuid not null, voter uuid not null, pick uuid not null,
  primary key(room,voter), foreign key(room,voter) references game.players,
  foreign key(room,pick) references game.answers(room,id)
);
alter table public.game_rooms enable row level security;
alter table game.rooms enable row level security;
alter table game.players enable row level security;
alter table game.answers enable row level security;
alter table game.votes enable row level security;
revoke all on public.game_rooms from anon,authenticated;
grant select on public.game_rooms to authenticated;
create function game.member(r uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from game.players where room=r and player=auth.uid())
$$;
revoke all on function game.member(uuid) from public;
grant execute on function game.member(uuid) to authenticated;
create policy members_read on public.game_rooms for select to authenticated using(game.member(id));
alter publication supabase_realtime add table public.game_rooms;

create function public.play(action text, room_code text default '', input text default '') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); r game.rooms; rid uuid; n int; changed boolean:=false;
 options jsonb; result jsonb; mine text; chosen uuid;
begin
 if u is null then raise exception 'Sign in as a guest first'; end if;
 if action='create' then
   perform pg_advisory_xact_lock(hashtextextended(u::text,0));
   select * into r from game.rooms where host=u and request_id=input::uuid;
   if not found then
     insert into public.game_rooms default values returning id into rid;
     insert into game.rooms(id,code,host,request_id) values(rid,upper(left(replace(gen_random_uuid()::text,'-',''),8)),u,input::uuid) returning * into r;
   end if;
 else
   select * into r from game.rooms where code=upper(trim(room_code)) for update;
   if not found then raise exception 'Room code not found'; end if;
 end if;
 if action in ('create','join') and not game.member(r.id) then
   if r.phase<>'lobby' then raise exception 'This round has already started'; end if;
   select count(*) into n from game.players where room=r.id;
   if n>=20 then raise exception 'Room is full'; end if;
   insert into game.players values(r.id,u,(array['Sneaky','Sleepy','Disco','Spicy','Tiny','Chaotic'])[1+floor(random()*6)::int]||' '||
     (array['Otter','Toaster','Gecko','Waffle','Penguin','Mango'])[1+floor(random()*6)::int]||' '||(n+1));
   changed:=true;
 end if;
 if not game.member(r.id) then raise exception 'Join the room first'; end if;
 select count(*) into n from game.players where room=r.id;
 if action in ('start','reveal') and r.host<>u then raise exception 'Host control only'; end if;
 if action='start' and r.phase='lobby' then
   if n<2 then raise exception 'Invite at least one other player'; end if;
   update game.rooms set phase='write',prompt=(array['What would get you fired on day one at a haunted IKEA?',
   'Give a pigeon a terrible excuse for missing work.','What is the worst thing a lift could whisper between floors?'])[1+floor(random()*3)::int]
   where id=r.id; changed:=true;
 elsif action='answer' then
   select body into mine from game.answers where room=r.id and author=u;
   if mine is not null then
     if mine<>trim(input) then raise exception 'Answer already locked'; end if;
   else
     if r.phase<>'write' or coalesce(char_length(trim(input)),0) not between 1 and 140 then raise exception 'Write a 1–140 character answer during writing'; end if;
     insert into game.answers(room,author,body) values(r.id,u,trim(input)); changed:=true;
   end if;
 elsif action='vote' then
   select pick into chosen from game.votes where room=r.id and voter=u;
   if chosen is not null then
     if chosen is distinct from input::uuid then raise exception 'Vote already locked'; end if;
   else
     if r.phase<>'vote' then raise exception 'Voting is closed'; end if;
     insert into game.votes values(r.id,u,input::uuid); changed:=true;
   end if;
 elsif action='reveal' and r.phase<>'reveal' then
   if r.phase<>'vote' or (select count(*) from game.votes where room=r.id)<>n then raise exception 'Wait for everyone to vote'; end if;
   update game.rooms set phase='reveal' where id=r.id; changed:=true;
 elsif action not in ('create','join','read','start','reveal') then raise exception 'Unknown action';
 end if;
 if changed then
   update game.rooms set phase='vote' where id=r.id and phase='write' and
     (select count(*) from game.answers where room=r.id)=n+1;
   update public.game_rooms set version=version+1 where id=r.id;
 end if;
 select * into r from game.rooms where id=r.id;
 if r.phase in ('vote','reveal') then
   select jsonb_agg(jsonb_build_object('id',a.id,'body',a.body)||
     case when r.phase='reveal' then jsonb_build_object('ai',a.author is null,'votes',(select count(*) from game.votes where pick=a.id)) else '{}'::jsonb end order by a.id)
     into options from game.answers a where a.room=r.id;
 end if;
 return jsonb_build_object('id',r.id,'code',r.code,'host',r.host=u,'phase',r.phase,'prompt',r.prompt,
   'version',(select version from public.game_rooms where id=r.id),
   'alias',(select alias from game.players where room=r.id and player=u),
   'players',(select jsonb_agg(alias order by alias) from game.players where room=r.id),
   'answered',exists(select from game.answers where room=r.id and author=u),
   'written',(select count(author) from game.answers where room=r.id),
   'voted',exists(select from game.votes where room=r.id and voter=u),
   'ballots',(select count(*) from game.votes where room=r.id),'options',options);
end $$;
revoke all on function public.play(text,text,text) from public,anon;
grant execute on function public.play(text,text,text) to authenticated;

-- Only the trusted server can claim or settle generation. Expired workers cannot publish.
create function public.game_generation(room_code text, actor uuid, token uuid default null, answer text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r game.rooms; k uuid;
begin
 select * into r from game.rooms where code=room_code for update;
 if not found or r.host is distinct from actor then raise exception 'Host control only'; end if;
 if r.phase<>'write' or exists(select from game.answers where room=r.id and author is null) then return '{}'::jsonb; end if;
 if token is null then
   if r.lease_until>now() then return '{}'::jsonb; end if;
   k:=gen_random_uuid();
   update game.rooms set lease=k,lease_until=now()+interval '90 seconds' where id=r.id;
   return jsonb_build_object('token',k,'prompt',r.prompt);
 end if;
 if r.lease is distinct from token then return '{}'::jsonb; end if;
 if answer is not null then
   insert into game.answers(room,body) values(r.id,trim(answer));
   if (select count(*) from game.players where room=r.id)=(select count(author) from game.answers where room=r.id) then
     update game.rooms set phase='vote' where id=r.id;
   end if;
   update public.game_rooms set version=version+1 where id=r.id;
 end if;
 update game.rooms set lease=null,lease_until=null where id=r.id;
 return '{}'::jsonb;
end $$;
revoke all on function public.game_generation(text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.game_generation(text,uuid,uuid,text) to service_role;
commit;
