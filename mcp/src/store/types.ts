import type {
  ActiveFeeding,
  ActiveSleep,
  Baby,
  BabyRecord,
  Family,
  Member,
  MemberRole,
  NewRecord,
  RecordKind,
} from '../domain/types.js'

export interface RecordQuery {
  familyId: string
  babyId: string
  /** at >= from */
  from?: Date
  /** at < to */
  to?: Date
  kinds?: RecordKind[]
  /** 최신순으로 이만큼만 */
  limit?: number
}

/**
 * 저장소. 모든 메서드는 familyId로 범위를 좁혀서 다른 가족의 데이터에 닿지 않게 한다.
 * (Supabase에서는 서버가 service role 키로 접근하므로 RLS 대신 여기서 범위를 지킨다)
 */
export interface Store {
  // 인증
  memberByTokenHash(tokenHash: string): Promise<{ member: Member; family: Family } | null>
  saveToken(memberId: string, tokenHash: string): Promise<void>
  revokeTokens(memberId: string): Promise<void>

  // 가족
  createFamily(input: { name: string; timezone: string }): Promise<Family>
  getFamily(familyId: string): Promise<Family | null>
  /** 빠진 사람도 포함 (removed: true) */
  listMembers(familyId: string): Promise<Member[]>
  addMember(familyId: string, relation: string, role: MemberRole): Promise<Member>
  /** 토큰을 지우고 removed 로 표시한다. 기록은 그대로 */
  removeMember(familyId: string, memberId: string): Promise<boolean>

  // 아기
  listBabies(familyId: string): Promise<Baby[]>
  addBaby(input: Omit<Baby, 'id'>): Promise<Baby>
  updateBaby(familyId: string, babyId: string, patch: Partial<Omit<Baby, 'id' | 'familyId'>>): Promise<Baby | null>

  // 기록
  insertRecord(input: NewRecord): Promise<BabyRecord>
  getRecord(familyId: string, id: string): Promise<BabyRecord | null>
  updateRecord(familyId: string, id: string, patch: { at?: string; memo?: string | null; data?: object }): Promise<BabyRecord | null>
  deleteRecord(familyId: string, id: string): Promise<BabyRecord | null>
  /** 최신순 */
  listRecords(q: RecordQuery): Promise<BabyRecord[]>

  // 진행 중 타이머
  getActiveFeeding(familyId: string, babyId: string): Promise<ActiveFeeding | null>
  setActiveFeeding(v: ActiveFeeding): Promise<void>
  clearActiveFeeding(familyId: string, babyId: string): Promise<void>
  getActiveSleep(familyId: string, babyId: string): Promise<ActiveSleep | null>
  setActiveSleep(v: ActiveSleep): Promise<void>
  clearActiveSleep(familyId: string, babyId: string): Promise<void>
}
