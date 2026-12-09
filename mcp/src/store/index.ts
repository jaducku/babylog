import { MemoryStore } from './memory.js'
import { SupabaseStore } from './supabase.js'
import type { Store } from './types.js'

export type { Store } from './types.js'
export { MemoryStore } from './memory.js'

/** SUPABASE_URL 과 SUPABASE_SERVICE_ROLE_KEY 가 있으면 Supabase, 없으면 메모리 */
export function storeFromEnv(env = process.env): { store: Store; kind: 'supabase' | 'memory' } {
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    return { store: new SupabaseStore(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY), kind: 'supabase' }
  }
  return { store: new MemoryStore(), kind: 'memory' }
}
