import { load } from './load.js';
async function main() {
  const items = load();
  console.log(`loaded ${items.length}`);
}
main();
