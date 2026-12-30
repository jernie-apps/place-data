-- Overture's places around Thailand, about 2.7 million, in half a minute.
install httpfs; load httpfs;
set memory_limit = '6GB'; set enable_progress_bar = false;
create secret (type s3, provider config, region 'us-west-2');
create table place as
select id, names, basic_category, confidence, operating_status, addresses, sources,
  (bbox.xmin + bbox.xmax) / 2 as lon, (bbox.ymin + bbox.ymax) / 2 as lat
from read_parquet('s3://overturemaps-us-west-2/release/' || getvariable('release') || '/theme=places/type=place/*')
where bbox.xmin between 97.3 and 105.7 and bbox.ymin between 5.6 and 20.5;
