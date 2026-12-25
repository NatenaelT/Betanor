-- NOREN and CRM communication foundations. All additions are additive; existing
-- conversation and message rows remain intact.

alter table public.chat_conversations
  drop constraint if exists chat_conversations_type_check;
alter table public.chat_conversations
  drop constraint if exists chat_conversations_conversation_type_check;
alter table public.chat_conversations
  add constraint chat_conversations_type_check
  check (conversation_type in ('customer_support','staff_group','staff_direct','telegram_group','staff_channel'));

alter table public.chat_conversation_participants
  add column if not exists member_role text not null default 'member'
    check (member_role in ('owner','admin','member')),
  add column if not exists can_send_messages boolean not null default true,
  add column if not exists can_add_members boolean not null default false,
  add column if not exists can_pin_messages boolean not null default false,
  add column if not exists can_manage_info boolean not null default false;
alter table public.chat_messages add column if not exists reply_to_message_id uuid references public.chat_messages(id) on delete set null;
alter table public.chat_messages add column if not exists poll_vote_revision integer not null default 0;
alter table public.chat_messages add column if not exists reaction_revision integer not null default 0;
create index if not exists chat_messages_reply_to_idx on public.chat_messages(reply_to_message_id) where reply_to_message_id is not null;

create table if not exists public.chat_channels (
  conversation_id uuid primary key references public.chat_conversations(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (length(trim(name)) between 2 and 120),
  description text not null default '' check (length(description) <= 2000),
  posting_mode text not null default 'admins_only' check (posting_mode in ('admins_only','members')),
  allow_comments boolean not null default false,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists chat_channels_workspace_name_idx on public.chat_channels(workspace_id,name);
alter table public.chat_channels enable row level security;
revoke all on public.chat_channels from anon, authenticated;
grant select on public.chat_channels to authenticated;

create or replace function private.chat_profile_can_access_internal_conversation(
  profile_input uuid, conversation_id_input uuid
) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.chat_conversations conversation
    join public.profiles actor on actor.id = profile_input
    where conversation.id = conversation_id_input
      and conversation.conversation_type in ('staff_direct','staff_group','staff_channel')
      and conversation.deleted_at is null
      and actor.is_active and actor.account_type = 'staff'
      and actor.workspace_id = conversation.workspace_id
      and private.telegram_user_has_permission(profile_input,'chat.internal.read',conversation.workspace_id)
      and private.chat_is_conversation_participant(conversation.id,profile_input)
  ) or exists (
    select 1
    from public.chat_conversations conversation
    join public.profiles actor on actor.id = profile_input
    where conversation.id = conversation_id_input
      and conversation.conversation_type = 'telegram_group'
      and conversation.deleted_at is null
      and actor.is_active and actor.account_type = 'staff'
      and actor.workspace_id = conversation.workspace_id
      and private.telegram_user_has_permission(profile_input,'chat.internal.read',conversation.workspace_id)
  );
$$;
revoke all on function private.chat_profile_can_access_internal_conversation(uuid,uuid) from public,anon,authenticated;

create or replace function private.chat_can_access_internal_conversation(conversation_id_input uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select private.chat_profile_can_access_internal_conversation((select auth.uid()),conversation_id_input); $$;
revoke all on function private.chat_can_access_internal_conversation(uuid) from public,anon;
grant execute on function private.chat_can_access_internal_conversation(uuid) to authenticated;
create policy chat_channels_member_read on public.chat_channels for select to authenticated
  using(private.chat_can_access_internal_conversation(conversation_id));

create or replace function private.chat_can_access_group(conversation_id_input uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.chat_conversations conversation
    where conversation.id=conversation_id_input and conversation.conversation_type='staff_group'
      and private.chat_can_access_internal_conversation(conversation_id_input)
  );
$$;
revoke all on function private.chat_can_access_group(uuid) from public,anon;
grant execute on function private.chat_can_access_group(uuid) to authenticated;

create or replace function private.chat_group_can_manage(conversation_id_input uuid,profile_input uuid)
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.chat_conversations conversation
  join public.chat_conversation_participants participant on participant.conversation_id=conversation.id
  where conversation.id=conversation_id_input and conversation.conversation_type in ('staff_group','staff_channel')
    and participant.profile_id=profile_input and participant.member_role in ('owner','admin')
    and private.chat_profile_can_access_internal_conversation(profile_input,conversation.id)); $$;
revoke all on function private.chat_group_can_manage(uuid,uuid) from public,anon,authenticated;

create or replace function private.chat_group_can_add_members(conversation_id_input uuid,profile_input uuid)
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.chat_conversations conversation
  join public.chat_conversation_participants participant on participant.conversation_id=conversation.id
  where conversation.id=conversation_id_input and conversation.conversation_type in ('staff_group','staff_channel')
    and participant.profile_id=profile_input and (participant.member_role in ('owner','admin') or participant.can_add_members)
    and private.chat_profile_can_access_internal_conversation(profile_input,conversation.id)); $$;
revoke all on function private.chat_group_can_add_members(uuid,uuid) from public,anon,authenticated;

create or replace function private.chat_mark_group_creator()
returns trigger language plpgsql security definer set search_path=''
as $$ begin
  if new.profile_id=new.added_by and exists(select 1 from public.chat_conversations conversation
    where conversation.id=new.conversation_id and conversation.conversation_type in ('staff_group','staff_channel')) then
    new.member_role := 'owner'; new.can_send_messages := true; new.can_add_members := true; new.can_pin_messages := true; new.can_manage_info := true;
  end if;
  return new;
end $$;
revoke all on function private.chat_mark_group_creator() from public,anon,authenticated;
drop trigger if exists chat_mark_group_creator on public.chat_conversation_participants;
create trigger chat_mark_group_creator before insert on public.chat_conversation_participants
  for each row execute function private.chat_mark_group_creator();
update public.chat_conversation_participants participant
set member_role='owner',can_add_members=true,can_pin_messages=true,can_manage_info=true
from public.chat_conversations conversation
where conversation.id=participant.conversation_id and conversation.conversation_type in ('staff_group','staff_channel')
  and participant.profile_id=participant.added_by and participant.member_role='member';

