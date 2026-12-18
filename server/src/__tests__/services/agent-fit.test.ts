import { describe, it, expect } from 'vitest';
import { fitMessages, type ChatMessage } from '../../services/agent.js';

const call = (content: string): ChatMessage => ({
  role: 'assistant', content: '',
  tool_calls: [{ id: 'c1', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'src/app.ts', content }) } }],
});

describe('fitMessages', () => {
  it('counts and shortens old tool-call arguments, keeping them valid JSON', () => {
    const big = 'line\n'.repeat(40_000);
    const msgs: ChatMessage[] = [{ role: 'system', content: 's' }, call(big), ...Array.from({ length: 6 }, () => ({ role: 'user', content: 'x' }) as ChatMessage)];
    const out = fitMessages(msgs);
    const args = (out[1].tool_calls![0] as any).function.arguments as string;
    expect(args.length).toBeLessThan(200);
    expect(JSON.parse(args).path).toBe('src/app.ts');
    expect(args).toContain('40001 lines to src/app.ts');
    expect(((msgs[1].tool_calls![0] as any).function.arguments as string).length).toBeGreaterThan(100_000); // input untouched
  });

  it('leaves recent calls and small histories alone', () => {
    const msgs: ChatMessage[] = [{ role: 'system', content: 's' }, call('small')];
    expect(fitMessages(msgs)).toEqual(msgs);
    const recent: ChatMessage[] = [call('x'.repeat(60_000))];
    expect(fitMessages(recent)[0]).toBe(recent[0]);
  });

  it('moves the cut in batches, so the prefix is identical between batches', () => {
    const tool = (n: number): ChatMessage => ({ role: 'user', content: `Tool result for read_file:\n${'x'.repeat(5_000)}${n}` });
    const memo = { cut: 0 };
    const hist: ChatMessage[] = [{ role: 'system', content: 's' }, { role: 'user', content: 'task' }];
    const prefixes: string[] = [];
    let moves = 0, last = 0;
    for (let n = 0; n < 30; n++) {
      hist.push(tool(n), { role: 'assistant', content: 'ok' });
      const out = fitMessages(hist, 48_000, memo);
      if (memo.cut !== last) { moves++; last = memo.cut; }
      prefixes.push(JSON.stringify(out.slice(0, memo.cut)));
    }
    expect(moves).toBeGreaterThan(0);
    expect(moves).toBeLessThan(6); // 30 turns, a handful of batches, not one move per turn
    // whatever was shortened stays byte-identical on later turns
    const settled = fitMessages(hist, 48_000, memo);
    expect(JSON.stringify(settled.slice(0, memo.cut))).toBe(prefixes.at(-1));
  });
});
