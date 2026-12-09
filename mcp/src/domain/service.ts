import type { Store } from '../store/types.js'
import { addMonths, format } from 'date-fns'

import { VACCINES } from './vaccines.js'
import { WHO_WEIGHT, whoAt } from './who.js'
import { ago, babyAge, dayRange, fmt, fmtTime, hm, localDate, overlapSec, secBetween, shiftDate } from './time.js'
import type {
  ActiveFeeding,
  Baby,
  BabyRecord,
  Family,
  FeedRecordOf,
  Member,
  PooColor,
  PooTexture,
  SleepPlace,
} from './types.js'

/** 요청 한 번의 맥락: 누가, 어느 가족으로 */
export interface Ctx {
  store: Store
  family: Family
  member: Member
  now: () => Date
  /** 초대 링크를 만들 때 쓰는 서버 주소 */
  publicBaseUrl?: string
}

export class UserError extends Error {}

export function assertCanWrite(ctx: Ctx) {
  if (ctx.member.role === 'viewer') {
    throw new UserError(`${ctx.member.relation}님은 '보기만' 권한이라 기록을 바꿀 수 없어요.`)
  }
}

export function assertOwner(ctx: Ctx) {
  if (ctx.member.role !== 'owner') {
    throw new UserError('가족 관리는 관리자(처음 가족을 만든 사람)만 할 수 있어요.')
  }
}

/** 이름으로 아기를 고른다. 한 명뿐이면 이름이 없어도 된다 */
export async function resolveBaby(ctx: Ctx, name?: string): Promise<Baby> {
  const babies = await ctx.store.listBabies(ctx.family.id)
  if (babies.length === 0) throw new UserError('등록된 아기가 없어요. add_baby 로 먼저 등록해 주세요.')
  if (!name) {
    if (babies.length === 1) return babies[0]
    throw new UserError(`아기가 여러 명이에요. baby 에 이름을 넣어 주세요: ${babies.map((b) => b.name).join(', ')}`)
  }
  const found = babies.find((b) => b.name === name) ?? babies.find((b) => b.name.includes(name) || name.includes(b.name))
  if (!found) throw new UserError(`'${name}' 아기를 찾지 못했어요. 등록된 아기: ${babies.map((b) => b.name).join(', ')}`)
  return found
}

// ─────────────────────────────────────────────────────────
// 표시용 라벨
// ─────────────────────────────────────────────────────────

export const KIND_LABEL = { feed: '수유', diaper: '기저귀', sleep: '수면', growth: '성장', hospital: '병원' } as const
export const FEED_LABEL = { breast: '모유', formula: '분유', pumped: '유축 모유', solid: '이유식' } as const
export const VISIT_LABEL = { clinic: '진료', vaccine: '예방접종', checkup: '영유아 검진' } as const
export const POO_COLOR_LABEL: Record<PooColor, string> = {
  yellow: '노랑',
  mustard: '겨자색',
  green: '초록',
  brown: '갈색',
  black: '검정',
  red: '붉은색',
  white: '흰색/회색',
}
export const POO_TEXTURE_LABEL: Record<PooTexture, string> = {
  watery: '물 같음',
  loose: '묽음',
  soft: '보통',
  firm: '단단함',
}
export const SLEEP_PLACE_LABEL: Record<SleepPlace, string> = {
  bed: '침대',
  arms: '품에서',
  stroller: '유모차',
  car: '카시트',
}
/** 소아과 상담이 필요할 수 있는 대변 색 */
export const WARN_POO_COLORS: PooColor[] = ['black', 'red', 'white']

