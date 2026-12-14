-- Saves the farm's map pin (latitude/longitude) from Farm Profile.
-- Builds on 20261212_farm_logo_pickup_photos.sql (same function, plus the pin).
-- Run once in the Supabase SQL editor, after the 20261212 file.
begin;
alter table public.farms add column if not exists profile_version integer not null default 0;
alter table public.farms add column if not exists photos text[] not null default '{}';
alter table public.farms add column if not exists logo text;
alter table public.pickup_locations add column if not exists photo text;
alter table public.farms add column if not exists latitude double precision;
alter table public.farms add column if not exists longitude double precision;

create or replace function public.save_farm_profile(profile jsonb, expected_version integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  farm_key public.farms.id%type := (auth.jwt()->'app_metadata'->>'farm_id')::bigint;
  current_version integer;
  z public.delivery_zones%rowtype;
  p public.pickup_locations%rowtype;
  j jsonb;
  label text;
  used_name text;
  result jsonb;
  weekdays text[] := array['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
begin
  if auth.uid() is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) or farm_key is null or farm_key::text is distinct from profile->>'id' then
    raise exception 'Your account is not linked to this farm. Ask an administrator to assign it.' using errcode='42501';
  end if;
  select profile_version into strict current_version from public.farms where id=farm_key for update;
  if current_version is distinct from expected_version then
    raise exception 'This profile changed somewhere else. Reload the page before saving.' using errcode='40001';
  end if;

  -- Profile fields: one message per problem, in the order they appear on the page.
  if nullif(trim(profile->>'name'),'') is null then
    raise exception 'Enter a farm name.';
  end if;
  if nullif(trim(profile->>'town'),'') is null then
    raise exception 'Enter a town for the farm.';
  end if;
  if jsonb_typeof(profile->'farm_photos') is distinct from 'array' or jsonb_array_length(profile->'farm_photos')>4 then
    raise exception 'Add up to 4 farm photos.';
  end if;
  if not (coalesce((profile->>'pickup_enabled')::boolean,false) or coalesce((profile->>'delivery_enabled')::boolean,false)) then
    raise exception 'Offer pickup, delivery, or both.';
  end if;
  if coalesce((profile->>'delivery_minimum')::numeric,0)<0 then
    raise exception 'The delivery minimum can''t be negative.';
  end if;
  if coalesce((profile->>'delivery_lead_time_days')::integer,0)<0 then
    raise exception 'The delivery lead time can''t be negative.';
  end if;
  if coalesce(profile->>'contact_email','') <> '' and profile->>'contact_email' !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Enter a valid contact email, like name@example.com.';
  end if;
  if coalesce(profile->>'contact_phone','') <> '' and (profile->>'contact_phone' !~ '^[0-9 ()+.-]+$'
     or length(regexp_replace(profile->>'contact_phone','[^0-9]','','g')) <> 10) then
    raise exception 'Enter a 10-digit contact phone number, like (206) 555-0134.';
  end if;
  if (profile->>'latitude') is not null and ((profile->>'latitude')::numeric not between -90 and 90
      or (profile->>'longitude') is null or (profile->>'longitude')::numeric not between -180 and 180) then
    raise exception 'Your map pin is not a real location. Place it on the map again.';
  end if;
  if jsonb_typeof(profile->'delivery_zones') is distinct from 'array'
     or jsonb_typeof(profile->'pickup_locations') is distinct from 'array' then
    raise exception 'Delivery zones and pickup locations are missing from the save request.';
  end if;

  -- Keep existing location IDs so saved orders continue to reference their pickup.
  select l.name into used_name from public.orders o join public.pickup_locations l on l.id=o.pickup_location_id
    where l.farm_id=farm_key and not exists(select 1 from jsonb_array_elements(profile->'pickup_locations') e where e->>'id'=l.id::text)
    limit 1;
  if found then
    raise exception 'You can''t remove the pickup location "%" because an order uses it.', used_name;
  end if;
  delete from public.pickup_locations l where l.farm_id=farm_key and not exists
    (select 1 from jsonb_array_elements(profile->'pickup_locations') e where e->>'id'=l.id::text);
  delete from public.delivery_zones d where d.farm_id=farm_key and not exists
    (select 1 from jsonb_array_elements(profile->'delivery_zones') e where e->>'id'=d.id::text);

  for j in select value from jsonb_array_elements(profile->'delivery_zones') loop
    z := jsonb_populate_record(null::public.delivery_zones,j);
    label := coalesce(nullif(trim(z.name),''),'(unnamed)');
    if nullif(trim(z.name),'') is null then
      raise exception 'Give every delivery zone a name.';
    end if;
    if z.fee is null or z.fee < 0 then
      raise exception 'Delivery zone "%": enter a fee of $0 or more.', label;
    end if;
    if coalesce(cardinality(z.zip_codes),0)=0
       or exists(select 1 from unnest(z.zip_codes) code where code is null or code !~ '^[0-9]{5}$') then
      raise exception 'Delivery zone "%": enter at least one ZIP code, each with 5 digits.', label;
    end if;
    if coalesce(cardinality(z.delivery_days),0)=0 or not z.delivery_days::text[] <@ weekdays then
      raise exception 'Delivery zone "%": choose at least one delivery day.', label;
    end if;
    if z.id is null then
      insert into public.delivery_zones(farm_id,name,delivery_days,zip_codes,fee) values(farm_key,z.name,z.delivery_days,z.zip_codes,z.fee);
    else
      update public.delivery_zones set name=z.name,delivery_days=z.delivery_days,zip_codes=z.zip_codes,fee=z.fee where id=z.id and farm_id=farm_key;
      if not found then raise exception 'Delivery zone "%" no longer exists. Reload the page.', label; end if;
    end if;
  end loop;

  for j in select value from jsonb_array_elements(profile->'pickup_locations') loop
    p := jsonb_populate_record(null::public.pickup_locations,j);
    label := coalesce(nullif(trim(p.name),''),'(unnamed)');
    if nullif(trim(p.name),'') is null then
      raise exception 'Give every pickup location a name.';
    end if;
    if nullif(trim(p.address),'') is null then
      raise exception 'Pickup location "%": enter an address.', label;
    end if;
    if coalesce(cardinality(p.days),0)=0 or not p.days::text[] <@ weekdays then
      raise exception 'Pickup location "%": choose at least one pickup day.', label;
    end if;
    if nullif(trim(p.times),'') is null then
      raise exception 'Pickup location "%": enter pickup times.', label;
    end if;
    if p.id is null then
      insert into public.pickup_locations(farm_id,name,address,days,times,photo) values(farm_key,p.name,p.address,p.days,p.times,nullif(p.photo,''));
    else
      update public.pickup_locations set name=p.name,address=p.address,days=p.days,times=p.times,photo=nullif(p.photo,'') where id=p.id and farm_id=farm_key;
      if not found then raise exception 'Pickup location "%" no longer exists. Reload the page.', label; end if;
    end if;
  end loop;

  -- Gallery photos go in farms.photos, which fetchFarmDetail reads for the public page.
  -- Accepts either plain strings or { "image": ... } objects.
  update public.farms set name=trim(profile->>'name'),town=trim(profile->>'town'),state=profile->>'state',
    story=profile->>'story',cover_photo=profile->>'cover_photo',
    logo=case when profile ? 'logo' then nullif(profile->>'logo','') else logo end,
    latitude=case when profile ? 'latitude' then (profile->>'latitude')::double precision else latitude end,
    longitude=case when profile ? 'longitude' then (profile->>'longitude')::double precision else longitude end,practices=array(select jsonb_array_elements_text(profile->'practices')),
    photos=array(select coalesce(ph->>'image', ph #>> '{}') from jsonb_array_elements(profile->'farm_photos') with ordinality as x(ph,n) order by n),
    contact_email=profile->>'contact_email',contact_phone=profile->>'contact_phone',
    delivery_enabled=(profile->>'delivery_enabled')::boolean,pickup_enabled=(profile->>'pickup_enabled')::boolean,
    delivery_minimum=(profile->>'delivery_minimum')::numeric,delivery_lead_time_days=(profile->>'delivery_lead_time_days')::integer,
    delivery_zips=array(select distinct unnest(zip_codes) from public.delivery_zones where farm_id=farm_key),
    profile_version=profile_version+1 where id=farm_key;

  select to_jsonb(f) || jsonb_build_object(
    'delivery_zones',coalesce((select jsonb_agg(to_jsonb(d) order by d.id) from public.delivery_zones d where d.farm_id=farm_key),'[]'::jsonb),
    'pickup_locations',coalesce((select jsonb_agg(to_jsonb(l) order by l.id) from public.pickup_locations l where l.farm_id=farm_key),'[]'::jsonb),
    'farm_photos',coalesce((select jsonb_agg(jsonb_build_object('image',ph,'position',n-1) order by n)
                            from unnest(f.photos) with ordinality as x(ph,n)),'[]'::jsonb))
    into result from public.farms f where f.id=farm_key;
  return result;
end $$;
revoke all on function public.save_farm_profile(jsonb,integer) from public,anon;
grant execute on function public.save_farm_profile(jsonb,integer) to authenticated;
commit;