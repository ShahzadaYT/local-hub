// Local Hub step 2 gate: same 10 checkable prompts, local alone vs draft-review.
// Usage: HUB_URL=http://127.0.0.1:3001 HUB_KEY=freellmapi-... node bench/step2.mjs [out.json]
// Each prompt ends with "ANSWER: <x>"; answers are graded by exact match, no judge model.
import fs from 'node:fs';

const URL_ = process.env.HUB_URL ?? 'http://127.0.0.1:3001';
const KEY = process.env.HUB_KEY;
if (!KEY) { console.error('set HUB_KEY'); process.exit(1); }

const SUFFIX = ' Think it through, then end with a final line exactly like "ANSWER: <short answer>".';
const norm = s => s.toLowerCase().replace(/[\s,.$]/g, '');
// Models decorate answers (**25**, `25`, "5 cents"): strip markup, accept the expected value as the first token.
const clean = s => s.replace(/[*`_]/g, '').trim();
const matches = (answer, expected) => norm(clean(answer)) === expected || norm(clean(answer).split(/\s+/)[0] ?? '') === expected;
const EASY = [
  ['What is 17*23+89?', '480'],
  ['How many times does the letter r appear in "strawberry"?', '3'],
  ['How many days are there from 2024-02-10 to 2024-03-05?', '24'],
  ['Reverse the word "stressed".', 'desserts'],
  ['Sort ascending: 42, 7, 19, 3, 88. Answer as numbers separated by spaces.', '37194288'],
  ['Alice is taller than Bob, Bob is taller than Carol, Dave is shorter than Carol. Who is the shortest?', 'dave'],
  ['What is 15% of 240, plus 12?', '48'],
  ['What does Python print for len(set([1,2,2,3,3,3]))?', '3'],
  ['Write 37 in binary.', '100101'],
  ['A train leaves at 14:50 and travels 2 hours 35 minutes. What time does it arrive (HH:MM, 24h)?', '17:25'],
];
const HARD = [
  ['What is 2^20 mod 1000?', '576'],
  ['How many prime numbers are below 100?', '25'],
  ['What is the sum of the digits of 2^15?', '26'],
  ['Compute 13! / 11!.', '156'],
  ['How many days are there from 2023-12-25 to 2024-03-01?', '67'],
  ['How many positive integers up to 100 are divisible by 3 or by 5?', '47'],
  ['Convert binary 1011011 to decimal.', '91'],
  ['In Python: x=[1,2,3]; y=x; y+=[4]; print(len(x)). What is printed?', '4'],
  ['In Python, what does print("abc"[::-1] + str(3//2) + str(-7//2)) print? No spaces.', 'cba1-4'],
  ['A bat and a ball cost 110 cents together. The bat costs 100 cents more than the ball. How many cents does the ball cost?', '5'],
];
const HARDER = [
  ['What is the sum of all integers from 1 to 1000 that are divisible by 7?', '71071'],
  ['How many trailing zeros does 100! have?', '24'],
  ['What is the 12th Fibonacci number, with F1=1 and F2=1?', '144'],
  ['What is gcd(1071, 462)?', '21'],
  ['What is the last digit of 7^222?', '9'],
  ['How many 3-letter strings over the letters a, b, c have no two equal adjacent letters?', '12'],
  ['In Python, what does print(len(str(2**100))) print?', '31'],
  ['Convert the Roman numeral MCMXCIV to an integer.', '1994'],
  ['A farmer has 17 sheep and all but 9 die. How many sheep are left?', '9'],
  ['What time is it 475 minutes after 09:45 (HH:MM, 24h)?', '17:40'],
];
const SETS = { easy: EASY, hard: HARD, harder: HARDER, both: [...HARD, ...HARDER] };
export const PROMPTS = (SETS[process.env.SET ?? 'easy'] ?? EASY).map(([q, a]) => ({ q, a: norm(a) }));

async function ask(prompt, mode) {
  const t0 = Date.now();
  const res = await fetch(`${URL_}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${KEY}`, ...(mode === 'cloud' ? {} : { 'x-hub-mode': mode }) },
    body: JSON.stringify({ ...(mode === 'cloud' ? { model: process.env.CLOUD_MODEL } : {}), messages: [{ role: 'user', content: prompt + SUFFIX }], temperature: 0, max_tokens: 1500 }),
  });
  const ms = Date.now() - t0;
  if (!res.ok) return { ok: false, ms, err: `${res.status} ${(await res.text()).slice(0, 120)}` };
  const j = await res.json();
  const text = j.choices?.[0]?.message?.content ?? '';
  const m = [...text.matchAll(/ANSWER:\s*(.+)/gi)].pop();
  return { ok: true, ms, text, answer: m ? m[1] : '', review: res.headers.get('x-hub-review'), steps: res.headers.get('x-hub-steps') };
}

const MODES = (process.env.MODES ?? 'private,draft-review').split(',');
const rows = [];
for (const { q, a } of PROMPTS) {
  const row = { q, expect: a };
  for (const mode of MODES) {
    const r = await ask(q, mode);
    row[mode] = { ...r, correct: r.ok && matches(r.answer, a) };
  }
  rows.push(row);
  console.log(MODES.map(m => `${m}:${row[m].correct ? 'ok' : 'BAD'}(${row[m].steps ?? row[m].review ?? '-'})`).join(' '), q.slice(0, 50));
}
const summary = { n: rows.length };
for (const m of MODES) {
  summary[m] = {
    correct: rows.filter(r => r[m].correct).length,
    errors: rows.filter(r => !r[m].ok).length,
    totalSeconds: +(rows.reduce((t, r) => t + r[m].ms, 0) / 1000).toFixed(1),
    steps: Object.fromEntries([...new Set(rows.map(r => r[m].steps).filter(Boolean))].map(k => [k, rows.filter(r => r[m].steps === k).length])),
  };
}
console.log(JSON.stringify(summary));
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify({ summary, rows }, null, 2));