export function describe(r: BabyRecord, tz: string): string {
  switch (r.kind) {
    case 'feed': {
      const d = r.data
      if (d.method === 'breast') {
        const parts = []
        if (d.leftSec) parts.push(`왼쪽 ${Math.round(d.leftSec / 60)}분`)
        if (d.rightSec) parts.push(`오른쪽 ${Math.round(d.rightSec / 60)}분`)
        return `모유 ${parts.join(' · ')}`.trim()
      }
      const unit = d.method === 'solid' ? 'g' : 'ml'
      return `${FEED_LABEL[d.method]}${d.amountMl ? ` ${d.amountMl}${unit}` : ''}`
    }
    case 'diaper': {
      const d = r.data
      const what = d.pee && d.poo ? '소변 + 대변' : d.poo ? '대변' : '소변'
      const extra = [d.pooColor && POO_COLOR_LABEL[d.pooColor], d.pooTexture && POO_TEXTURE_LABEL[d.pooTexture]]
        .filter(Boolean)
        .join(', ')
      return extra ? `${what} (${extra})` : what
    }
    case 'sleep': {
      const d = r.data
      const place = d.place ? `, ${SLEEP_PLACE_LABEL[d.place]}` : ''
      return `수면 ${hm(secBetween(r.at, d.endAt))} (${fmtTime(d.endAt, tz)} 깸${place})`
    }
    case 'growth': {
      const d = r.data
      const parts = []
      if (d.weightKg) parts.push(`몸무게 ${d.weightKg}kg`)
      if (d.heightCm) parts.push(`키 ${d.heightCm}cm`)
      if (d.headCm) parts.push(`머리둘레 ${d.headCm}cm`)
      return parts.join(', ')
    }
    case 'hospital': {
      const d = r.data
      const vs = d.vaccines?.map(vaccineName).join(', ')
      return [VISIT_LABEL[d.visitType], d.place, vs || d.title].filter(Boolean).join(' · ')
    }
  }
}

export function vaccineName(id: string) {
  const v = VACCINES.find((x) => x.id === id)
  return v ? `${v.name} ${v.dose}` : id
}

function by(members: Member[], id: string | null) {
  const m = members.find((x) => x.id === id)
  return m && (m.removed ? `${m.relation} (가족에서 빠짐)` : m.relation)
}

/** 에이전트에게 돌려줄 기록 한 건 */
export function present(r: BabyRecord, ctx: Ctx, members: Member[]) {
  const tz = ctx.family.timezone
  const now = ctx.now()
  return {
    id: r.id,
    kind: r.kind,
    at: fmt(r.at, tz),
    ago: ago(r.at, now),
    summary: describe(r, tz),
    memo: r.memo ?? undefined,
    recorded_by: by(members, r.createdBy) ?? '알 수 없음',
  }
}

// ─────────────────────────────────────────────────────────
// 모유 수유 타이머
// ─────────────────────────────────────────────────────────

/** 지금까지 쌓인 시간을 반영한 수유 상태 */
export function bankFeeding(af: ActiveFeeding, now: Date): ActiveFeeding {
  if (!af.side || !af.sideStartedAt) return af
  const add = secBetween(af.sideStartedAt, now)
  return {
    ...af,
    leftSec: af.leftSec + (af.side === 'left' ? add : 0),
    rightSec: af.rightSec + (af.side === 'right' ? add : 0),
    sideStartedAt: now.toISOString(),
  }
}

export function presentFeedingTimer(af: ActiveFeeding, ctx: Ctx, members: Member[]) {
  const live = bankFeeding(af, ctx.now())
  return {
    started_at: fmt(af.startedAt, ctx.family.timezone),
    started_by: members.find((m) => m.id === af.startedBy)?.relation,
    current_side: af.side === 'left' ? '왼쪽' : af.side === 'right' ? '오른쪽' : '일시정지',
    left: hm(live.leftSec),
    right: hm(live.rightSec),
    total: hm(live.leftSec + live.rightSec),
  }
}

/** 지난번에 덜 물린 쪽부터 권한다 */
export function suggestSide(lastBreast: FeedRecordOf | undefined): 'left' | 'right' {
  if (!lastBreast) return 'left'
  return (lastBreast.data.leftSec ?? 0) > (lastBreast.data.rightSec ?? 0) ? 'right' : 'left'
}

// ─────────────────────────────────────────────────────────
// 현재 상태
// ─────────────────────────────────────────────────────────