create or replace function public.chat_group_add_member(conversation_id_input uuid,profile_id_input uuid)
returns boolean language plpgsql security definer set search_path=''
as $$ declare actor_id uuid := (select auth.uid()); conversation public.chat_conversations%rowtype; target public.profiles%rowtype; begin
  select * into conversation from public.chat_conversations where id=conversation_id_input;
  if actor_id is null or conversation.id is null or not private.chat_group_can_add_members(conversation.id,actor_id) then raise exception 'Group member access is required.' using errcode='42501'; end if;
  select * into target from public.profiles where id=profile_id_input and workspace_id=conversation.workspace_id and is_active and account_type='staff';
  if target.id is null or not private.telegram_user_has_permission(target.id,'chat.internal.read',conversation.workspace_id) then raise exception 'Choose an active employee with Noren access.' using errcode='22023'; end if;
  insert into public.chat_conversation_participants(conversation_id,profile_id,added_by) values(conversation.id,target.id,actor_id) on conflict(conversation_id,profile_id) do nothing;
  return found;
end $$;
revoke all on function public.chat_group_add_member(uuid,uuid) from public,anon;
grant execute on function public.chat_group_add_member(uuid,uuid) to authenticated;

create or replace function public.chat_group_remove_member(conversation_id_input uuid,profile_id_input uuid)
returns boolean language plpgsql security definer set search_path=''
as $$ declare actor_id uuid := (select auth.uid()); target_role text; changed integer; begin
  if actor_id is null or not private.chat_group_can_manage(conversation_id_input,actor_id) then raise exception 'Group administration access is required.' using errcode='42501'; end if;
  select participant.member_role into target_role from public.chat_conversation_participants participant
    where participant.conversation_id=conversation_id_input and participant.profile_id=profile_id_input for update;
  if target_role is null or target_role='owner' or (profile_id_input=actor_id and target_role='admin') then raise exception 'The owner cannot be removed. Transfer ownership first.' using errcode='22023'; end if;
  delete from public.chat_conversation_participants where conversation_id=conversation_id_input and profile_id=profile_id_input;
  get diagnostics changed=row_count;
  return changed=1;
end $$;
revoke all on function public.chat_group_remove_member(uuid,uuid) from public,anon;
grant execute on function public.chat_group_remove_member(uuid,uuid) to authenticated;

create or replace function public.chat_group_transfer_ownership(conversation_id_input uuid,new_owner_profile_id_input uuid)
returns boolean language plpgsql security definer set search_path=''
as $$ declare actor_id uuid := (select auth.uid()); old_owner uuid; begin
  if actor_id is null or not exists(select 1 from public.chat_conversation_participants participant
    where participant.conversation_id=conversation_id_input and participant.profile_id=actor_id and participant.member_role='owner')
    or not private.chat_profile_can_access_internal_conversation(actor_id,conversation_id_input) then
    raise exception 'Only the current group owner can transfer ownership.' using errcode='42501';
  end if;
  select participant.profile_id into old_owner from public.chat_conversation_participants participant
    where participant.conversation_id=conversation_id_input and participant.member_role='owner' for update;
  if old_owner is null or not exists(select 1 from public.chat_conversation_participants participant where participant.conversation_id=conversation_id_input and participant.profile_id=new_owner_profile_id_input) then
    raise exception 'Choose an existing group member.' using errcode='22023';
  end if;
  update public.chat_conversation_participants set member_role=case when profile_id=new_owner_profile_id_input then 'owner' else 'admin' end,
    can_send_messages=true,can_add_members=true,can_pin_messages=true,can_manage_info=true
    where conversation_id=conversation_id_input and (profile_id=old_owner or profile_id=new_owner_profile_id_input);
  return true;
end $$;
revoke all on function public.chat_group_transfer_ownership(uuid,uuid) from public,anon;
grant execute on function public.chat_group_transfer_ownership(uuid,uuid) to authenticated;

create or replace function public.chat_group_leave(conversation_id_input uuid)
returns boolean language plpgsql security definer set search_path=''
as $$ declare actor_id uuid := (select auth.uid()); actor_role text; changed integer; begin
  if actor_id is null or not private.chat_profile_can_access_internal_conversation(actor_id,conversation_id_input) then
    raise exception 'Group membership is required.' using errcode='42501';
  end if;
  select participant.member_role into actor_role from public.chat_conversation_participants participant
    join public.chat_conversations conversation on conversation.id=participant.conversation_id
    where participant.conversation_id=conversation_id_input and participant.profile_id=actor_id
      and conversation.conversation_type in ('staff_group','staff_channel') for update;
  if actor_role is null then raise exception 'Group membership is required.' using errcode='42501'; end if;
  if actor_role='owner' then raise exception 'Transfer ownership before leaving this group.' using errcode='22023'; end if;
  delete from public.chat_conversation_participants where conversation_id=conversation_id_input and profile_id=actor_id;
  get diagnostics changed=row_count;
  return changed=1;
end $$;
revoke all on function public.chat_group_leave(uuid) from public,anon;
grant execute on function public.chat_group_leave(uuid) to authenticated;

create or replace function public.chat_list_group_members(conversation_id_input uuid)
returns table(profile_id uuid,display_name text,job_title text,department_name text,avatar_path text,member_role text,
  can_send_messages boolean,can_add_members boolean,can_pin_messages boolean,can_manage_info boolean,viewer_can_manage boolean,viewer_can_add boolean)
language sql stable security definer set search_path=''
as $$
  select profile.id,coalesce(nullif(trim(profile.full_name),''),'Betanor colleague'),coalesce(position.title,profile.job_title),department.name,
    profile.avatar_path,participant.member_role,participant.can_send_messages,participant.can_add_members,
    participant.can_pin_messages,participant.can_manage_info,private.chat_group_can_manage(conversation_id_input,(select auth.uid())),
    private.chat_group_can_add_members(conversation_id_input,(select auth.uid()))
  from public.chat_conversations conversation
  join public.chat_conversation_participants participant on participant.conversation_id=conversation.id
  join public.profiles profile on profile.id=participant.profile_id and profile.is_active
  left join lateral (select employee_row.department_id,employee_row.position_id from public.employees employee_row
    where employee_row.profile_id=profile.id and employee_row.workspace_id=conversation.workspace_id and employee_row.employment_status='active'
    order by employee_row.updated_at desc limit 1) employee on true
  left join public.departments department on department.id=employee.department_id
  left join public.positions position on position.id=employee.position_id
  where conversation.id=conversation_id_input and conversation.conversation_type in ('staff_group','staff_channel')
    and private.chat_can_access_internal_conversation(conversation.id)
  order by case participant.member_role when 'owner' then 0 when 'admin' then 1 else 2 end,profile.full_name;
