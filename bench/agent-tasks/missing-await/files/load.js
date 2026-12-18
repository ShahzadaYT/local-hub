export async function load() { await new Promise(r => setTimeout(r, 10)); return [1, 2, 3]; }