export async function status(ctx: Ctx, baby: Baby) {
  const tz = ctx.family.timezone
  const now = ctx.now()
  const fid = ctx.family.id
  const [members, recent, af, as] = await Promise.all([
    ctx.store.listMembers(fid),
    ctx.store.listRecords({ familyId: fid, babyId: baby.id, from: new Date(now.getTime() - 7 * 86400000) }),
    ctx.store.getActiveFeeding(fid, baby.id),
    ctx.store.getActiveSleep(fid, baby.id),
  ])

  const last = (pred: (r: BabyRecord) => boolean) => {
    const r = recent.find(pred)
    return r ? present(r, ctx, members) : null
  }
  const lastFeed = recent.find((r) => r.kind === 'feed')
  const lastSleep = recent.find((r) => r.kind === 'sleep')
  const today = localDate(now, tz)
  const age = babyAge(baby.birthDate, now, tz)

  let nextFeeding: Record<string, string> | null = null
  if (baby.feedIntervalMin && lastFeed && !af) {
    const due = new Date(new Date(lastFeed.at).getTime() + baby.feedIntervalMin * 60000)
    nextFeeding = {
      due_at: fmt(due, tz),
      ...(due > now ? { in: hm(secBetween(now, due)) } : { overdue_by: hm(secBetween(due, now)) }),
      interval: hm(baby.feedIntervalMin * 60),
    }
  }

  return {
    now: fmt(now, tz),
    baby: {
      name: baby.name,
      age: `${age.dayCount}일째 (${age.label})`,
      birth_date: baby.birthDate,
    },
    in_progress: {
      breastfeeding: af ? presentFeedingTimer(af, ctx, members) : null,
      sleeping: as
        ? {
            since: fmt(as.startedAt, tz),
            for: hm(secBetween(as.startedAt, now)),
            started_by: members.find((m) => m.id === as.startedBy)?.relation,
          }
        : null,
    },
    last: {
      feeding: last((r) => r.kind === 'feed'),
      pee: last((r) => r.kind === 'diaper' && r.data.pee),
      poo: last((r) => r.kind === 'diaper' && r.data.poo),
      sleep: last((r) => r.kind === 'sleep'),
    },
    awake_for: !as && lastSleep && lastSleep.kind === 'sleep' ? hm(secBetween(lastSleep.data.endAt, now)) : null,
    next_feeding: nextFeeding,
    today: daySummary(recent, today, tz),
  }
}

// ─────────────────────────────────────────────────────────
// 하루 통계
// ─────────────────────────────────────────────────────────

/** records 는 그날과 전날 밤 잠까지 포함되도록 넉넉히 넘긴다 */
export function daySummary(records: BabyRecord[], date: string, tz: string) {
  const { start, end } = dayRange(date, tz)
  const inDay = records.filter((r) => {
    const t = new Date(r.at)
    return t >= start && t < end
  })
  const feeds = inDay.filter((r) => r.kind === 'feed')
  const diapers = inDay.filter((r) => r.kind === 'diaper')
  const sleeps = records.filter((r) => r.kind === 'sleep')

  const sum = (f: (r: BabyRecord) => number, list: BabyRecord[]) => list.reduce((s, r) => s + f(r), 0)
  const sleepSec = sum((r) => (r.kind === 'sleep' ? overlapSec(r.at, r.data.endAt, start, end) : 0), sleeps)
  const longest = sleeps
    .filter((r) => r.kind === 'sleep' && overlapSec(r.at, r.data.endAt, start, end) > 0)
    .reduce((m, r) => Math.max(m, r.kind === 'sleep' ? secBetween(r.at, r.data.endAt) : 0), 0)

  return {
    date,
    feedings: feeds.length,
    formula_and_pumped_ml: sum(
      (r) => (r.kind === 'feed' && (r.data.method === 'formula' || r.data.method === 'pumped') ? r.data.amountMl ?? 0 : 0),
      feeds,
    ),
    breastfeeding_min: Math.round(
      sum((r) => (r.kind === 'feed' ? (r.data.leftSec ?? 0) + (r.data.rightSec ?? 0) : 0), feeds) / 60,
    ),
    solid_g: sum((r) => (r.kind === 'feed' && r.data.method === 'solid' ? r.data.amountMl ?? 0 : 0), feeds),
    pee: diapers.filter((r) => r.kind === 'diaper' && r.data.pee).length,
    poo: diapers.filter((r) => r.kind === 'diaper' && r.data.poo).length,
    sleep_total: hm(sleepSec),
    longest_sleep: longest ? hm(longest) : null,
  }
}

export async function summaries(ctx: Ctx, baby: Baby, fromDate: string, toDate: string) {
  const tz = ctx.family.timezone
  const from = dayRange(fromDate, tz).start
  const to = dayRange(toDate, tz).end
  // 전날 밤에 잠들어 그날 깬 잠까지 세려고 하루 앞에서부터 가져온다
  const records = await ctx.store.listRecords({
    familyId: ctx.family.id,
    babyId: baby.id,
    from: new Date(from.getTime() - 86400000),
    to,
  })
  const days = []
  for (let d = fromDate; d <= toDate; d = shiftDate(d, 1)) days.push(daySummary(records, d, tz))
  return days
}

// ─────────────────────────────────────────────────────────
// 성장
// ─────────────────────────────────────────────────────────

