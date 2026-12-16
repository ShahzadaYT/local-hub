import { it, expect } from 'vitest'
import { modelTitle } from './model-title'

it('shows a model file under a name a person would use', () => {
  expect(modelTitle('Qwen4-35B-A3B-GSQ-RCO-IQ3_XXS')).toBe('Qwen4 35B A3B')
  expect(modelTitle('Qwen3.8-27B-GSQ-RCO-IQ3_S-MTP-Q4XS-Q3S')).toBe('Qwen3.8 27B')
  expect(modelTitle('NVIDIA-Nemotron3-Nano-4B-Q4_K_M')).toBe('Nemotron3 Nano 4B')
  expect(modelTitle('mystery')).toBe('mystery')
})
