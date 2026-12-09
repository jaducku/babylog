import { TZDate } from '@date-fns/tz'
import { addDays, differenceInCalendarDays, format } from 'date-fns'

/** 가족 시간대 기준 "2026-12-09 14:30" */
export function fmt(iso: string | Date, tz: string) {
  return format(new TZDate(new Date(iso), tz), 'yyyy-MM-dd HH:mm')
}

export function fmtTime(iso: string | Date, tz: string) {
  return format(new TZDate(new Date(iso), tz), 'HH:mm')
}

/** 가족 시간대 기준 오늘 날짜 YYYY-MM-DD */
export function localDate(at: Date | string, tz: string) {
  return format(new TZDate(new Date(at), tz), 'yyyy-MM-dd')
}

/** 가족 시간대에서 그 날짜의 [시작, 끝) */
export function dayRange(date: string, tz: string) {
  const [y, m, d] = date.split('-').map(Number)
  const start = new TZDate(y, m - 1, d, tz)
  const end = addDays(start, 1)
  return { start: new Date(start.getTime()), end: new Date(end.getTime()) }
}

export function shiftDate(date: string, days: number) {
  const [y, m, d] = date.split('-').map(Number)
  return format(addDays(new Date(y, m - 1, d), days), 'yyyy-MM-dd')
}

const LOCAL_DT = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/
const HHMM = /^(\d{1,2}):(\d{2})$/

/**
 * 에이전트가 넘긴 시각을 해석한다.
 * - "2026-12-09T14:30:00+09:00" / "...Z"  → 그대로
 * - "2026-12-09 14:30"                     → 가족 시간대의 그 시각
 * - "14:30"                                → 가족 시간대 오늘 그 시각 (미래면 어제)
 */
export function parseWhen(input: string, tz: string, now: Date): Date {
  const s = input.trim()
  const hm = HHMM.exec(s)
  if (hm) {
    const [y, m, d] = localDate(now, tz).split('-').map(Number)
    let t = new TZDate(y, m - 1, d, Number(hm[1]), Number(hm[2]), tz)
    if (t.getTime() > now.getTime() + 5 * 60000) t = addDays(t, -1)
    return new Date(t.getTime())
  }
  const ld = LOCAL_DT.exec(s)
  if (ld) {
    const [, y, m, d, h, mi, sec] = ld
    return new Date(new TZDate(+y, +m - 1, +d, +h, +mi, sec ? +sec : 0, tz).getTime())
  }
  const t = new Date(s)
  if (Number.isNaN(t.getTime())) throw new Error(`시각을 이해하지 못했어요: "${input}" (예: "14:30", "2026-12-09 14:30")`)
  return t
}

/** at / minutes_ago 중 하나로 시각을 정한다. 둘 다 없으면 지금 */
export function resolveTime(opts: { at?: string; minutesAgo?: number }, tz: string, now: Date): Date {
  if (opts.at) return parseWhen(opts.at, tz, now)
  if (opts.minutesAgo !== undefined) return new Date(now.getTime() - opts.minutesAgo * 60000)
  return now
}

/** "1시간 20분" / "45분" */
export function hm(sec: number) {
  const total = Math.round(sec / 60)
  const h = Math.floor(total / 60)
  const m = total % 60
  if (!h) return `${m}분`
  return m ? `${h}시간 ${m}분` : `${h}시간`
}

/** "2시간 10분 전" / "방금" / "3일 전" */
export function ago(iso: string | Date, now: Date) {
  const sec = (now.getTime() - new Date(iso).getTime()) / 1000
  if (sec < 0) return `${hm(-sec)} 후`
  if (sec < 60) return '방금'
  if (sec >= 48 * 3600) return `${Math.floor(sec / 86400)}일 전`
  return `${hm(sec)} 전`
}

export function secBetween(a: string | Date, b: string | Date) {
  return Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 1000))
}

/** [from, to) 구간이 [start, end)와 겹치는 초 */
export function overlapSec(from: string, to: string, start: Date, end: Date) {
  const a = Math.max(new Date(from).getTime(), start.getTime())
  const b = Math.min(new Date(to).getTime(), end.getTime())
  return Math.max(0, Math.round((b - a) / 1000))
}

/** 태어난 날을 1일째로 센다 (백일 계산과 같은 방식) */
export function babyAge(birthDate: string, now: Date, tz: string) {
  const [y, m, d] = birthDate.split('-').map(Number)
  const [ty, tm, td] = localDate(now, tz).split('-').map(Number)
  const diff = differenceInCalendarDays(new Date(ty, tm - 1, td), new Date(y, m - 1, d))
  let months = (ty - y) * 12 + (tm - m)
  if (td < d) months -= 1
  return {
    dayCount: diff + 1,
    weeks: Math.floor(diff / 7),
    days: diff % 7,
    months: Math.max(0, months),
    label: diff < 0 ? '출산 예정' : months < 3 ? `${Math.floor(diff / 7)}주 ${diff % 7}일` : `${months}개월`,
  }
}