$$;
revoke all on function public.chat_list_group_members(uuid) from public,anon;
grant execute on function public.chat_list_group_members(uuid) to authenticated;

create or replace function public.chat_group_set_member_permissions(conversation_id_input uuid,profile_id_input uuid,
  can_send_input boolean,can_add_input boolean,can_pin_input boolean,can_manage_info_input boolean)
returns boolean language plpgsql security definer set search_path=''
as $$ declare changed integer; begin
  if (select auth.uid()) is null or not private.chat_group_can_manage(conversation_id_input,(select auth.uid())) then raise exception 'Group administration access is required.' using errcode='42501'; end if;
  update public.chat_conversation_participants set can_send_messages=can_send_input,can_add_members=can_add_input,
    can_pin_messages=can_pin_input,can_manage_info=can_manage_info_input
  where conversation_id=conversation_id_input and profile_id=profile_id_input and member_role<>'owner';
  get diagnostics changed=row_count;
  return changed=1;
end $$;
revoke all on function public.chat_group_set_member_permissions(uuid,uuid,boolean,boolean,boolean,boolean) from public,anon;
grant execute on function public.chat_group_set_member_permissions(uuid,uuid,boolean,boolean,boolean,boolean) to authenticated;

drop policy if exists "chat agents read conversations" on public.chat_conversations;
drop policy if exists "staff participants read direct conversations" on public.chat_conversations;
drop policy if exists "staff read configured telegram group conversation" on public.chat_conversations;
create policy noren_staff_read_conversations on public.chat_conversations
  for select to authenticated using (private.chat_can_access_internal_conversation(id));
create policy crm_staff_read_customer_conversations on public.chat_conversations
  for select to authenticated using (
    conversation_type='customer_support' and private.has_permission('chat.manage',workspace_id)
  );

drop policy if exists "chat agents read messages" on public.chat_messages;
drop policy if exists "staff read mirrored telegram group messages" on public.chat_messages;
create policy noren_staff_read_messages on public.chat_messages
  for select to authenticated using (
    exists(select 1 from public.chat_conversations conversation
      where conversation.id=chat_messages.conversation_id
        and private.chat_can_access_internal_conversation(conversation.id))
  );
create policy crm_staff_read_customer_messages on public.chat_messages
  for select to authenticated using (
    is_internal=false and exists(select 1 from public.chat_conversations conversation
      where conversation.id=chat_messages.conversation_id and conversation.conversation_type='customer_support'
        and private.has_permission('chat.manage',conversation.workspace_id))
  );

-- Pin access follows the same participant boundary as the conversation itself.
-- A workspace chat manager must not gain visibility into unrelated direct chats.
drop policy if exists "chat staff pin activities" on public.chat_message_pins;
drop policy if exists "chat staff read pinned activities" on public.chat_message_pins;
drop policy if exists "chat staff unpin activities" on public.chat_message_pins;
create policy noren_read_pins_for_participants on public.chat_message_pins
  for select to authenticated using(private.chat_can_access_internal_conversation(conversation_id));
create policy noren_pin_for_participants on public.chat_message_pins
  for insert to authenticated with check (
    pinned_by=(select auth.uid())
    and private.chat_can_access_internal_conversation(conversation_id)
  );
create policy noren_unpin_for_participants on public.chat_message_pins
  for delete to authenticated using(private.chat_can_access_internal_conversation(conversation_id));

create or replace function private.chat_presence_topic_authorized(topic_input text)
returns boolean language plpgsql stable security definer set search_path=''
as $$ declare conversation_id_value uuid; begin
  if topic_input !~ '^betanor-chat-presence-[0-9a-fA-F-]{36}$' then return false; end if;
  conversation_id_value:=substring(topic_input from '^betanor-chat-presence-([0-9a-fA-F-]{36})$')::uuid;
  return exists(select 1 from public.chat_conversations conversation
    where conversation.id=conversation_id_value and conversation.deleted_at is null
      and (private.chat_can_access_internal_conversation(conversation.id)
        or (conversation.conversation_type='customer_support' and (
          private.has_permission('chat.manage',conversation.workspace_id)
          or (conversation.customer_id is not null and private.customer_portal_has_access(conversation.customer_id))
        ))));
end $$;
revoke all on function private.chat_presence_topic_authorized(text) from public,anon;
grant execute on function private.chat_presence_topic_authorized(text) to authenticated;
drop policy if exists betanor_chat_presence_receive on realtime.messages;
create policy betanor_chat_presence_receive on realtime.messages for select to authenticated
  using(extension='presence' and private.chat_presence_topic_authorized((select realtime.topic())));
drop policy if exists betanor_chat_presence_publish on realtime.messages;
create policy betanor_chat_presence_publish on realtime.messages for insert to authenticated
  with check(extension='presence' and private.chat_presence_topic_authorized((select realtime.topic())));

drop policy if exists "chat agents send messages" on public.chat_messages;
create policy staff_send_internal_chat_messages on public.chat_messages
  for insert to authenticated with check (
    sender_kind='agent' and is_internal=true and sender_profile_id=(select auth.uid())
    and private.chat_can_access_internal_conversation(conversation_id)
    and (reply_to_message_id is null or exists(select 1 from public.chat_messages parent
      where parent.id=reply_to_message_id and parent.conversation_id=conversation_id))
    and exists(select 1 from public.chat_conversations conversation
      where conversation.id=conversation_id and conversation.deleted_at is null and conversation.archived_at is null
        and (conversation.conversation_type<>'telegram_group' or private.has_permission('chat.manage',conversation.workspace_id))
        and (conversation.conversation_type not in ('staff_group','staff_channel') or exists(
          select 1 from public.chat_conversation_participants participant
          where participant.conversation_id=conversation.id and participant.profile_id=(select auth.uid())
            and participant.can_send_messages and (conversation.conversation_type<>'staff_channel' or participant.member_role in ('owner','admin') or exists(
              select 1 from public.chat_channels channel where channel.conversation_id=conversation.id and channel.posting_mode='members'
            ))
        )))
  );

