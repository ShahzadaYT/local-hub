/** "Qwen4-35B-A3B-GSQ-RCO-IQ3_XXS" -> "Qwen4 35B A3B": the file name without the quantisation and build tags. */
export function modelTitle(name: string): string {
  const cut = name.replace(/[-_.](?:GSQ|RCO|IQ\d|Q\d|PTQ\d|UD|MTP|GGUF|F16|BF16|Uncensored)(?=[-_.]|$|[A-Z0-9_]).*$/i, '')
  return (cut || name).replace(/[-_]+/g, ' ').replace(/^NVIDIA\s+/i, '').trim()
}
