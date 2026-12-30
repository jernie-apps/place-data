-- One line for each named place in OpenStreetMap, with the middle of areas and
-- lines as its position, and one for each border.
install spatial; load spatial;
set memory_limit = '8GB'; set enable_progress_bar = false;

create table feature as
select id, props,
  -- The middle of a place that is bent, like a bay, can lie outside of it.
  case when st_intersects(shape, st_centroid(shape)) then st_centroid(shape)
    else st_pointonsurface(shape) end as middle from (
  select json->>'id' as id, cast(json->'properties' as map(varchar, varchar)) as props,
    st_geomfromgeojson(json->'geometry') as shape
  from read_json_objects('osm-places.geojsonseq', format = 'newline_delimited',
    maximum_object_size = 200000000)
);

copy (
  select id, coalesce(props['name'], props['name:th'], props['name:en']) as name,
    props['name:th'] as th, props['name:en'] as en,
    list_filter([props['alt_name'], props['alt_name:en'], props['alt_name:th'],
      props['int_name'], props['official_name'], props['old_name'],
      props['short_name'], props['loc_name'], props['bridge:name']],
      lambda n: n is not null) as others,
    map_from_entries(list_filter(map_entries(props), lambda e: e."key" in (
      'tourism', 'historic', 'amenity', 'leisure', 'natural', 'shop', 'place',
      'waterway', 'railway', 'public_transport', 'aeroway', 'aerialway',
      'man_made', 'attraction', 'building', 'boundary', 'landuse', 'highway',
      'religion', 'admin_level'))) as tags,
    map_contains(props, 'wikidata') or map_contains(props, 'wikipedia') as known,
    round(st_y(middle), 6) as lat, round(st_x(middle), 6) as lon
  from feature
  where coalesce(props['name'], props['name:th'], props['name:en']) is not null
  order by id
) to 'osm.jsonl' (format json);

-- About 100 metres is enough to tell the banks of the Mekong apart.
copy (
  select props['admin_level'] as level, props['name'] as name,
    props['name:th'] as th, props['name:en'] as en, props['ISO3166-1'] as country,
    st_asgeojson(st_simplifypreservetopology(shape, .001)) as shape
  from (
    select cast(json->'properties' as map(varchar, varchar)) as props,
      st_geomfromgeojson(json->'geometry') as shape
    from read_json_objects('osm-borders.geojsonseq', format = 'newline_delimited',
      maximum_object_size = 200000000)
  )
  where props['boundary'] = 'administrative' and props['admin_level'] in ('2', '4', '6')
  order by level, name, th, st_area(shape)
) to 'borders.jsonl' (format json);
