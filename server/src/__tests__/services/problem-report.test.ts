import { it, expect } from 'vitest';
import { redactProblemText } from '../../services/problem-report.js';

it('takes keys, the user name, the home folder and e-mail addresses out', () => {
  const out = redactProblemText(
    'failed at C:\\Users\\Sam\\models\\a.gguf key sk-abcdefgh12345678 and localhub-0123456789abcdef for sam@example.com (SAM)',
    'C:\\Users\\Sam', 'Sam');
  expect(out).toContain('~\\models\\a.gguf');
  for (const secret of ['sk-abcdefgh12345678', 'localhub-0123456789abcdef', 'sam@example.com', 'SAM']) expect(out).not.toContain(secret);
});
