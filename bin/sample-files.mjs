import { readFileSync } from 'node:fs';
export function sampleFile(id, filename) {
  return readFileSync(new URL(`../samples/${id}/${filename}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
}
