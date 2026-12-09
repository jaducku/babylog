import { createClient, type SupabaseClient } from '@supabase/supabase-js'

import type { ActiveFeeding, ActiveSleep, Baby, BabyRecord, Family, Member, MemberRole } from '../domain/types.js'
import type { RecordQuery, Store } from './types.js'

/**
 * Supabase(Postgres) 저장소. supabase/schema.sql 로 만든 테이블을 쓴다.
 * service role 키로 접속하므로 RLS를 우회한다 — 모든 쿼리에 family_id 조건을 붙여 범위를 지킨다.
 */
export class SupabaseStore implements Store {
  private db: SupabaseClient

  constructor(url: string, serviceRoleKey: string) {
    this.db = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  }

  // ── 인증 ─────────────────────────────────────

  async memberByTokenHash(hash: string) {
    const { data, error } = await this.db
      .from('member_tokens')
      .select('member:family_members(id, family_id, relation, role, removed_at, family:families(id, name, timezone))')
      .eq('token_hash', hash)
      .maybeSingle()
    must(error)
    const m = (data as { member: (MemberRow & { family: FamilyRow }) | null } | null)?.member
    if (!m || m.removed_at) return null
    // 마지막 사용 시각은 기다리지 않고 남긴다
    void this.db.from('member_tokens').update({ last_used_at: new Date().toISOString() }).eq('token_hash', hash)
    return { member: toMember(m), family: toFamily(m.family) }
  }

  async saveToken(memberId: string, hash: string) {
    must((await this.db.from('member_tokens').insert({ token_hash: hash, member_id: memberId })).error)
  }

  async revokeTokens(memberId: string) {
    must((await this.db.from('member_tokens').delete().eq('member_id', memberId)).error)
  }

  // ── 가족 ─────────────────────────────────────

  async createFamily(input: { name: string; timezone: string }) {
    const { data, error } = await this.db.from('families').insert(input).select().single()
    must(error)
    return toFamily(data)
  }

  async getFamily(id: string) {
    const { data, error } = await this.db.from('families').select().eq('id', id).maybeSingle()
    must(error)
    return data ? toFamily(data) : null
  }

  async listMembers(familyId: string) {
    const { data, error } = await this.db.from('family_members').select().eq('family_id', familyId).order('created_at')
    must(error)
    return (data ?? []).map(toMember)
  }

  async addMember(familyId: string, relation: string, role: MemberRole) {
    const { data, error } = await this.db
      .from('family_members')
      .insert({ family_id: familyId, relation, role })
      .select()
      .single()
    must(error)
    return toMember(data)
  }

  async removeMember(familyId: string, memberId: string) {
    const { data, error } = await this.db
      .from('family_members')
      .update({ removed_at: new Date().toISOString() })
      .eq('family_id', familyId)
      .eq('id', memberId)
      .is('removed_at', null)
      .select('id')
    must(error)
    if ((data ?? []).length === 0) return false
    await this.revokeTokens(memberId)
    return true
  }

  // ── 아기 ─────────────────────────────────────

  async listBabies(familyId: string) {
    const { data, error } = await this.db.from('babies').select().eq('family_id', familyId).order('birth_date')
    must(error)
    return (data ?? []).map(toBaby)
  }

  async addBaby(input: Omit<Baby, 'id'>) {
    const { data, error } = await this.db.from('babies').insert(fromBaby(input)).select().single()
    must(error)
    return toBaby(data)
  }

  async updateBaby(familyId: string, babyId: string, patch: Partial<Omit<Baby, 'id' | 'familyId'>>) {
    const { data, error } = await this.db
      .from('babies')
      .update(fromBaby(patch))
      .eq('family_id', familyId)
      .eq('id', babyId)
      .select()
      .maybeSingle()
    must(error)
    return data ? toBaby(data) : null
  }

  // ── 기록 ─────────────────────────────────────

  async insertRecord(input: Parameters<Store['insertRecord']>[0]) {
    const { data, error } = await this.db
      .from('records')
      .insert({
        family_id: input.familyId,
        baby_id: input.babyId,
        kind: input.kind,
        at: input.at,
        data: input.data,
        memo: input.memo,
        created_by: input.createdBy,
      })
      .select()
      .single()
    must(error)
    return toRecord(data)
  }

  async getRecord(familyId: string, id: string) {
    const { data, error } = await this.db.from('records').select().eq('family_id', familyId).eq('id', id).maybeSingle()
    must(error)
    return data ? toRecord(data) : null
  }

  async updateRecord(familyId: string, id: string, patch: { at?: string; memo?: string | null; data?: object }) {
    const row: Record<string, unknown> = { updated_at: new Date().toISOString() }
    if (patch.at !== undefined) row.at = patch.at
    if (patch.memo !== undefined) row.memo = patch.memo
    if (patch.data !== undefined) row.data = patch.data
    const { data, error } = await this.db
      .from('records')
      .update(row)
      .eq('family_id', familyId)
      .eq('id', id)
      .select()
      .maybeSingle()
    must(error)
    return data ? toRecord(data) : null
  }

