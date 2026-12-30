/** Many short texts in one buffer, so that they take little memory. */
export interface Lines {
  text: Buffer;
  /** Where each line starts, and at the end the length. */
  starts: Int32Array;
}

const NEWLINE = 10;

/**
 * @param {Buffer} text Lines, each with a line break at its end.
 * @return {Lines} The same, with where each line starts.
 */
function linesOf(text: Buffer): Lines {
  const starts = [0];
  let end = text.indexOf(NEWLINE);
  while (end >= 0) {
    starts.push(end + 1);
    end = text.indexOf(NEWLINE, end + 1);
  }
  return {text, starts: Int32Array.from(starts)};
}

/**
 * @param {Buffer} file An unzipped file: two parts with an empty line between
 *   them, and a line for the same thing at the same place in both.
 * @return {Lines[]} The two parts.
 */
export function parseLines(file: Buffer): [Lines, Lines] {
  const middle = file.indexOf("\n\n") + 1;
  const first = linesOf(file.subarray(0, middle));
  const second = linesOf(file.subarray(middle + 1));
  if (first.starts.length !== second.starts.length) {
    throw Object.assign(new Error("broken file"), {code: "BROKEN_FILE"});
  }
  return [first, second];
}

/**
 * @param {Buffer} text Lines.
 * @param {Int32Array} starts Where each line starts.
 * @param {number} line Which one.
 * @return {Buffer} The line, without its line break.
 */
export function lineOf(text: Buffer, starts: Int32Array, line: number): Buffer {
  return text.subarray(starts[line], starts[line + 1] - 1);
}

/**
 * @param {Int32Array} starts Where each line starts.
 * @param {number} position A position in the text.
 * @return {number} The line it is in.
 */
export function lineAt(starts: Int32Array, position: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (starts[middle] <= position) low = middle; else high = middle;
  }
  return low;
}
