-- Overture's towns, provinces, countries and islands of the whole world, in a
-- few minutes.
install httpfs; load httpfs; install spatial; load spatial;
set memory_limit = '6GB'; set enable_progress_bar = false;
set variable divisions = 's3://overturemaps-us-west-2/release/' || getvariable('release') || '/theme=divisions';
create secret (type s3, provider config, region 'us-west-2');

create table division as
select id, subtype, class, country, region, names, wikidata, population,
  cartography.prominence as prominence, capital_division_ids as capitals, sources,
  (bbox.xmin + bbox.xmax) / 2 as lon, (bbox.ymin + bbox.ymax) / 2 as lat
from read_parquet(getvariable('divisions') || '/type=division/*')
where subtype in ('country', 'dependency', 'region', 'county', 'localadmin')
  or class in ('city', 'town')
  or (subtype = 'locality' and wikidata is not null
    and (population is not null or country = 'TH'));

create table area as
select division_id, subtype, country, geometry as shape
from read_parquet(getvariable('divisions') || '/type=division_area/*')
where class = 'land' and (subtype in ('country', 'dependency', 'region')
  or division_id in (select id from division where class = 'city'));

-- The box around each part of an area. A province can have islands far away.
create table part as
with one as (
  select division_id, unnest(st_dump(shape)).geom as shape
  from area where subtype <> 'country'
)
select division_id, st_xmin(shape) as west, st_xmax(shape) as east,
  st_ymin(shape) as south, st_ymax(shape) as north, st_area(shape) as size
from one;

create table country as
select country, st_simplifypreservetopology(shape, .005) as shape
from area where subtype in ('country', 'dependency');

create table province as
select division_id, country, st_simplifypreservetopology(shape, .01) as shape
from area where subtype = 'region' and country <> 'TH';
drop table area;

create table island as
select id, class, names, wikidata, sources,
  -- Across the date line, the east side is counted on beyond 180.
  case when bbox.xmax - bbox.xmin < 180 then bbox.xmin
    else list_min([st_xmin(p.geom) for p in st_dump(geometry) if st_xmin(p.geom) > 0]) end as west,
  case when bbox.xmax - bbox.xmin < 180 then bbox.xmax
    else 360 + list_max([st_xmax(p.geom) for p in st_dump(geometry) if st_xmax(p.geom) < 0]) end as east,
  bbox.ymin as south, bbox.ymax as north,
  st_area(geometry) * 12365 * cos(radians(bbox.ymin)) as km2
from read_parquet('s3://overturemaps-us-west-2/release/' || getvariable('release') || '/theme=base/type=land/*')
where class in ('island', 'archipelago') and names."primary" is not null
  and wikidata is not null;