  async deleteRecord(familyId: string, id: string) {
    const { data, error } = await this.db
      .from('records')
      .delete()
      .eq('family_id', familyId)
      .eq('id', id)
      .select()
      .maybeSingle()
    must(error)
    return data ? toRecord(data) : null
  }

  async listRecords(q: RecordQuery) {
    let query = this.db
      .from('records')
      .select()
      .eq('family_id', q.familyId)
      .eq('baby_id', q.babyId)
      .order('at', { ascending: false })
    if (q.kinds) query = query.in('kind', q.kinds)
    if (q.from) query = query.gte('at', q.from.toISOString())
    if (q.to) query = query.lt('at', q.to.toISOString())
    // PostgREST 기본 상한(1000행)을 넘기지 않도록
    query = query.limit(q.limit ?? 1000)
    const { data, error } = await query
    must(error)
    return (data ?? []).map(toRecord)
  }

  // ── 타이머 ─────────────────────────────────────

  async getActiveFeeding(familyId: string, babyId: string) {
    const { data, error } = await this.db
      .from('active_feedings')
      .select()
      .eq('family_id', familyId)
      .eq('baby_id', babyId)
      .maybeSingle()
    must(error)
    return data
      ? {
          babyId: data.baby_id,
          familyId: data.family_id,
          startedBy: data.started_by,
          startedAt: data.started_at,
          side: data.side,
          sideStartedAt: data.side_started_at,
          leftSec: data.left_sec,
          rightSec: data.right_sec,
        }
      : null
  }

  async setActiveFeeding(v: ActiveFeeding) {
    must(
      (
        await this.db.from('active_feedings').upsert({
          baby_id: v.babyId,
          family_id: v.familyId,
          started_by: v.startedBy,
          started_at: v.startedAt,
          side: v.side,
          side_started_at: v.sideStartedAt,
          left_sec: v.leftSec,
          right_sec: v.rightSec,
        })
      ).error,
    )
  }

  async clearActiveFeeding(familyId: string, babyId: string) {
    must((await this.db.from('active_feedings').delete().eq('family_id', familyId).eq('baby_id', babyId)).error)
  }

  async getActiveSleep(familyId: string, babyId: string) {
    const { data, error } = await this.db
      .from('active_sleeps')
      .select()
      .eq('family_id', familyId)
      .eq('baby_id', babyId)
      .maybeSingle()
    must(error)
    return data
      ? { babyId: data.baby_id, familyId: data.family_id, startedBy: data.started_by, startedAt: data.started_at }
      : null
  }

  async setActiveSleep(v: ActiveSleep) {
    must(
      (
        await this.db.from('active_sleeps').upsert({
          baby_id: v.babyId,
          family_id: v.familyId,
          started_by: v.startedBy,
          started_at: v.startedAt,
        })
      ).error,
    )
  }

  async clearActiveSleep(familyId: string, babyId: string) {
    must((await this.db.from('active_sleeps').delete().eq('family_id', familyId).eq('baby_id', babyId)).error)
  }
}

// ── 행 <-> 도메인 변환 ─────────────────────────────

interface FamilyRow {
  id: string
  name: string
  timezone: string
}
interface MemberRow {
  id: string
  family_id: string
  relation: string
  role: MemberRole
  removed_at?: string | null
}
interface BabyRow {
  id: string
  family_id: string
  name: string
  birth_date: string
  sex: Baby['sex']
  feed_interval_min: number | null
}
interface RecordRow {
  id: string
  family_id: string
  baby_id: string
  kind: BabyRecord['kind']
  at: string
  data: BabyRecord['data']
  memo: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

function must(error: { message: string } | null) {
  if (error) throw new Error(`데이터베이스 오류: ${error.message}`)
}

const toFamily = (r: FamilyRow): Family => ({ id: r.id, name: r.name, timezone: r.timezone })
const toMember = (r: MemberRow): Member => ({
  id: r.id,
  familyId: r.family_id,
  relation: r.relation,
  role: r.role,
  ...(r.removed_at ? { removed: true } : {}),
})
const toBaby = (r: BabyRow): Baby => ({
  id: r.id,
  familyId: r.family_id,
  name: r.name,
  birthDate: r.birth_date,
  sex: r.sex,
  feedIntervalMin: r.feed_interval_min,
})

function fromBaby(b: Partial<Omit<Baby, 'id'>>) {
  const row: Record<string, unknown> = {}
  if (b.familyId !== undefined) row.family_id = b.familyId
  if (b.name !== undefined) row.name = b.name
  if (b.birthDate !== undefined) row.birth_date = b.birthDate
  if (b.sex !== undefined) row.sex = b.sex
  if (b.feedIntervalMin !== undefined) row.feed_interval_min = b.feedIntervalMin
  return row
}

const toRecord = (r: RecordRow): BabyRecord =>
  ({
    id: r.id,
    familyId: r.family_id,
    babyId: r.baby_id,
    kind: r.kind,
    // Postgres timestamptz는 "+00:00" 형식으로 오므로 ISO로 맞춘다
    at: new Date(r.at).toISOString(),
    data: r.data,
    memo: r.memo,
    createdBy: r.created_by,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  }) as BabyRecord
