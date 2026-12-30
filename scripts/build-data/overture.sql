-- One line for each Overture place in Thailand that isn't closed. The kinds,
-- and which of them are left out, are in kinds.ts.
set enable_progress_bar = false;
copy (
  select names."primary" as name,
    list_distinct(list_concat(
      map_values(names.common),
      list_transform(coalesce(names.rules, []), lambda r: r."value"))) as others,
    names.common['th'] as th, names.common['en'] as en,
    concat_ws(' ', addresses[1].freeform, addresses[1].locality, addresses[1].region) as address,
    basic_category as category, round(confidence, 2) as confidence,
    round(lat, 6) as lat, round(lon, 6) as lon
  from place
  where addresses[1].country = 'TH' and names."primary" is not null
    and confidence >= .3
    and coalesce(operating_status, 'open') <> 'permanently_closed'
  order by id
) to 'overture.jsonl' (format json);