create table if not exists public.chat_message_reactions (
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check(length(emoji) between 1 and 32),
  created_at timestamptz not null default now(),
  primary key(message_id,profile_id,emoji)
);
create index if not exists chat_message_reactions_message_idx on public.chat_message_reactions(message_id,created_at);
alter table public.chat_message_reactions enable row level security;
revoke all on public.chat_message_reactions from anon,authenticated;
grant select on public.chat_message_reactions to authenticated;
create policy chat_message_reactions_member_read on public.chat_message_reactions for select to authenticated
  using(exists(select 1 from public.chat_messages message where message.id=message_id and private.chat_can_access_internal_conversation(message.conversation_id)));

create or replace function public.chat_toggle_message_reaction(message_id_input uuid,emoji_input text)
returns boolean language plpgsql security definer set search_path=''
as $$ declare actor_id uuid := (select auth.uid()); conversation_id_value uuid; removed boolean := false; affected integer := 0; begin
  if length(trim(coalesce(emoji_input,''))) not between 1 and 32 then raise exception 'Choose a valid reaction.' using errcode='22023'; end if;
  select message.conversation_id into conversation_id_value from public.chat_messages message
    where message.id=message_id_input and message.deleted_at is null;
  if actor_id is null or conversation_id_value is null or not private.chat_can_access_internal_conversation(conversation_id_value) then
    raise exception 'Chat access is required.' using errcode='42501';
  end if;
  delete from public.chat_message_reactions where message_id=message_id_input and profile_id=actor_id and emoji=emoji_input;
  get diagnostics affected=row_count;
  removed := affected=1;
  if not removed then insert into public.chat_message_reactions(message_id,profile_id,emoji) values(message_id_input,actor_id,emoji_input); end if;
  update public.chat_messages set reaction_revision=reaction_revision+1 where id=message_id_input;
  return not removed;
end $$;
revoke all on function public.chat_toggle_message_reaction(uuid,text) from public,anon;
grant execute on function public.chat_toggle_message_reaction(uuid,text) to authenticated;

create or replace function private.chat_message_actor_can_change(p_message public.chat_messages)
returns boolean language sql stable security definer set search_path=''
as $$
  select p_message.sender_profile_id=(select auth.uid()) and p_message.deleted_at is null
    and exists(select 1 from public.profiles actor where actor.id=(select auth.uid()) and actor.is_active)
    and exists(select 1 from public.chat_conversations conversation where conversation.id=p_message.conversation_id
      and conversation.deleted_at is null and (
        (p_message.is_internal and private.chat_can_access_internal_conversation(conversation.id))
        or (not p_message.is_internal and conversation.conversation_type='customer_support'
          and private.has_permission('chat.manage',conversation.workspace_id))
        or (p_message.sender_kind='customer' and conversation.customer_id is not null
          and private.customer_portal_has_access(conversation.customer_id))
      ));
$$;
revoke all on function private.chat_message_actor_can_change(public.chat_messages) from public,anon;
grant execute on function private.chat_message_actor_can_change(public.chat_messages) to authenticated;

