/**
 * What people leave out or write differently: accents, Thai tone marks and the
 * silencing mark.
 */
const MARKS = /[\u0300-\u036f\u0e48-\u0e4c]+/g;
/** Spaces, also the ones that nobody sees, and punctuation. */
const GAPS = /[\s\u200b-\u200d\ufeff\-_.,:;!?()[\]&'’‘"“”|·/@#*+]+/g;

/**
 * Brings a name or a search into the one spelling that both are compared in.
 * The build script writes the data with this same function, so a change here
 * needs a new version of the data.
 * @param {string} text A name, an address or what a person typed.
 * @return {string} Lower case, without accents, tone marks and spaces.
 */
export function normalize(text: string): string {
  return text.normalize("NFKD").toLowerCase()
    .replaceAll("đ", "d").replaceAll("ł", "l").replaceAll("ø", "o")
    .replaceAll("ß", "ss").replace(MARKS, "").replace(GAPS, "");
}

/** Only Thai and Latin letters are told apart. The rest counts as "other". */
const THAI = /[\u0e01-\u0e5b]/;

/**
 * @param {string} text Any name.
 * @return {boolean} Whether it has a Thai letter.
 */
export function hasThai(text: string): boolean {
  return THAI.test(text);
}

/**
 * Three letters are the least for a search in Latin script. Thai, Chinese or
 * Japanese say more with each, so there two are enough.
 * @param {string} normalized The normalized search.
 * @return {boolean} Whether it is long enough to search with.
 */
export function isSearchable(normalized: string): boolean {
  const letters = [...normalized].length;
  return letters >= (/[^ -\u024f]/.test(normalized) ? 2 : 3);
}
