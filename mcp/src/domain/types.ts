/**
 * 도메인 타입. supabase/schema.sql 의 테이블과 1:1로 대응한다.
 * 모든 시각은 ISO 8601 (UTC) 문자열로 저장하고, 보여줄 때만 가족의 시간대로 바꾼다.
 */

export type Sex = 'girl' | 'boy'
export type MemberRole = 'owner' | 'editor' | 'viewer'

export interface Family {
  id: string
  name: string
  /** IANA 시간대. 하루의 경계와 시각 표시에 쓴다 */
  timezone: string
}

export interface Member {
  id: string
  familyId: string
  /** 엄마, 아빠, 할머니 … */
  relation: string
  role: MemberRole
  /** 가족에서 빠진 사람. 예전 기록의 작성자 표시에만 쓴다 */
  removed?: boolean
}

export interface Baby {
  id: string
  familyId: string
  name: string
  /** YYYY-MM-DD */
  birthDate: string
  sex: Sex | null
  /** 수유 간격(분). null이면 다음 수유 예정 시각을 계산하지 않는다 */
  feedIntervalMin: number | null
}

export type FeedMethod = 'breast' | 'formula' | 'pumped' | 'solid'
export type PooColor = 'yellow' | 'mustard' | 'green' | 'brown' | 'black' | 'red' | 'white'
export type PooTexture = 'watery' | 'loose' | 'soft' | 'firm'
export type SleepPlace = 'bed' | 'arms' | 'stroller' | 'car'
export type VisitType = 'clinic' | 'vaccine' | 'checkup'

export interface FeedData {
  method: FeedMethod
  amountMl?: number
  leftSec?: number
  rightSec?: number
}
export interface DiaperData {
  pee: boolean
  poo: boolean
  pooColor?: PooColor
  pooTexture?: PooTexture
}
export interface SleepData {
  endAt: string
  place?: SleepPlace
}
export interface GrowthData {
  weightKg?: number
  heightCm?: number
  headCm?: number
}
export interface HospitalData {
  visitType: VisitType
  place?: string
  title?: string
  vaccines?: string[]
  nextAt?: string
}

interface RecordBase {
  id: string
  familyId: string
  babyId: string
  /** 발생 시각. 수면은 잠든 시각 */
  at: string
  memo: string | null
  createdBy: string | null
  createdAt: string
  updatedAt: string
}

export type BabyRecord =
  | (RecordBase & { kind: 'feed'; data: FeedData })
  | (RecordBase & { kind: 'diaper'; data: DiaperData })
  | (RecordBase & { kind: 'sleep'; data: SleepData })
  | (RecordBase & { kind: 'growth'; data: GrowthData })
  | (RecordBase & { kind: 'hospital'; data: HospitalData })

export type RecordKind = BabyRecord['kind']
export type FeedRecordOf = Extract<BabyRecord, { kind: 'feed' }>
export const RECORD_KINDS = ['feed', 'diaper', 'sleep', 'growth', 'hospital'] as const

export type NewRecord = BabyRecord extends infer R
  ? R extends BabyRecord
    ? Omit<R, 'id' | 'createdAt' | 'updatedAt'>
    : never
  : never

/** 진행 중인 모유 수유 (아기당 하나). 가족 모두가 같은 타이머를 본다 */
export interface ActiveFeeding {
  babyId: string
  familyId: string
  startedBy: string | null
  startedAt: string
  /** 지금 물리고 있는 쪽. null이면 일시정지 */
  side: 'left' | 'right' | null
  sideStartedAt: string | null
  leftSec: number
  rightSec: number
}

export interface ActiveSleep {
  babyId: string
  familyId: string
  startedBy: string | null
  startedAt: string
}
