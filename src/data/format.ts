/**
 * How the place data is stored: one compressed file for each source and each
 * square of a quarter degree, `<source>/<y>_<x>.zst`. A file has two parts with
 * a line for each place, in the same order, and an empty line between them:
 * first what is searched, then what is shown. So a search reads only half of
 * it, and nothing matches on a text that isn't a name. The first part has one
 * byte for each Thai letter instead of three, which makes a search in Thai
 * three times faster. Every other letter is a mark and four bytes that no Thai
 * letter has, so a search never matches inside a letter. The second part is
 * UTF-8.
 */
export const SQUARES_PER_DEGREE = 4;

/** Goes up when the files are written in another way. In the version's name. */
export const FORMAT_VERSION = 5;

/** `osm` is OpenStreetMap, `overture` is Overture's places. */
export type Source = "osm" | "overture";

/** Between two names of the same place, in the part that is searched. */
export const NAME_SEPARATOR = "\u0002";
/** Before the address, in the part that is searched. */
export const ADDRESS_SEPARATOR = "\u0001";

const FIRST_THAI = 0x0e01;
const LAST_THAI = 0x0e5b;
/** Thai letters are the bytes from here to 0xda. */
const THAI_BYTES = 0x80;
/** The number of any other letter, in four bytes from here to 0xfa. */
const OTHER_BYTES = 0xdb;
const OTHER_LENGTH = 4;
/** Before those four bytes. */
const OTHER_LETTER = 0xff;
/** Four bytes of five bits. Above are only letters without a meaning. */
const LAST_LETTER = 0xfffff;
const UNKNOWN_LETTER = 0xfffd;

/**
 * @param {string} text Normalized names, separators and line breaks.
 * @return {Buffer} One byte for each ASCII and Thai letter, five for any other.
 */
export function encodeSearchText(text: string): Buffer {
  const bytes = Buffer.allocUnsafe(text.length * (1 + OTHER_LENGTH));
  let length = 0;
  for (const letter of text) {
    const code = letter.codePointAt(0) as number;
    if (code < 0x80) {
      bytes[length++] = code;
    } else if (code >= FIRST_THAI && code <= LAST_THAI) {
      bytes[length++] = code - FIRST_THAI + THAI_BYTES;
    } else {
      bytes[length++] = OTHER_LETTER;
      const known = code <= LAST_LETTER ? code : UNKNOWN_LETTER;
      for (let shift = 5 * (OTHER_LENGTH - 1); shift >= 0; shift -= 5) {
        bytes[length++] = OTHER_BYTES + (known >> shift & 31);
      }
    }
  }
  return Buffer.from(bytes.subarray(0, length));
}

/**
 * @param {Uint8Array} bytes What `encodeSearchText` made, or a part of it.
 * @return {string} The text.
 */
export function decodeSearchText(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i];
    if (byte < THAI_BYTES) {
      text += String.fromCharCode(byte);
    } else if (byte !== OTHER_LETTER) {
      text += String.fromCharCode(byte - THAI_BYTES + FIRST_THAI);
    } else {
      let code = 0;
      for (let left = OTHER_LENGTH; left > 0; left--) {
        code = code << 5 | bytes[++i] - OTHER_BYTES;
      }
      text += String.fromCodePoint(code);
    }
  }
  return text;
}

/** What the second part of a file has for each place. */
export interface StoredPlace {
  name: string;
  nameTh: string | null;
  nameEn: string | null;
  kind: string;
  /** 0 to 1: how sure the source is that the place exists. */
  trust: number;
  latitude: number;
  longitude: number;
}

/**
 * @param {number} latitude Degrees.
 * @param {number} longitude Degrees.
 * @return {string} The name of the square it lies in.
 */
export function squareOf(latitude: number, longitude: number): string {
  return `${Math.floor(latitude * SQUARES_PER_DEGREE)}_` +
    `${Math.floor(longitude * SQUARES_PER_DEGREE)}`;
}

/**
 * @param {string | null} text Any text.
 * @return {string} The same without the characters that the format uses.
 */
function clean(text: string | null): string {
  // eslint-disable-next-line no-control-regex
  return (text ?? "").replace(/[\u0000-\u001f]+/g, " ").trim();
}

/**
 * @param {StoredPlace} place A place.
 * @return {string} Its line in the second part of a file.
 */
export function encodePlace(place: StoredPlace): string {
  const {name, nameTh, nameEn} = place;
  return [
    clean(name),
    nameTh === name ? "=" : clean(nameTh),
    nameEn === name ? "=" : clean(nameEn),
    place.kind, place.trust, place.latitude, place.longitude,
  ].join("\t");
}

/**
 * @param {string} line A line that `encodePlace` made.
 * @return {StoredPlace} The place.
 */
export function decodePlace(line: string): StoredPlace {
  const [name, th, en, kind, trust, latitude, longitude] = line.split("\t");
  return {
    name,
    nameTh: th === "=" ? name : th || null,
    nameEn: en === "=" ? name : en || null,
    kind, trust: Number(trust),
    latitude: Number(latitude), longitude: Number(longitude),
  };
}
