-- One line for each town, province, district and island that has a name in
-- Latin letters, and one for each country and province with its border.
install spatial; load spatial;
set enable_progress_bar = false;

create temp macro is_latin(name) as
  regexp_matches(name, '^[\x20-\x{24f}\x{1e00}-\x{1eff}’‘ʻ]+$');

-- Overture has codes of its own for areas that two countries claim. No phone knows
-- them. Kosovo's is in use.
create temp macro is_country(code) as code not like 'X%' or code = 'XK';

-- The ids that have other spellings in our own list.
set variable wanted = (select json_keys(content) from read_text(getvariable('spellings')));
-- Across the date line, longitudes are counted on beyond 180.
create temp table piece as
with one as (
  select division_id as id, west, east, south, north, size from part
  union all
  -- A country as small as a province can be a region: Maldives, Malta.
  select 'country ' || country, st_xmin(p.geom), st_xmax(p.geom), st_ymin(p.geom),
    st_ymax(p.geom), st_area(p.geom)
  from (select country, unnest(st_dump(shape)) as p from country where country in (
    select country from country group by country
    having sum(st_area(shape) * 12365 * cos(radians(st_ymin(shape)))) < 3500))
), across as (select id from one group by id having min(west) < -150 and max(east) > 150)
select id, south, north, size,
  case when across.id is not null and east < 0 then west + 360 else west end as west,
  case when across.id is not null and east < 0 then east + 360 else east end as east
from one left join across using (id);

create temp table small as
select id, min(south) as south, max(north) as north, min(west) as west, max(east) as east
from piece where id like 'country %' group by id;

-- The box of the largest part, of the one with the capital, and of the others
-- within one degree of them. So Tokyo doesn't reach to its islands 1,000 km
-- away, and Hawaii has Honolulu.
create temp table box as
with capital as (
  select division.id, city.lon, city.lat
  from (select id, unnest(capitals) as capital from division) as division
  join division as city on city.id = capital
), main as (
  select id, arg_max(piece, size) as main from piece group by id
  union
  select piece.id, piece as main from piece join capital using (id)
  where lat between south and north
    and (lon between west and east or lon + 360 between west and east)
)
select id, min(south) as south, max(north) as north, min(west) as west, max(east) as east
from piece join main using (id)
where south < main.north + 1 and north > main.south - 1
  and west < main.east + 1 and east > main.west - 1
group by id;

copy (
  with known as (
    select *, names.common['en'] as en, names."primary" as local,
      coalesce(names.common['th'], case when country = 'TH'
        and regexp_matches(names."primary", '[\x{e01}-\x{e5b}]') then names."primary" end) as th,
      list_distinct(list_concat(
        list_transform(coalesce(names.rules, []), lambda r: r."value"),
        [names."primary"])) as others
    from division
  )
  select known.id, case when subtype in ('region', 'dependency', 'country') then 'province'
      when subtype = 'locality' then 'town' else 'district' end as type,
    country, region, coalesce(en, local) as name, th, others,
    population, prominence, lat, lon, coalesce(capitals, []) as capitals,
    case when subtype = 'country'
      then [small.south, small.north, small.west, small.east]
      else [box.south, box.north, box.west, box.east] end as box
  from known left join box using (id)
    left join small on small.id = 'country ' || country
  where (en is not null or is_latin(local)) and is_country(country)
    and (subtype in ('region', 'dependency')
      or (subtype = 'country' and small.id is not null)
      or (subtype = 'locality' and (class in ('city', 'town')
        or population >= 1000 or th is not null or country = 'TH'
        or cardinality(names.common) >= 5))
      or (subtype in ('county', 'localadmin') and th is not null)
      -- Hallstatt has 388 people, and people from everywhere go there.
      or list_contains(getvariable('wanted'),
        lower(replace(coalesce(en, local), ' ', '_')) || '_' || lower(country)))
  order by known.id
) to 'cities.jsonl' (format json);

copy (
  select id, names.common['en'] as en, names."primary" as name,
    names.common['th'] as th,
    list_transform(coalesce(names.rules, []), lambda r: r."value") as others,
    km2, [south, north, west, east] as box
  from island
  where names.common['en'] is not null or is_latin(names."primary")
  order by id
) to 'islands.jsonl' (format json);

copy (
  select country as code,
    st_asgeojson(st_simplifypreservetopology(shape, .01)) as shape
  from country where is_country(country) order by code, st_area(shape) desc
) to 'countries.jsonl' (format json);

copy (
  select division_id as id, country as code, st_asgeojson(shape) as shape
  from province where is_country(country) order by country, division_id
) to 'provinces.jsonl' (format json);
