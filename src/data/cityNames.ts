/** Letters without a width, which some names have between two words. */
const HIDDEN = /[\u200b-\u200f\ufeff]/g;
/** Words for what a place is, before a Thai name. */
const THAI_WORDS = new RegExp(
  "^(จังหวัด|อำเภอ|เขต|เทศบาลนคร|เทศบาลเมือง|เทศบาลตำบล|ตำบล|รัฐ|มณฑล|แคว้น|" +
  "อุทยานแห่งชาติ|ประเทศ)"
);
/** The same after an English one. */
const ENGLISH_WORDS = new RegExp(
  " (Province|Prefecture|District|Governorate|Municipality|City Municipality|" +
  "Town Municipality|Ward|Capital|Subdistrict|Subdistrict Municipality|" +
  "National Park)$", "i"
);

/**
 * @param {string} name Such as "Chiang Mai Province" or "จังหวัดเชียงใหม่".
 * @return {string} The name alone, as people use it.
 */
export function bareName(name: string): string {
  const visible = name.replace(HIDDEN, "").trim();
  return visible.replace(THAI_WORDS, "").replace(ENGLISH_WORDS, "").trim() ||
    visible;
}

/**
 * The id of a region, as the apps have always formed it: the English name in
 * lower case with `_` between words, and the country's code. The checklist
 * reads the country from it.
 * @param {string} name The English name.
 * @param {string} country Two letters.
 * @return {string} Such as `chiang_mai_th`.
 */
export function regionIdOf(name: string, country: string): string {
  const words = name.normalize("NFKD").toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replaceAll("đ", "d").replaceAll("ł", "l").replaceAll("ø", "o")
    .replaceAll("ß", "ss").replaceAll("æ", "ae").replaceAll("ı", "i")
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return [...words, country.toLowerCase()].join("_");
}

/**
 * @param {string} district The English name of a Thai district.
 * @param {string | null} province The one of its province.
 * @return {string} The same name, but the province's for the district around
 *   its main town: "Mueang Chiang Rai" is Chiang Rai.
 */
export function districtName(
  district: string, province: string | null
): string {
  return district === `Mueang ${province}` ? province as string : district;
}
