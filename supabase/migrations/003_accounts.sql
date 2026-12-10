begin;
create table game.saved_wallets (
 account_id uuid not null,
 wallet_hash text primary key check(length(wallet_hash)=64)
);
create index saved_wallets_by_account on game.saved_wallets(account_id);
alter table game.saved_wallets enable row level security;
create function public.account_libraries(account_id uuid, import_hash text default null)
returns setof text language plpgsql security definer set search_path='' as $$
begin
 if import_hash is not null and exists(select 1 from game.pack_receipts r where r.wallet=import_hash) then
   insert into game.saved_wallets values(account_id,import_hash) on conflict do nothing;
 end if;
 return query select w.wallet_hash from game.saved_wallets w where w.account_id=$1;
end $$;
revoke all on function public.account_libraries(uuid,text) from public,anon,authenticated;
grant execute on function public.account_libraries(uuid,text) to service_role;

alter function public.play(text,text,text) set schema game;
revoke all on function game.play(text,text,text) from authenticated;
create function public.play(action text,room_code text default '',input text default '') returns jsonb
language plpgsql security definer set search_path='' as $$
declare snapshot jsonb;
begin
 snapshot:=game.play(action,room_code,input);
 if snapshot->>'phase'='reveal' then
  return snapshot || jsonb_build_object('guessedRight',exists(
    select 1 from game.votes v join game.answers a on a.id=v.pick
    where v.room=(snapshot->>'id')::uuid and v.voter=auth.uid() and a.author is null));
 end if;
 return snapshot;
end $$;
revoke all on function public.play(text,text,text) from public,anon;
grant execute on function public.play(text,text,text) to authenticated;
commit;
