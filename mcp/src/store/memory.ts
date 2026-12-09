import { randomUUID } from 'node:crypto'

import type { ActiveFeeding, ActiveSleep, Baby, BabyRecord, Family, Member } from '../domain/types.js'
import type { Store } from './types.js'

/** 메모리 저장소 — 테스트와 로컬 실험용. 프로세스가 끝나면 사라진다 */
export class MemoryStore implements Store {
  families = new Map<string, Family>()
  members = new Map<string, Member>()
  tokens = new Map<string, string>() // hash -> memberId
  babies = new Map<string, Baby>()
  records = new Map<string, BabyRecord>()
  feedings = new Map<string, ActiveFeeding>()
  sleeps = new Map<string, ActiveSleep>()

  async memberByTokenHash(hash: string) {
    const memberId = this.tokens.get(hash)
    const found = memberId ? this.members.get(memberId) : undefined
    const member = found && !found.removed ? found : undefined
    const family = member ? this.families.get(member.familyId) : undefined
    return member && family ? { member, family } : null
  }
  async saveToken(memberId: string, hash: string) {
    this.tokens.set(hash, memberId)
  }
  async revokeTokens(memberId: string) {
    for (const [h, m] of this.tokens) if (m === memberId) this.tokens.delete(h)
  }

  async createFamily(input: { name: string; timezone: string }) {
    const f: Family = { id: randomUUID(), ...input }
    this.families.set(f.id, f)
    return f
  }
  async getFamily(id: string) {
    return this.families.get(id) ?? null
  }
  async listMembers(familyId: string) {
    return [...this.members.values()].filter((m) => m.familyId === familyId)
  }
  async addMember(familyId: string, relation: string, role: Member['role']) {
    const m: Member = { id: randomUUID(), familyId, relation, role }
    this.members.set(m.id, m)
    return m
  }
  async removeMember(familyId: string, memberId: string) {
    const m = this.members.get(memberId)
    if (!m || m.familyId !== familyId || m.removed) return false
    await this.revokeTokens(memberId)
    this.members.set(memberId, { ...m, removed: true })
    return true
  }

  async listBabies(familyId: string) {
    return [...this.babies.values()].filter((b) => b.familyId === familyId)
  }
  async addBaby(input: Omit<Baby, 'id'>) {
    const b: Baby = { id: randomUUID(), ...input }
    this.babies.set(b.id, b)
    return b
  }
  async updateBaby(familyId: string, babyId: string, patch: Partial<Baby>) {
    const b = this.babies.get(babyId)
    if (!b || b.familyId !== familyId) return null
    const next = { ...b, ...patch, id: b.id, familyId: b.familyId }
    this.babies.set(b.id, next)
    return next
  }

  async insertRecord(input: Parameters<Store['insertRecord']>[0]) {
    const t = new Date().toISOString()
    const r = { ...input, id: randomUUID(), createdAt: t, updatedAt: t } as BabyRecord
    this.records.set(r.id, r)
    return r
  }
  async getRecord(familyId: string, id: string) {
    const r = this.records.get(id)
    return r && r.familyId === familyId ? r : null
  }
  async updateRecord(familyId: string, id: string, patch: { at?: string; memo?: string | null; data?: object }) {
    const r = await this.getRecord(familyId, id)
    if (!r) return null
    const next = {
      ...r,
      ...(patch.at !== undefined ? { at: patch.at } : {}),
      ...(patch.memo !== undefined ? { memo: patch.memo } : {}),
      ...(patch.data !== undefined ? { data: patch.data } : {}),
      updatedAt: new Date().toISOString(),
    } as BabyRecord
    this.records.set(id, next)
    return next
  }
  async deleteRecord(familyId: string, id: string) {
    const r = await this.getRecord(familyId, id)
    if (r) this.records.delete(id)
    return r
  }
  async listRecords(q: Parameters<Store['listRecords']>[0]) {
    const list = [...this.records.values()]
      .filter(
        (r) =>
          r.familyId === q.familyId &&
          r.babyId === q.babyId &&
          (!q.kinds || q.kinds.includes(r.kind)) &&
          (!q.from || new Date(r.at) >= q.from) &&
          (!q.to || new Date(r.at) < q.to),
      )
      .sort((a, b) => b.at.localeCompare(a.at))
    return q.limit ? list.slice(0, q.limit) : list
  }

  async getActiveFeeding(familyId: string, babyId: string) {
    const v = this.feedings.get(babyId)
    return v && v.familyId === familyId ? v : null
  }
  async setActiveFeeding(v: ActiveFeeding) {
    this.feedings.set(v.babyId, v)
  }
  async clearActiveFeeding(familyId: string, babyId: string) {
    if (this.feedings.get(babyId)?.familyId === familyId) this.feedings.delete(babyId)
  }
  async getActiveSleep(familyId: string, babyId: string) {
    const v = this.sleeps.get(babyId)
    return v && v.familyId === familyId ? v : null
  }
  async setActiveSleep(v: ActiveSleep) {
    this.sleeps.set(v.babyId, v)
  }
  async clearActiveSleep(familyId: string, babyId: string) {
    if (this.sleeps.get(babyId)?.familyId === familyId) this.sleeps.delete(babyId)
  }
}