export async function growth(ctx: Ctx, baby: Baby) {
  const tz = ctx.family.timezone
  const list = (
    await ctx.store.listRecords({ familyId: ctx.family.id, babyId: baby.id, kinds: ['growth'] })
  ).reverse()
  const birth = new Date(baby.birthDate + 'T00:00:00Z')
  const who = baby.sex ? WHO_WEIGHT[baby.sex] : null

  const measurements = list.map((r) => {
    const d = r.kind === 'growth' ? r.data : {}
    const month = (new Date(r.at).getTime() - birth.getTime()) / (30.4375 * 86400000)
    let whoBand: string | undefined
    if (who && d.weightKg && month <= 12) {
      const p3 = whoAt(who.p3, month)
      const p50 = whoAt(who.p50, month)
      const p97 = whoAt(who.p97, month)
      whoBand =
        d.weightKg < p3
          ? '3백분위 미만 (소아과 상담 권장)'
          : d.weightKg < p50
            ? `3~50백분위 (중앙값 ${p50.toFixed(1)}kg)`
            : d.weightKg <= p97
              ? `50~97백분위 (중앙값 ${p50.toFixed(1)}kg)`
              : '97백분위 초과 (소아과 상담 권장)'
    }
    return {
      id: r.id,
      date: localDate(r.at, tz),
      day: babyAge(baby.birthDate, new Date(r.at), tz).dayCount,
      weight_kg: d.weightKg,
      height_cm: d.heightCm,
      head_cm: d.headCm,
      who_weight: whoBand,
    }
  })

  const weights = measurements.filter((m) => m.weight_kg)
  const lastW = weights.at(-1)
  const prevW = weights.at(-2)
  const firstW = weights[0]
  const gainPerDay =
    lastW && prevW && lastW.day !== prevW.day
      ? Math.round(((lastW.weight_kg! - prevW.weight_kg!) * 1000) / (lastW.day - prevW.day))
      : null

  return {
    baby: baby.name,
    sex: baby.sex ?? '미입력 (WHO 비교를 하려면 update_baby 로 성별을 넣어 주세요)',
    latest_weight: lastW ? `${lastW.weight_kg}kg (${lastW.date})` : null,
    since_previous: lastW && prevW ? `${Math.round((lastW.weight_kg! - prevW.weight_kg!) * 1000)}g / ${lastW.day - prevW.day}일` : null,
    daily_gain_g: gainPerDay,
    since_birth: lastW && firstW && lastW !== firstW ? `${Math.round((lastW.weight_kg! - firstW.weight_kg!) * 1000)}g` : null,
    measurements,
    note: 'WHO 기준은 3·50·97 백분위만으로 계산한 참고값이에요.',
  }
}

// ─────────────────────────────────────────────────────────
// 예방접종
// ─────────────────────────────────────────────────────────

export async function vaccineSchedule(ctx: Ctx, baby: Baby) {
  const tz = ctx.family.timezone
  const now = ctx.now()
  const visits = await ctx.store.listRecords({ familyId: ctx.family.id, babyId: baby.id, kinds: ['hospital'] })
  const done = new Map<string, string>()
  for (const v of visits) if (v.kind === 'hospital') v.data.vaccines?.forEach((id) => done.set(id, localDate(v.at, tz)))

  const today = localDate(now, tz)
  const items = VACCINES.map((v) => {
    const [by, bm, bd] = baby.birthDate.split('-').map(Number)
    // 서버 시간대와 무관하게 날짜만으로 계산한다
    const due = format(addMonths(new Date(by, bm - 1, bd), v.month), 'yyyy-MM-dd')
    const doneOn = done.get(v.id)
    const state = doneOn ? 'done' : due <= today ? 'due_now' : 'upcoming'
    return { id: v.id, vaccine: `${v.name} ${v.dose}`, due_from: due, note: v.note, state, done_on: doneOn }
  })

  const upcoming = visits
    .filter((v) => v.kind === 'hospital' && v.data.nextAt && new Date(v.data.nextAt) >= now)
    .map((v) => ({ at: fmt((v as { data: { nextAt: string } }).data.nextAt, tz), from_visit: describe(v, tz) }))

  return {
    baby: baby.name,
    done: items.filter((i) => i.state === 'done').length,
    total: items.length,
    due_now: items.filter((i) => i.state === 'due_now'),
    next_up: items.filter((i) => i.state === 'upcoming').slice(0, 6),
    completed: items.filter((i) => i.state === 'done').map((i) => `${i.vaccine} (${i.done_on})`),
    appointments: upcoming,
    note: '질병관리청 국가예방접종 표준 일정을 단순화한 참고용이에요. 정확한 시기는 소아과와 상의하세요.',
  }
}
