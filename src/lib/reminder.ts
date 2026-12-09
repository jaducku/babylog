import { DEFAULT_REMINDER } from '@/data/store'
import type { AppState, Baby, FeedRecord } from '@/data/types'

export type ReminderPhase =
  | 'off' // 알림 꺼짐
  | 'none' // 아직 수유 기록 없음
  | 'feeding' // 지금 수유 중
  | 'sleeping' // 자는 중이라 쉬는 중
  | 'waiting' // 아직 여유 있음
  | 'soon' // 미리 알림 구간
  | 'due' // 수유 시간 지남

export interface ReminderStatus {
  phase: ReminderPhase
  lastFeed?: FeedRecord
  /** 원래 예정 시각 (마지막 수유 + 간격) */
  dueAt?: Date
  /** 미루기를 반영한 실제 알림 시각 */
  effectiveDueAt?: Date
  alertAt?: Date
}

export function reminderOf(baby: Baby) {
  return { ...DEFAULT_REMINDER, ...baby.feedReminder }
}

export function feedReminderStatus(state: AppState, baby: Baby, now = Date.now()): ReminderStatus {
  const r = reminderOf(baby)
  const lastFeed = state.records
    .filter((x): x is FeedRecord => x.kind === 'feed' && x.babyId === baby.id)
    .reduce<FeedRecord | undefined>((a, b) => (!a || b.at > a.at ? b : a), undefined)

  if (!r.enabled) return { phase: 'off', lastFeed }
  if (state.activeFeeding?.babyId === baby.id) return { phase: 'feeding', lastFeed }
  if (!lastFeed) return { phase: 'none' }

  const dueAt = new Date(new Date(lastFeed.at).getTime() + r.intervalMin * 60000)
  const snooze = r.snoozedUntil ? new Date(r.snoozedUntil) : null
  const effectiveDueAt = snooze && snooze > dueAt ? snooze : dueAt
  const alertAt = new Date(effectiveDueAt.getTime() - (snooze && snooze > dueAt ? 0 : r.leadMin) * 60000)

  const base = { lastFeed, dueAt, effectiveDueAt, alertAt }
  if (r.skipWhileSleeping && state.activeSleep?.babyId === baby.id) return { phase: 'sleeping', ...base }
  if (now >= effectiveDueAt.getTime()) return { phase: 'due', ...base }
  if (now >= alertAt.getTime()) return { phase: 'soon', ...base }
  return { phase: 'waiting', ...base }
}

export const INTERVAL_OPTIONS = [120, 150, 180, 210, 240]
export const LEAD_OPTIONS = [0, 10, 15]

export function intervalLabel(min: number) {
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? `${h}시간 ${m}분` : `${h}시간`
}
