const name = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'world';
console.log(`hello ${name}`);