create table if not exists public.chat_presence_preferences (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  availability_status text not null default 'online' check(availability_status in ('online','away','busy','dnd','invisible')),
  show_presence boolean not null default true,
  show_last_seen boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.chat_presence_preferences enable row level security;
revoke all on public.chat_presence_preferences from anon,authenticated;
grant select,insert,update on public.chat_presence_preferences to authenticated;
create policy chat_presence_preferences_own on public.chat_presence_preferences for all to authenticated
  using(profile_id=(select auth.uid())) with check(profile_id=(select auth.uid()));

create or replace function public.chat_set_presence(status_input text,show_presence_input boolean default true,show_last_seen_input boolean default true)
returns void language plpgsql security definer set search_path=''
as $$ declare actor_id uuid := (select auth.uid()); workspace_value uuid; begin
  select profile.workspace_id into workspace_value from public.profiles profile where profile.id=actor_id and profile.is_active and profile.account_type='staff';
  if workspace_value is null or not private.telegram_user_has_permission(actor_id,'chat.internal.read',workspace_value) then raise exception 'Noren access is required.' using errcode='42501'; end if;
  if status_input not in ('online','away','busy','dnd','invisible') then raise exception 'Choose a valid availability status.' using errcode='22023'; end if;
  insert into public.chat_presence_preferences(profile_id,workspace_id,availability_status,show_presence,show_last_seen)
    values(actor_id,workspace_value,status_input,coalesce(show_presence_input,true),coalesce(show_last_seen_input,true))
  on conflict(profile_id) do update set availability_status=excluded.availability_status,show_presence=excluded.show_presence,
    show_last_seen=excluded.show_last_seen,updated_at=now();
end $$;
revoke all on function public.chat_set_presence(text,boolean,boolean) from public,anon;
grant execute on function public.chat_set_presence(text,boolean,boolean) to authenticated;

drop function if exists public.list_chat_staff_roster();
create function public.list_chat_staff_roster()
returns table(profile_id uuid,display_name text,job_title text,employee_number text,department_name text,position_title text,avatar_path text,availability_status text,last_seen_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$ declare workspace_value uuid; actor_id uuid := (select auth.uid()); begin
  select profile.workspace_id into workspace_value from public.profiles profile
    where profile.id=actor_id and profile.is_active and profile.account_type='staff';
  if workspace_value is null or not private.telegram_user_has_permission(actor_id,'chat.internal.read',workspace_value) then
    raise exception 'Noren access is required to view staff directory.' using errcode='42501';
  end if;
  return query
  select profile.id,coalesce(nullif(trim(profile.full_name),''),'Betanor colleague'),profile.job_title,employee.employee_number,
    department.name,position.title,profile.avatar_path,
    case when presence_pref.show_presence is false or presence_pref.availability_status='invisible' then 'offline'
      when presence.last_seen_at is null or presence.last_seen_at<now()-interval '2 minutes' then 'offline'
      else coalesce(presence_pref.availability_status,'online') end,
    case when presence_pref.show_presence is false or presence_pref.show_last_seen is false or presence_pref.availability_status='invisible' then null
      else presence.last_seen_at end
  from public.profiles profile
  join public.user_roles user_role on user_role.user_id=profile.id
  join public.roles role on role.id=user_role.role_id and role.role_type='staff'
  left join lateral (select employee_row.* from public.employees employee_row
    where employee_row.profile_id=profile.id and employee_row.workspace_id=workspace_value and employee_row.employment_status='active'
    order by employee_row.updated_at desc limit 1) employee on true
  left join public.departments department on department.id=employee.department_id and department.workspace_id=workspace_value
  left join public.positions position on position.id=employee.position_id and position.workspace_id=workspace_value
  left join public.chat_staff_presence presence on presence.profile_id=profile.id and presence.workspace_id=workspace_value
  left join public.chat_presence_preferences presence_pref on presence_pref.profile_id=profile.id and presence_pref.workspace_id=workspace_value
  where profile.workspace_id=workspace_value and profile.is_active and profile.account_type='staff'
    and private.telegram_user_has_permission(profile.id,'chat.internal.read',workspace_value)
  group by profile.id,profile.full_name,profile.job_title,employee.employee_number,department.name,position.title,profile.avatar_path,
    presence_pref.show_presence,presence_pref.availability_status,presence_pref.show_last_seen,presence.last_seen_at
  order by (case when presence.last_seen_at>=now()-interval '2 minutes' and coalesce(presence_pref.show_presence,true)
      and coalesce(presence_pref.availability_status,'online')<>'invisible' then 0 else 1 end),coalesce(nullif(trim(profile.full_name),''),'Betanor colleague');
end $$;
revoke all on function public.list_chat_staff_roster() from public,anon;
grant execute on function public.list_chat_staff_roster() to authenticated;
create policy crm_staff_send_customer_messages on public.chat_messages
  for insert to authenticated with check (
    sender_kind='agent' and sender_profile_id=(select auth.uid()) and is_internal=false
    and exists(select 1 from public.chat_conversations conversation
      where conversation.id=conversation_id and conversation.conversation_type='customer_support'
        and conversation.deleted_at is null and private.has_permission('chat.manage',conversation.workspace_id))
  );

drop policy if exists chat_attachment_upload_admin on storage.objects;
drop policy if exists chat_attachment_read_authorized on storage.objects;
create policy chat_attachment_upload_authorized on storage.objects for insert to authenticated with check (
  bucket_id='betanor-chat-attachments' and exists(
    select 1 from public.chat_conversations conversation
    where conversation.id=case when (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$' then ((storage.foldername(name))[1])::uuid else null end
      and conversation.deleted_at is null and (
        private.chat_can_access_internal_conversation(conversation.id)
        or (conversation.conversation_type='customer_support' and private.has_permission('chat.manage',conversation.workspace_id))
        or (conversation.customer_id is not null and private.customer_portal_has_access(conversation.customer_id)
          and (conversation.support_ticket_id is null or private.has_permission('customer.support.respond',conversation.workspace_id)))
      )
  )
);
create policy chat_attachment_read_authorized on storage.objects for select to authenticated using (
  bucket_id='betanor-chat-attachments' and exists(
    select 1 from public.chat_messages message join public.chat_conversations conversation on conversation.id=message.conversation_id
    where message.attachment_path=storage.objects.name and (
      private.chat_can_access_internal_conversation(conversation.id)
      or (conversation.conversation_type='customer_support' and private.has_permission('chat.manage',conversation.workspace_id))
      or (conversation.deleted_at is null and conversation.customer_id is not null
        and private.customer_portal_has_access(conversation.customer_id)
        and (conversation.support_ticket_id is null or private.has_permission('customer.support.read',conversation.workspace_id)))
    )
  )
);

create table if not exists public.chat_conversation_user_settings (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid not null references public.chat_conversations(id) on delete cascade,
  is_pinned boolean not null default false,
  is_muted boolean not null default false,
  is_favorite boolean not null default false,
  marked_unread_at timestamptz,
  notification_mode text not null default 'all' check (notification_mode in ('all','mentions','none')),
  updated_at timestamptz not null default now(),
  primary key(profile_id,conversation_id)
);
create index if not exists chat_conversation_user_settings_pinned_idx
  on public.chat_conversation_user_settings(profile_id,is_pinned,updated_at desc);
alter table public.chat_conversation_user_settings enable row level security;
revoke all on public.chat_conversation_user_settings from anon,authenticated;
grant select,insert,update,delete on public.chat_conversation_user_settings to authenticated;
create policy chat_user_settings_own on public.chat_conversation_user_settings for all to authenticated
  using(profile_id=(select auth.uid()) and private.chat_can_access_internal_conversation(conversation_id))
  with check(profile_id=(select auth.uid()) and private.chat_can_access_internal_conversation(conversation_id));

create table if not exists public.chat_user_folders (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check(length(trim(name)) between 1 and 48),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(profile_id,workspace_id,name)
);
create table if not exists public.chat_user_folder_items (
  folder_id uuid not null references public.chat_user_folders(id) on delete cascade,
  conversation_id uuid not null references public.chat_conversations(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(folder_id,conversation_id)
);
create index if not exists chat_user_folders_owner_order_idx on public.chat_user_folders(profile_id,sort_order,name);
alter table public.chat_user_folders enable row level security;
alter table public.chat_user_folder_items enable row level security;
revoke all on public.chat_user_folders,public.chat_user_folder_items from anon,authenticated;
grant select,insert,update,delete on public.chat_user_folders,public.chat_user_folder_items to authenticated;
create policy chat_user_folders_own on public.chat_user_folders for all to authenticated
  using(profile_id=(select auth.uid()) and workspace_id=(select p.workspace_id from public.profiles p where p.id=(select auth.uid())))
  with check(profile_id=(select auth.uid()) and workspace_id=(select p.workspace_id from public.profiles p where p.id=(select auth.uid())));
create policy chat_user_folder_items_own on public.chat_user_folder_items for all to authenticated
  using(exists(select 1 from public.chat_user_folders folder where folder.id=folder_id and folder.profile_id=(select auth.uid()))
    and private.chat_can_access_internal_conversation(conversation_id))
  with check(exists(select 1 from public.chat_user_folders folder where folder.id=folder_id and folder.profile_id=(select auth.uid()))
    and private.chat_can_access_internal_conversation(conversation_id));

create table if not exists public.chat_scheduled_messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  conversation_id uuid not null references public.chat_conversations(id) on delete cascade,
  sender_profile_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check(length(trim(body)) between 1 and 10000),
  scheduled_for timestamptz not null,
  timezone_name text not null default 'Africa/Addis_Ababa',
  sent_at timestamptz,
  cancelled_at timestamptz,
  message_id uuid references public.chat_messages(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check(scheduled_for > created_at),
  check(length(timezone_name) between 1 and 100)
);
create index if not exists chat_scheduled_messages_due_idx on public.chat_scheduled_messages(scheduled_for,id)
  where sent_at is null and cancelled_at is null;
create index if not exists chat_scheduled_messages_sender_idx on public.chat_scheduled_messages(sender_profile_id,scheduled_for desc);
alter table public.chat_scheduled_messages enable row level security;
revoke all on public.chat_scheduled_messages from anon,authenticated;
grant select,update on public.chat_scheduled_messages to authenticated;
create policy chat_scheduled_messages_read_own on public.chat_scheduled_messages for select to authenticated
  using(sender_profile_id=(select auth.uid()) and private.chat_can_access_internal_conversation(conversation_id));
create policy chat_scheduled_messages_update_own on public.chat_scheduled_messages for update to authenticated
  using(sender_profile_id=(select auth.uid()) and sent_at is null and cancelled_at is null and private.chat_can_access_internal_conversation(conversation_id))
  with check(sender_profile_id=(select auth.uid()) and sent_at is null and private.chat_can_access_internal_conversation(conversation_id));

create or replace function public.chat_schedule_message(conversation_id_input uuid,body_input text,scheduled_for_input timestamptz,timezone_input text default 'Africa/Addis_Ababa')
returns uuid language plpgsql security definer set search_path=''
as $$ declare actor_id uuid := (select auth.uid()); conversation public.chat_conversations%rowtype; result_id uuid; begin
  if actor_id is null or not private.chat_can_access_internal_conversation(conversation_id_input) then raise exception 'Chat access is required.' using errcode='42501'; end if;
  if length(trim(coalesce(body_input,''))) not between 1 and 10000 then raise exception 'Message must contain 1 to 10,000 characters.' using errcode='22023'; end if;
  if scheduled_for_input <= now() or scheduled_for_input > now()+interval '1 year' then raise exception 'Choose a future time within one year.' using errcode='22023'; end if;
  if not exists(select 1 from pg_timezone_names where name=timezone_input) then raise exception 'Choose a valid timezone.' using errcode='22023'; end if;
  select * into conversation from public.chat_conversations where id=conversation_id_input for update;
  if conversation.id is null or conversation.archived_at is not null or conversation.deleted_at is not null then raise exception 'This conversation is not available for scheduling.' using errcode='22023'; end if;
  insert into public.chat_scheduled_messages(workspace_id,conversation_id,sender_profile_id,body,scheduled_for,timezone_name)
  values(conversation.workspace_id,conversation.id,actor_id,trim(body_input),scheduled_for_input,timezone_input)
  returning id into result_id;
  return result_id;
end $$;
revoke all on function public.chat_schedule_message(uuid,text,timestamptz,text) from public,anon;
grant execute on function public.chat_schedule_message(uuid,text,timestamptz,text) to authenticated;

create or replace function public.chat_cancel_scheduled_message(message_id_input uuid)
returns boolean language plpgsql security definer set search_path=''
as $$ declare changed integer; begin
  update public.chat_scheduled_messages set cancelled_at=now(),updated_at=now()
  where id=message_id_input and sender_profile_id=(select auth.uid()) and sent_at is null and cancelled_at is null;
  get diagnostics changed=row_count;
  return changed=1;
end $$;
revoke all on function public.chat_cancel_scheduled_message(uuid) from public,anon;
grant execute on function public.chat_cancel_scheduled_message(uuid) to authenticated;

create or replace function private.deliver_due_chat_messages()
returns integer language plpgsql security definer set search_path=''
as $$ declare item record; inserted_id uuid; sent_count integer := 0; begin
  for item in select scheduled.* from public.chat_scheduled_messages scheduled
    where scheduled.sent_at is null and scheduled.cancelled_at is null and scheduled.scheduled_for<=now()
    order by scheduled.scheduled_for,scheduled.id for update skip locked limit 100
  loop
    if private.chat_profile_can_access_internal_conversation(item.sender_profile_id,item.conversation_id)
      and exists(select 1 from public.profiles profile where profile.id=item.sender_profile_id and profile.is_active and profile.account_type='staff')
      and exists(select 1 from public.chat_conversations conversation where conversation.id=item.conversation_id
        and conversation.archived_at is null and conversation.deleted_at is null) then
      insert into public.chat_messages(conversation_id,sender_profile_id,sender_kind,body,is_internal)
      values(item.conversation_id,item.sender_profile_id,'agent',item.body,true) returning id into inserted_id;
      update public.chat_conversations set updated_at=now() where id=item.conversation_id;
      update public.chat_scheduled_messages set sent_at=now(),message_id=inserted_id,updated_at=now() where id=item.id;
      sent_count := sent_count + 1;
    else
      update public.chat_scheduled_messages set cancelled_at=now(),updated_at=now() where id=item.id;
    end if;
  end loop;
  return sent_count;
end $$;
revoke all on function private.deliver_due_chat_messages() from public,anon,authenticated;

create table if not exists public.chat_polls (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  conversation_id uuid not null references public.chat_conversations(id) on delete cascade,
  message_id uuid not null unique references public.chat_messages(id) on delete cascade,
  question text not null check(length(trim(question)) between 1 and 500),
  multiple_choice boolean not null default false,
  anonymous boolean not null default false,
  quiz_mode boolean not null default false,
  closes_at timestamptz,
  closed_at timestamptz,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now()
);
create table if not exists public.chat_poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.chat_polls(id) on delete cascade,
  label text not null check(length(trim(label)) between 1 and 200),
  sort_order integer not null default 0,
  unique(poll_id,sort_order)
);
alter table public.chat_polls add column if not exists correct_option_id uuid references public.chat_poll_options(id) on delete set null;
create table if not exists public.chat_poll_votes (
  poll_id uuid not null references public.chat_polls(id) on delete cascade,
  option_id uuid not null references public.chat_poll_options(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(poll_id,option_id,profile_id)
);
create index if not exists chat_polls_conversation_created_idx on public.chat_polls(conversation_id,created_at desc);
create index if not exists chat_poll_votes_option_idx on public.chat_poll_votes(option_id);
alter table public.chat_polls enable row level security;
alter table public.chat_poll_options enable row level security;
alter table public.chat_poll_votes enable row level security;
revoke all on public.chat_polls,public.chat_poll_options,public.chat_poll_votes from anon,authenticated;
grant select on public.chat_polls,public.chat_poll_options to authenticated;
alter table public.chat_polls add column if not exists vote_revision integer not null default 0;
create policy chat_polls_member_read on public.chat_polls for select to authenticated using(private.chat_can_access_internal_conversation(conversation_id));
create policy chat_poll_options_member_read on public.chat_poll_options for select to authenticated using(exists(select 1 from public.chat_polls poll where poll.id=poll_id and private.chat_can_access_internal_conversation(poll.conversation_id)));

create or replace function public.chat_create_poll(conversation_id_input uuid,question_input text,option_inputs text[],multiple_choice_input boolean default false,anonymous_input boolean default false,closes_at_input timestamptz default null,quiz_mode_input boolean default false,correct_option_index_input integer default null)
returns uuid language plpgsql security definer set search_path=''
as $$ declare actor_id uuid := (select auth.uid()); conversation public.chat_conversations%rowtype; poll_id_value uuid; message_id_value uuid; clean_options text[]; option_value text; option_id_value uuid; order_value integer := 0; correct_id uuid; begin
  if actor_id is null or not private.chat_can_access_internal_conversation(conversation_id_input) then raise exception 'Chat access is required.' using errcode='42501'; end if;
  if length(trim(coalesce(question_input,''))) not between 1 and 500 then raise exception 'Enter a poll question.' using errcode='22023'; end if;
  select array_agg(option_value order by first_seen) into clean_options
  from (
    select distinct on (lower(trim(raw.option_value))) trim(raw.option_value) as option_value,raw.first_seen
    from unnest(coalesce(option_inputs,array[]::text[])) with ordinality as raw(option_value,first_seen)
    where length(trim(raw.option_value)) between 1 and 200
    order by lower(trim(raw.option_value)),raw.first_seen
  ) cleaned;
  if coalesce(array_length(clean_options,1),0) not between 2 and 10 then raise exception 'A poll needs 2 to 10 different options.' using errcode='22023'; end if;
  if quiz_mode_input and (correct_option_index_input is null or correct_option_index_input<1 or correct_option_index_input>array_length(clean_options,1)) then raise exception 'Choose the correct quiz option.' using errcode='22023'; end if;
  if closes_at_input is not null and (closes_at_input<=now() or closes_at_input>now()+interval '1 year') then raise exception 'Choose a valid poll close time.' using errcode='22023'; end if;
  select * into conversation from public.chat_conversations where id=conversation_id_input for update;
  if conversation.archived_at is not null or conversation.deleted_at is not null then raise exception 'This conversation is not available.' using errcode='22023'; end if;
  if conversation.conversation_type='staff_channel' and not exists(select 1 from public.chat_conversation_participants participant where participant.conversation_id=conversation.id and participant.profile_id=actor_id and participant.member_role in ('owner','admin')) then raise exception 'Only channel administrators can post polls.' using errcode='42501'; end if;
  insert into public.chat_messages(conversation_id,sender_profile_id,sender_kind,body,is_internal)
    values(conversation.id,actor_id,'agent',trim(question_input),true) returning id into message_id_value;
  insert into public.chat_polls(workspace_id,conversation_id,message_id,question,multiple_choice,anonymous,quiz_mode,closes_at,created_by)
    values(conversation.workspace_id,conversation.id,message_id_value,trim(question_input),multiple_choice_input,anonymous_input,quiz_mode_input,closes_at_input,actor_id)
    returning id into poll_id_value;
  foreach option_value in array clean_options loop
    insert into public.chat_poll_options(poll_id,label,sort_order) values(poll_id_value,option_value,order_value) returning id into option_id_value;
    if quiz_mode_input and order_value+1=correct_option_index_input then correct_id:=option_id_value; end if;
    order_value := order_value+1;
  end loop;
  if correct_id is not null then update public.chat_polls set correct_option_id=correct_id where id=poll_id_value; end if;
  return poll_id_value;
end $$;
revoke all on function public.chat_create_poll(uuid,text,text[],boolean,boolean,timestamptz,boolean,integer) from public,anon;
grant execute on function public.chat_create_poll(uuid,text,text[],boolean,boolean,timestamptz,boolean,integer) to authenticated;

create or replace function public.chat_vote_poll(poll_id_input uuid,option_ids_input uuid[])
returns void language plpgsql security definer set search_path=''
as $$ declare poll public.chat_polls%rowtype; actor_id uuid := (select auth.uid()); vote_count integer; begin
  select * into poll from public.chat_polls where id=poll_id_input for update;
  if poll.id is null or actor_id is null or not private.chat_can_access_internal_conversation(poll.conversation_id) then raise exception 'Poll access is required.' using errcode='42501'; end if;
  if poll.closed_at is not null or (poll.closes_at is not null and poll.closes_at<=now()) then raise exception 'This poll is closed.' using errcode='22023'; end if;
  select count(distinct selected.option_id) into vote_count
    from unnest(coalesce(option_ids_input,array[]::uuid[])) as selected(option_id);
  if vote_count<1 or vote_count>10 or (not poll.multiple_choice and vote_count<>1) then raise exception 'Select a valid number of options.' using errcode='22023'; end if;
  if exists(select 1 from unnest(option_ids_input) as selected(option_id)
    where not exists(select 1 from public.chat_poll_options option_row where option_row.id=selected.option_id and option_row.poll_id=poll.id)) then
    raise exception 'Poll option not found.' using errcode='22023';
  end if;
  delete from public.chat_poll_votes where poll_id=poll.id and profile_id=actor_id;
  insert into public.chat_poll_votes(poll_id,option_id,profile_id)
    select poll.id,selected.option_id,actor_id from (select distinct unnest(option_ids_input) as option_id) selected;
  update public.chat_polls set vote_revision=vote_revision+1 where id=poll.id;
  update public.chat_messages set poll_vote_revision=poll_vote_revision+1 where id=poll.message_id;
end $$;
revoke all on function public.chat_vote_poll(uuid,uuid[]) from public,anon;
grant execute on function public.chat_vote_poll(uuid,uuid[]) to authenticated;

create or replace function public.chat_close_poll(poll_id_input uuid)
returns boolean language plpgsql security definer set search_path=''
as $$ declare poll public.chat_polls%rowtype; actor_id uuid := (select auth.uid()); changed boolean := false; begin
  select * into poll from public.chat_polls where id=poll_id_input for update;
  if poll.id is null or actor_id is null or not private.chat_can_access_internal_conversation(poll.conversation_id) then raise exception 'Poll access is required.' using errcode='42501'; end if;
  if poll.created_by=actor_id or private.telegram_user_has_permission(actor_id,'chat.manage',poll.workspace_id) then
    update public.chat_polls set closed_at=coalesce(closed_at,now()) where id=poll.id;
    changed := true;
  end if;
  return changed;
end $$;
revoke all on function public.chat_close_poll(uuid) from public,anon;
grant execute on function public.chat_close_poll(uuid) to authenticated;

create or replace function public.chat_get_poll_results(poll_id_input uuid)
returns table(option_id uuid,label text,vote_count bigint,total_votes bigint,percent numeric,my_vote boolean,is_correct boolean)
language sql stable security definer set search_path=''
as $$
  with permitted as (
    select poll.* from public.chat_polls poll where poll.id=poll_id_input and private.chat_can_access_internal_conversation(poll.conversation_id)
  ), counts as (
    select option.id,option.label,count(vote.profile_id)::bigint as count
    from permitted poll join public.chat_poll_options option on option.poll_id=poll.id
    left join public.chat_poll_votes vote on vote.poll_id=poll.id and vote.option_id=option.id
    group by option.id,option.label,option.sort_order order by option.sort_order
  ), totals as (select coalesce(sum(count),0)::bigint as total from counts)
  select counts.id,counts.label,counts.count,totals.total,
    case when totals.total=0 then 0 else round(counts.count::numeric*100/totals.total,1) end,
    exists(select 1 from public.chat_poll_votes vote where vote.poll_id=poll_id_input and vote.option_id=counts.id and vote.profile_id=(select auth.uid())),
    case when poll.closed_at is not null or poll.closes_at<=now() then counts.id=poll.correct_option_id else null end
  from counts cross join totals cross join permitted poll;
$$;
revoke all on function public.chat_get_poll_results(uuid) from public,anon;
grant execute on function public.chat_get_poll_results(uuid) to authenticated;

create or replace function public.chat_create_internal_channel(
  name_input text,description_input text default '',posting_mode_input text default 'admins_only',member_ids_input uuid[] default array[]::uuid[]
) returns table(conversation_id uuid,reference text)
language plpgsql security definer set search_path=''
as $$ declare actor_id uuid := (select auth.uid()); workspace_value uuid; clean_name text := trim(coalesce(name_input,'')); clean_description text := trim(coalesce(description_input,'')); channel_id uuid; reference_value text; recipient_count integer; eligible_count integer; begin
  select profile.workspace_id into workspace_value from public.profiles profile
    where profile.id=actor_id and profile.is_active and profile.account_type='staff';
  if actor_id is null or workspace_value is null or not private.telegram_user_has_permission(actor_id,'settings.manage',workspace_value) then
    raise exception 'Channel administration access is required.' using errcode='42501';
  end if;
  if length(clean_name) not between 2 and 120 or length(clean_description)>2000 or posting_mode_input not in ('admins_only','members') then
    raise exception 'Check the channel name, description, and posting mode.' using errcode='22023';
  end if;
  select count(distinct recipient_id)::integer into recipient_count from unnest(coalesce(member_ids_input,array[]::uuid[])) recipients(recipient_id) where recipient_id<>actor_id;
  select count(distinct profile.id)::integer into eligible_count from unnest(coalesce(member_ids_input,array[]::uuid[])) recipients(recipient_id)
    join public.profiles profile on profile.id=recipient_id and profile.workspace_id=workspace_value and profile.account_type='staff' and profile.is_active
    where profile.id<>actor_id and private.telegram_user_has_permission(profile.id,'chat.internal.read',workspace_value);
  if recipient_count<>eligible_count then raise exception 'Choose active staff with Noren access.' using errcode='42501'; end if;
  reference_value := 'CH-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10));
  insert into public.chat_conversations(workspace_id,reference,guest_name,topic,status,priority,conversation_type)
    values(workspace_value,reference_value,'Internal channel · '||clean_name,clean_name,'open','medium','staff_channel') returning id into channel_id;
  insert into public.chat_channels(conversation_id,workspace_id,name,description,posting_mode,created_by)
    values(channel_id,workspace_value,clean_name,clean_description,posting_mode_input,actor_id);
  insert into public.chat_conversation_participants(conversation_id,profile_id,added_by,member_role,can_send_messages,can_add_members,can_pin_messages,can_manage_info)
    values(channel_id,actor_id,actor_id,'owner',true,true,true,true);
  insert into public.chat_conversation_participants(conversation_id,profile_id,added_by)
    select channel_id,recipient_id,actor_id from unnest(coalesce(member_ids_input,array[]::uuid[])) recipients(recipient_id) where recipient_id<>actor_id
    on conflict(conversation_id,profile_id) do nothing;
  return query select channel_id,reference_value;
end $$;
revoke all on function public.chat_create_internal_channel(text,text,text,uuid[]) from public,anon;
grant execute on function public.chat_create_internal_channel(text,text,text,uuid[]) to authenticated;

-- The worker is idempotent: due rows are locked, and only one transaction can
-- move a scheduled message from pending to sent.
do $$ begin
  if exists(select 1 from pg_extension where extname='pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname='betanor-send-scheduled-chat-messages';
    perform cron.schedule('betanor-send-scheduled-chat-messages','* * * * *','select private.deliver_due_chat_messages();');
  end if;
end $$;
