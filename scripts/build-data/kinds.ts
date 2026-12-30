import type {PlaceKind} from "../../lib/data/kinds.js";

type Tags = Record<string, string | undefined>;

const TOURISM: Record<string, PlaceKind | undefined> = {
  attraction: "landmark", museum: "museum", gallery: "museum", viewpoint: "viewpoint",
  zoo: "entertainment", aquarium: "entertainment", theme_park: "entertainment",
  hotel: "hotel", guest_house: "hotel", hostel: "hotel", motel: "hotel", chalet: "hotel",
  resort: "hotel", apartment: "hotel", camp_site: "hotel", caravan_site: "hotel",
  wilderness_hut: "hotel", alpine_hut: "hotel", artwork: "landmark", picnic_site: "park",
};
const AMENITY: Record<string, PlaceKind | undefined> = {
  restaurant: "restaurant", fast_food: "restaurant", food_court: "restaurant", cafe: "cafe",
  ice_cream: "cafe", bar: "bar", pub: "bar", biergarten: "bar", nightclub: "bar",
  marketplace: "market", bus_station: "station", ferry_terminal: "pier", hospital: "hospital",
  clinic: "hospital", school: "school", university: "school", college: "school",
  theatre: "entertainment", cinema: "entertainment", arts_centre: "entertainment",
  casino: "entertainment", spa: "wellness", massage: "wellness",
};
const LEISURE: Record<string, PlaceKind | undefined> = {
  park: "park", garden: "park", nature_reserve: "park", beach_resort: "beach", resort: "hotel",
  water_park: "entertainment", amusement_arcade: "entertainment", golf_course: "sports",
  stadium: "sports", sports_centre: "sports", swimming_pool: "sports", fitness_centre: "sports",
  marina: "pier", spa: "wellness",
};
const NATURAL: Record<string, PlaceKind | undefined> = {
  beach: "beach", peak: "nature", cave_entrance: "nature", hot_spring: "nature", bay: "nature",
  cape: "nature", water: "nature", spring: "nature", cliff: "nature", wood: "nature",
  wetland: "nature", volcano: "nature", rock: "nature", reef: "nature",
};
/** Named things that nobody plans a stop at. */
const LEFT_OUT = new Set([
  "atm", "vending_machine", "parking", "parking_entrance", "parking_space", "toilets",
  "drinking_water", "bench", "waste_disposal", "recycling", "post_box", "telephone",
  "motorcycle_parking", "bicycle_parking", "charging_station", "grave_yard", "loading_dock",
]);

/**
 * @param {Tags} tags What OpenStreetMap says about a place.
 * @return {PlaceKind | null} Its kind, or null for something that is no stop.
 */
export function osmKind(tags: Tags): PlaceKind | null {
  const {tourism, historic, amenity, leisure, natural, shop, place, religion} = tags;
  if (amenity && LEFT_OUT.has(amenity)) return null;
  if (tourism === "information") return null;
  if (amenity === "place_of_worship" || amenity === "monastery" || tags.landuse === "religious") {
    return religion === undefined || religion === "buddhist" ? "temple" : "worship";
  }
  if (place === "island" || place === "islet" || place === "archipelago") return "island";
  if (tags.waterway === "waterfall") return "waterfall";
  if (tags.waterway !== undefined) return null;
  if (tags.aeroway === "aerodrome") return "airport";
  if (tags.railway === "station" || tags.railway === "halt" || tags.public_transport === "station" ||
      tags.aerialway === "station") return "station";
  if (tags.railway !== undefined || natural === "coastline") return null;
  if (tourism && TOURISM[tourism]) return TOURISM[tourism];
  if (tags.boundary === "national_park" || tags.boundary === "protected_area") return "park";
  if (tags.boundary !== undefined && place === undefined) return null;
  if (shop === "mall" || shop === "department_store") return "mall";
  if (amenity && AMENITY[amenity]) return AMENITY[amenity];
  if (historic) return "landmark";
  if (leisure && LEISURE[leisure]) return LEISURE[leisure];
  if (natural && NATURAL[natural]) return NATURAL[natural];
  if (shop === "massage" || shop === "beauty") return "wellness";
  if (shop === "bakery" || shop === "coffee" || shop === "pastry") return "cafe";
  if (shop) return "shop";
  if (place) return place === "square" ? "landmark" : "area";
  if (tags.attraction) return "landmark";
  if (tags.man_made === "pier") return "pier";
  if (tags.man_made === "bridge" || tags.man_made === "lighthouse") return "landmark";
  if (tags.highway) return "street";
  return "other";
}

const CATEGORIES: Partial<Record<PlaceKind, string>> = {
  temple: "buddhist_place_of_worship",
  worship: "christian_place_of_worship muslim_place_of_worship hindu_place_of_worship " +
    "jewish_place_of_worship place_of_worship religious_landmark religious_organization",
  museum: "museum art_gallery cultural_center planetarium",
  landmark: "historic_site monument bridge public_plaza castle fort lighthouse sculpture_statue " +
    "memorial_site street_art public_fountain rural_attraction",
  beach: "beach", island: "island", waterfall: "waterfall",
  nature: "mountain river lake forest hot_springs land_feature geographic_entities " +
    "recreational_trail_or_path canal",
  park: "park national_park nature_reserve garden",
  market: "farmers_market market", mall: "shopping_mall department_store",
  station: "train_station travel_and_transportation public_transit_facility_or_service",
  airport: "airport", pier: "pier marina",
  entertainment: "arts_and_entertainment amusement_park zoo aquarium movie_theater theatre_venue " +
    "performing_arts_venue comedy_club casino arcade gaming_venue amusement_attraction " +
    "science_attraction animal_attraction event_venue festival_venue fairgrounds music_venue",
  sports: "stadium_arena sports_and_recreation golf_course skating_rink skate_park",
  restaurant: "restaurant casual_eatery fast_food_restaurant food_and_drink food_truck_stand " +
    "food_court food_and_beverage_store",
  cafe: "cafe coffee_shop smoothie_juice_bar non_alcoholic_beverage_venue",
  bar: "bar dance_club lounge brewery winery distillery alcoholic_beverage_venue nightlife_venue",
  hotel: "lodging hotel resort bed_and_breakfast private_lodging inn campground rv_park",
  shop: "shopping convenience_store arts_crafts_and_hobby_store superstore specialty_store " +
    "arts_and_crafts_space",
  wellness: "wellness_service", hospital: "hospital",
};
const KIND_OF = new Map(Object.entries(CATEGORIES).flatMap(([kind, names]) =>
  names.split(/\s+/).map((name) => [name, kind as PlaceKind])));

/**
 * @param {string | null} category Overture's `basic_category`.
 * @return {PlaceKind | null} Its kind, or null for offices, workshops and the like.
 */
export function overtureKind(category: string | null): PlaceKind | null {
  return category === null ? "other" : KIND_OF.get(category) ?? null;
}
