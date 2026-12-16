// Settings > Skills and the per-run picker in Chat > Agent.
import { apiFetch } from './api'

export interface Skill { id: string; name: string; description: string; enabled: boolean; files: number; bytes: number }
export interface SkillDoc extends Skill { body: string; fileList: string[] }

export const listSkills = () => apiFetch<Skill[]>('/api/skills')
export const getSkillDoc = (id: string) => apiFetch<SkillDoc>(`/api/skills/${id}`)
export const addSkill = (path: string) => apiFetch<Skill>('/api/skills', { method: 'POST', body: JSON.stringify({ path }) })
export const setSkillEnabled = (id: string, enabled: boolean) => apiFetch<Skill>(`/api/skills/${id}/enabled`, { method: 'POST', body: JSON.stringify({ enabled }) })
export const deleteSkill = (id: string) => apiFetch<{ success: boolean }>(`/api/skills/${id}`, { method: 'DELETE' })

export const formatBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
