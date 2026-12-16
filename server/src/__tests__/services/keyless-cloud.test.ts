import { describe, it, expect } from 'vitest';
import { pickFreeModels } from '../../services/keyless-cloud.js';

describe('pickFreeModels', () => {
  it('keeps only free chat models, known good ones first', () => {
    expect(pickFreeModels(['openai/gpt-paid', 'scaledown/toolcall:free', '~z-ai/glm-latest:free', 'z-ai/glm-5.3:free', 'meta/muse:free', 'nvidia/nemotron-3.5-lightning:free']))
      .toEqual(['nvidia/nemotron-3.5-lightning:free', 'z-ai/glm-5.3:free', 'meta/muse:free']);
  });
  it('is empty when nothing is free', () => {
    expect(pickFreeModels(['a/b', 'c/d'])).toEqual([]);
  });
});
