alter table public.letters
  add column if not exists signature_image_data_url text,
  add column if not exists stamp_image_data_url text,
  add column if not exists signed_by uuid references public.profiles(id) on delete set null,
  add column if not exists signed_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'letters_signature_image_data_url_check') then
    alter table public.letters
      add constraint letters_signature_image_data_url_check
      check (signature_image_data_url is null or (signature_image_data_url like 'data:image/png;base64,%' and length(signature_image_data_url) <= 400000));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'letters_stamp_image_data_url_check') then
    alter table public.letters
      add constraint letters_stamp_image_data_url_check
      check (stamp_image_data_url is null or (stamp_image_data_url like 'data:image/png;base64,%' and length(stamp_image_data_url) <= 400000));
  end if;
end;
$$;

comment on column public.letters.signature_image_data_url is 'Small PNG signature captured electronically in the letter editor. The signed_by and signed_at fields record the authenticated actor and time.';
comment on column public.letters.stamp_image_data_url is 'Small PNG official stamp image embedded in the generated letter PDF.';
