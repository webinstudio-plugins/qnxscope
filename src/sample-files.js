// Vite embeds the same checked-in teaching fixtures used by the CLI.
const sources = import.meta.glob('../samples/*/*.{build,secpol,csv,c}', { eager: true, query: '?raw', import: 'default' });
export function sampleFile(id, filename) {
  return sources[`../samples/${id}/${filename}`].replace(/\r\n/g, '\n');
}
