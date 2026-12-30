import {createReadStream} from "node:fs";
import {createInterface} from "node:readline";
import {promisify} from "node:util";
import {constants, zstdCompress} from "node:zlib";

/** Zstandard unpacks three times faster than gzip, and is a third smaller. */
export async function compress(text: string | Buffer): Promise<Buffer> {
  return promisify(zstdCompress)(text, {params: {[constants.ZSTD_c_compressionLevel]: 19}});
}

/** The rows of a file that DuckDB wrote. */
export async function* lines<T>(path: string): AsyncGenerator<T> {
  for await (const line of createInterface({input: createReadStream(path), crlfDelay: Infinity})) {
    if (line) yield JSON.parse(line) as T;
  }
}
