import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'

import { connectorUrl, hashToken, newToken } from './auth.js'
import {
  assertCanWrite,
  assertOwner,
  bankFeeding,
  type Ctx,
  describe,
  growth,
  present,
  presentFeedingTimer,
  resolveBaby,
  status,
  suggestSide,
  summaries,
  UserError,
  vaccineSchedule,
  WARN_POO_COLORS,
} from './domain/service.js'
import { dayRange, fmt, hm, localDate, parseWhen, resolveTime, secBetween, shiftDate } from './domain/time.js'
import {
  type BabyRecord,
  type FeedRecordOf,
  type NewRecord,
  RECORD_KINDS,
} from './domain/types.js'
import { VACCINES } from './domain/vaccines.js'

// ─────────────────────────────────────────────────────────
// 공통 스키마 조각
// ─────────────────────────────────────────────────────────

const baby = z.string().optional().describe('아기 이름. 아기가 한 명이면 생략')
const at = z
  .string()
  .optional()
  .describe('일어난 시각. "14:30"(오늘, 미래면 어제), "2026-12-09 14:30"(가족 시간대), 또는 ISO 8601. 생략하면 지금')
const minutesAgo = z.number().int().min(0).max(60 * 24 * 7).optional().describe('"20분 전" 같은 경우. at 대신 사용')
const memo = z.string().max(1000).optional().describe('메모')
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .describe('YYYY-MM-DD (가족 시간대 기준)')

const pooColor = z.enum(['yellow', 'mustard', 'green', 'brown', 'black', 'red', 'white'])
const pooTexture = z.enum(['watery', 'loose', 'soft', 'firm'])
const sleepPlace = z.enum(['bed', 'arms', 'stroller', 'car'])
const vaccineIds = VACCINES.map((v) => v.id) as [string, ...string[]]

// ─────────────────────────────────────────────────────────

const ok = (value: unknown): CallToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
})

function run<A>(fn: (args: A) => Promise<unknown>) {
  return async (args: A): Promise<CallToolResult> => {
    try {
      return ok(await fn(args))
    } catch (e) {
      if (e instanceof UserError) return { isError: true, content: [{ type: 'text', text: e.message }] }
      console.error(e)
      return { isError: true, content: [{ type: 'text', text: `서버 오류: ${(e as Error).message}` }] }
    }
  }
}

const READ = { readOnlyHint: true, openWorldHint: false } as const
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const
const DESTROY = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const

export function registerTools(server: McpServer, ctx: Ctx) {
  const tz = ctx.family.timezone
  const members = () => ctx.store.listMembers(ctx.family.id)

  async function save(input: NewRecord) {
    const r = await ctx.store.insertRecord(input)
    return { saved: present(r, ctx, await members()) }
  }

  const base = async (babyName: string | undefined, when: { at?: string; minutes_ago?: number }, note?: string) => {
    assertCanWrite(ctx)
    const b = await resolveBaby(ctx, babyName)
    const t = resolveTime({ at: when.at, minutesAgo: when.minutes_ago }, tz, ctx.now())
    if (t.getTime() > ctx.now().getTime() + 10 * 60000) throw new UserError('미래 시각으로는 기록할 수 없어요.')
    return {
      baby: b,
      common: {
        familyId: ctx.family.id,
        babyId: b.id,
        at: t.toISOString(),
        memo: note ?? null,
        createdBy: ctx.member.id,
      },
    }
  }

  // ── 조회 ────────────────────────────────────────────

  server.registerTool(
    'get_status',
    {
      title: '지금 상태',
      description:
        '아기의 현재 상태를 한 번에 본다: 마지막 수유·소변·대변·잠이 언제였는지(몇 분 전), 진행 중인 수유/수면 타이머, ' +
        '깨어 있은 시간, 다음 수유 예정 시각, 오늘 합계. "마지막으로 언제 먹었지?", "다음 수유 언제야?" 같은 질문에 먼저 쓴다.',
      inputSchema: { baby },
      annotations: READ,
    },
    run(async (a: { baby?: string }) => status(ctx, await resolveBaby(ctx, a.baby))),
  )

  server.registerTool(
    'list_records',
    {
      title: '기록 목록',
      description:
        '기록을 최신순으로 본다. 날짜 하나(date) 또는 기간(from~to)으로, 종류(kinds)로 거를 수 있다. ' +
        '기록을 고치거나 지우려면 여기서 id를 찾는다. 아무것도 안 주면 오늘 기록.',
      inputSchema: {
        baby,
        date: date.optional(),
        from: date.optional().describe('시작 날짜 (포함)'),
        to: date.optional().describe('끝 날짜 (포함)'),
        kinds: z.array(z.enum(RECORD_KINDS)).optional().describe('feed, diaper, sleep, growth, hospital'),
        limit: z.number().int().min(1).max(200).optional().describe('최대 개수 (기본 50)'),
      },
      annotations: READ,
    },
    run(async (a: { baby?: string; date?: string; from?: string; to?: string; kinds?: BabyRecord['kind'][]; limit?: number }) => {
      const b = await resolveBaby(ctx, a.baby)
      const today = localDate(ctx.now(), tz)
      const from = a.date ?? a.from ?? (a.to ? undefined : today)
      const to = a.date ?? a.to ?? (a.from ? today : today)
      const list = await ctx.store.listRecords({
        familyId: ctx.family.id,
        babyId: b.id,
        kinds: a.kinds,
        from: from ? dayRange(from, tz).start : undefined,
        to: dayRange(to, tz).end,
        limit: a.limit ?? 50,
      })
      const ms = await members()
      return { baby: b.name, range: from === to ? from : `${from ?? '처음'} ~ ${to}`, count: list.length, records: list.map((r) => present(r, ctx, ms)) }
    }),
  )

  server.registerTool(
    'get_daily_summary',
    {
      title: '날짜별 통계',
      description:
        '날짜별 수유 횟수, 분유·유축량(ml), 모유 수유 시간, 이유식(g), 소변·대변 횟수, 총 수면 시간과 가장 길게 잔 잠. ' +
        '"이번 주 수유량 어때?", "어제 몇 시간 잤어?" 같은 질문에 쓴다. 기본은 오늘 포함 최근 7일.',
      inputSchema: { baby, from: date.optional(), to: date.optional(), days: z.number().int().min(1).max(62).optional().describe('to 기준 며칠 (기본 7)') },
      annotations: READ,
    },
    run(async (a: { baby?: string; from?: string; to?: string; days?: number }) => {
      const b = await resolveBaby(ctx, a.baby)
      const to = a.to ?? localDate(ctx.now(), tz)
      const from = a.from ?? shiftDate(to, -((a.days ?? 7) - 1))
      if (from > to) throw new UserError('from 이 to 보다 늦어요.')
      const days = await summaries(ctx, b, from, to)
      return { baby: b.name, note: '오늘은 아직 진행 중인 날이에요.', days }
    }),
  )

  server.registerTool(
    'get_growth',
    {
      title: '성장 기록',
      description: '몸무게·키·머리둘레 측정 기록, 지난 측정 대비 증가량, 하루 평균 증가량, WHO 기준 체중 백분위 구간.',
      inputSchema: { baby },
      annotations: READ,
    },
    run(async (a: { baby?: string }) => growth(ctx, await resolveBaby(ctx, a.baby))),
  )

  server.registerTool(
    'get_vaccination_schedule',
    {
      title: '예방접종 일정',
      description:
        '국가예방접종 일정(생후 18개월까지) 중 맞은 것, 지금 맞을 시기인 것, 다가오는 것, 병원 다음 예약을 보여준다. ' +
        '접종 기록에 쓰는 백신 id(예: hepb-2, dtap-1)도 여기서 확인한다.',
      inputSchema: { baby },
      annotations: READ,
    },
    run(async (a: { baby?: string }) => vaccineSchedule(ctx, await resolveBaby(ctx, a.baby))),
  )

  // ── 기록하기 ─────────────────────────────────────────

  server.registerTool(
    'log_feeding',
    {
      title: '수유 기록',
      description:
        '이미 끝난 수유를 기록한다. 분유·유축 모유는 amount_ml, 이유식은 amount_ml 자리에 그램(g), ' +
        '모유 직접 수유는 left_min/right_min. 지금 막 모유 수유를 시작한다면 breastfeeding_timer 를 쓴다.',
      inputSchema: {
        baby,
        method: z.enum(['breast', 'formula', 'pumped', 'solid']).describe('breast=모유 직접, formula=분유, pumped=유축 모유, solid=이유식'),
        amount_ml: z.number().positive().max(1000).optional(),
        left_min: z.number().min(0).max(120).optional(),
        right_min: z.number().min(0).max(120).optional(),
        at: at.describe('수유를 시작한 시각. 생략하면 지금'),
        minutes_ago: minutesAgo,
        memo,
      },
      annotations: WRITE,
    },
    run(async (a: { baby?: string; method: 'breast' | 'formula' | 'pumped' | 'solid'; amount_ml?: number; left_min?: number; right_min?: number; at?: string; minutes_ago?: number; memo?: string }) => {
      if (a.method === 'breast' && !a.left_min && !a.right_min) {
        throw new UserError('모유 수유는 left_min 이나 right_min 이 필요해요. 지금 시작한다면 breastfeeding_timer 를 쓰세요.')
      }
      if (a.method !== 'breast' && !a.amount_ml) throw new UserError('양(amount_ml)이 필요해요.')
      const { common } = await base(a.baby, a, a.memo)
      return save({
        ...common,
        kind: 'feed',
        data:
          a.method === 'breast'
            ? { method: 'breast', leftSec: Math.round((a.left_min ?? 0) * 60), rightSec: Math.round((a.right_min ?? 0) * 60) }
            : { method: a.method, amountMl: a.amount_ml },
      })
    }),
  )

  server.registerTool(
    'breastfeeding_timer',
    {
      title: '모유 수유 타이머',
      description:
        '지금 진행 중인 모유 수유를 잰다. 가족 모두가 같은 타이머를 본다. ' +
        'start: 시작 (side 생략 시 지난번에 덜 물린 쪽), switch: 반대쪽으로, pause/resume: 잠깐 멈춤, ' +
        'stop: 끝내고 기록 저장, cancel: 기록 없이 취소, status: 진행 상황.',
      inputSchema: {
        baby,
        action: z.enum(['start', 'switch', 'pause', 'resume', 'stop', 'cancel', 'status']),
        side: z.enum(['left', 'right']).optional().describe('start/resume 할 때 쪽'),
        started_minutes_ago: z.number().int().min(0).max(120).optional().describe('start: 이미 몇 분 전에 시작했다면'),
      },
      annotations: WRITE,
    },
    run(async (a: { baby?: string; action: 'start' | 'switch' | 'pause' | 'resume' | 'stop' | 'cancel' | 'status'; side?: 'left' | 'right'; started_minutes_ago?: number }) => {
      const b = await resolveBaby(ctx, a.baby)
      const now = ctx.now()
      const fid = ctx.family.id
      const cur = await ctx.store.getActiveFeeding(fid, b.id)
      const ms = await members()
      if (a.action !== 'status') assertCanWrite(ctx)

      switch (a.action) {
        case 'status':
          return cur ? { running: true, timer: presentFeedingTimer(cur, ctx, ms) } : { running: false }
        case 'start': {
          if (cur) return { already_running: true, timer: presentFeedingTimer(cur, ctx, ms) }
          const lastBreast = (
            await ctx.store.listRecords({ familyId: fid, babyId: b.id, kinds: ['feed'], limit: 20 })
          ).find((r): r is FeedRecordOf => r.kind === 'feed' && r.data.method === 'breast')
          const side = a.side ?? suggestSide(lastBreast)
          const startedAt = new Date(now.getTime() - (a.started_minutes_ago ?? 0) * 60000).toISOString()
          const af = { babyId: b.id, familyId: fid, startedBy: ctx.member.id, startedAt, side, sideStartedAt: startedAt, leftSec: 0, rightSec: 0 }
          await ctx.store.setActiveFeeding(af)
          return { started: true, side: side === 'left' ? '왼쪽' : '오른쪽', timer: presentFeedingTimer(af, ctx, ms) }
        }
        case 'switch':
        case 'pause':
        case 'resume': {
          if (!cur) throw new UserError('진행 중인 모유 수유가 없어요. action=start 로 시작하세요.')
          const banked = bankFeeding(cur, now)
          const side =
            a.action === 'pause'
              ? null
              : a.action === 'switch'
                ? cur.side === 'left'
                  ? 'right'
                  : 'left'
                : (a.side ?? (cur.leftSec > cur.rightSec ? 'right' : 'left'))
          const next = { ...banked, side, sideStartedAt: side ? now.toISOString() : null } as typeof cur
          await ctx.store.setActiveFeeding(next)
          return { timer: presentFeedingTimer(next, ctx, ms) }
        }
        case 'cancel':
          if (!cur) return { running: false }
          await ctx.store.clearActiveFeeding(fid, b.id)
          return { cancelled: true }
        case 'stop': {
          if (!cur) throw new UserError('진행 중인 모유 수유가 없어요.')
          const done = bankFeeding(cur, now)
          await ctx.store.clearActiveFeeding(fid, b.id)
          if (done.leftSec + done.rightSec < 30) return { saved: null, reason: '30초 미만이라 기록하지 않았어요.' }
          return save({
            familyId: fid,
            babyId: b.id,
            at: cur.startedAt,
            memo: null,
            createdBy: cur.startedBy ?? ctx.member.id,
            kind: 'feed',
            data: { method: 'breast', leftSec: done.leftSec, rightSec: done.rightSec },
          })
        }
      }
    }),
  )

  server.registerTool(
    'log_diaper',
    {
      title: '기저귀 기록',
      description:
        '소변·대변을 기록한다. 대변이면 색(poo_color)과 상태(poo_texture)를 알면 넣는다. ' +
        '색: yellow 노랑, mustard 겨자, green 초록, brown 갈색, black 검정, red 붉은, white 흰/회색. ' +
        '상태: watery 물 같음, loose 묽음, soft 보통, firm 단단함.',
      inputSchema: {
        baby,
        pee: z.boolean().describe('소변'),
        poo: z.boolean().describe('대변'),
        poo_color: pooColor.optional(),
        poo_texture: pooTexture.optional(),
        at,
        minutes_ago: minutesAgo,
        memo,
      },
      annotations: WRITE,
    },
    run(async (a: { baby?: string; pee: boolean; poo: boolean; poo_color?: z.infer<typeof pooColor>; poo_texture?: z.infer<typeof pooTexture>; at?: string; minutes_ago?: number; memo?: string }) => {
      if (!a.pee && !a.poo) throw new UserError('소변(pee)이나 대변(poo) 중 하나는 true 여야 해요.')
      const { common } = await base(a.baby, a, a.memo)
      const result = await save({
        ...common,
        kind: 'diaper',
        data: { pee: a.pee, poo: a.poo, ...(a.poo ? { pooColor: a.poo_color, pooTexture: a.poo_texture } : {}) },
      })
      return a.poo_color && WARN_POO_COLORS.includes(a.poo_color)
        ? { ...result, caution: '검정·붉은·흰색 변은 소아과 상담이 필요할 수 있어요. 사진을 찍어 두면 진료에 도움이 돼요.' }
        : result
    }),
  )

  server.registerTool(
    'sleep_timer',
    {
      title: '수면 타이머',
      description:
        '지금 자기 시작했을 때 start, 깼을 때 stop(수면 기록 저장). cancel 은 기록 없이 취소, status 는 확인. ' +
        '이미 깬 잠을 시각으로 남기려면 log_sleep 을 쓴다.',
      inputSchema: {
        baby,
        action: z.enum(['start', 'stop', 'cancel', 'status']),
        started_minutes_ago: z.number().int().min(0).max(24 * 60).optional().describe('start: 실제로 몇 분 전에 잠들었는지'),
        woke_minutes_ago: z.number().int().min(0).max(24 * 60).optional().describe('stop: 실제로 몇 분 전에 깼는지'),
        place: sleepPlace.optional().describe('stop: bed 침대, arms 품에서, stroller 유모차, car 카시트'),
      },
      annotations: WRITE,
    },
    run(async (a: { baby?: string; action: 'start' | 'stop' | 'cancel' | 'status'; started_minutes_ago?: number; woke_minutes_ago?: number; place?: z.infer<typeof sleepPlace> }) => {
      const b = await resolveBaby(ctx, a.baby)
      const now = ctx.now()
      const fid = ctx.family.id
      const cur = await ctx.store.getActiveSleep(fid, b.id)
      if (a.action !== 'status') assertCanWrite(ctx)
      const show = (s: NonNullable<typeof cur>) => ({ since: fmt(s.startedAt, tz), for: hm(secBetween(s.startedAt, now)) })

      switch (a.action) {
        case 'status':
          return cur ? { sleeping: true, ...show(cur) } : { sleeping: false }
        case 'start': {
          if (cur) return { already_sleeping: true, ...show(cur) }
          const s = {
            babyId: b.id,
            familyId: fid,
            startedBy: ctx.member.id,
            startedAt: new Date(now.getTime() - (a.started_minutes_ago ?? 0) * 60000).toISOString(),
          }
          await ctx.store.setActiveSleep(s)
          return { started: true, ...show(s) }
        }
        case 'cancel':
          if (!cur) return { sleeping: false }
          await ctx.store.clearActiveSleep(fid, b.id)
          return { cancelled: true }
        case 'stop': {
          if (!cur) throw new UserError('진행 중인 수면 타이머가 없어요. 이미 깬 잠이라면 log_sleep 으로 남기세요.')
          const end = new Date(now.getTime() - (a.woke_minutes_ago ?? 0) * 60000)
          await ctx.store.clearActiveSleep(fid, b.id)
          if (end.getTime() - new Date(cur.startedAt).getTime() < 60000) return { saved: null, reason: '1분 미만이라 기록하지 않았어요.' }
          return save({
            familyId: fid,
            babyId: b.id,
            at: cur.startedAt,
            memo: null,
            createdBy: cur.startedBy ?? ctx.member.id,
            kind: 'sleep',
            data: { endAt: end.toISOString(), ...(a.place ? { place: a.place } : {}) },
          })
        }
      }
    }),
  )

  server.registerTool(
    'log_sleep',
    {
      title: '수면 기록',
      description: '이미 끝난 잠을 잠든 시각과 깬 시각으로 기록한다. 깬 시각을 생략하면 지금 깬 것으로 본다.',
      inputSchema: {
        baby,
        fell_asleep_at: z.string().describe('잠든 시각 ("21:40", "2026-12-09 21:40" 등)'),
        woke_at: z.string().optional().describe('깬 시각. 생략하면 지금'),
        place: sleepPlace.optional(),
        memo,
      },
      annotations: WRITE,
    },
    run(async (a: { baby?: string; fell_asleep_at: string; woke_at?: string; place?: z.infer<typeof sleepPlace>; memo?: string }) => {
      const now = ctx.now()
      const end = a.woke_at ? parseWhen(a.woke_at, tz, now) : now
      let start = parseWhen(a.fell_asleep_at, tz, now)
      // "23:00 ~ 02:00" 처럼 자정을 넘긴 경우: 잠든 시각을 하루 앞으로
      if (start >= end && /^\d{1,2}:\d{2}$/.test(a.fell_asleep_at.trim())) start = new Date(start.getTime() - 86400000)
      if (start >= end) throw new UserError('잠든 시각이 깬 시각보다 늦어요.')
      if (end.getTime() - start.getTime() > 16 * 3600000) throw new UserError('16시간이 넘는 잠은 시각을 다시 확인해 주세요.')
      const { common } = await base(a.baby, { at: start.toISOString() }, a.memo)
      return save({ ...common, kind: 'sleep', data: { endAt: end.toISOString(), ...(a.place ? { place: a.place } : {}) } })
    }),
  )

  server.registerTool(
    'log_growth',
    {
      title: '성장 기록',
      description: '몸무게(kg), 키(cm), 머리둘레(cm) 중 잰 것을 기록한다. 몸무게가 g으로 주어지면 kg으로 바꿔서 넣는다.',
      inputSchema: {
        baby,
        weight_kg: z.number().min(0.5).max(30).optional(),
        height_cm: z.number().min(25).max(130).optional(),
        head_cm: z.number().min(20).max(60).optional(),
        at: at.describe('잰 날짜/시각. 생략하면 지금'),
        memo,
      },
      annotations: WRITE,
    },
    run(async (a: { baby?: string; weight_kg?: number; height_cm?: number; head_cm?: number; at?: string; memo?: string }) => {
      if (!a.weight_kg && !a.height_cm && !a.head_cm) throw new UserError('몸무게, 키, 머리둘레 중 하나는 있어야 해요.')
      const when = a.at && /^\d{4}-\d{2}-\d{2}$/.test(a.at) ? `${a.at} 12:00` : a.at
      const { common } = await base(a.baby, { at: when }, a.memo)
      return save({ ...common, kind: 'growth', data: { weightKg: a.weight_kg, heightCm: a.height_cm, headCm: a.head_cm } })
    }),
  )

  server.registerTool(
    'log_hospital_visit',
    {
      title: '병원 기록',
      description:
        '진료(clinic), 예방접종(vaccine), 영유아 검진(checkup)을 기록한다. 예방접종이면 vaccines 에 백신 id 를 넣는다 ' +
        '(get_vaccination_schedule 의 id, 예: hepb-2, dtap-1, pcv-1). 다음 예약이 있으면 next_appointment_at.',
      inputSchema: {
        baby,
        visit_type: z.enum(['clinic', 'vaccine', 'checkup']),
        hospital: z.string().max(100).optional().describe('병원 이름'),
        title: z.string().max(200).optional().describe('증상·진단명 또는 검진 이름'),
        vaccines: z.array(z.enum(vaccineIds)).optional(),
        next_appointment_at: z.string().optional().describe('다음 예약 시각 ("2026-12-20 10:00")'),
        at: at.describe('방문 시각. 생략하면 지금'),
        memo: memo.describe('의사 소견, 처방약, 주의사항'),
      },
      annotations: WRITE,
    },
    run(async (a: { baby?: string; visit_type: 'clinic' | 'vaccine' | 'checkup'; hospital?: string; title?: string; vaccines?: string[]; next_appointment_at?: string; at?: string; memo?: string }) => {
      if (a.visit_type === 'vaccine' && !a.vaccines?.length && !a.title) throw new UserError('어떤 백신을 맞았는지 vaccines 에 넣어 주세요.')
      const { common } = await base(a.baby, { at: a.at }, a.memo)
      const nextAt = a.next_appointment_at ? parseFuture(a.next_appointment_at) : undefined
      return save({
        ...common,
        kind: 'hospital',
        data: { visitType: a.visit_type, place: a.hospital, title: a.title, vaccines: a.vaccines, nextAt },
      })
    }),
  )

  /** 예약 시각은 미래이므로 "10:00"이 지났으면 내일로 */
  function parseFuture(input: string) {
    const now = ctx.now()
    let t = parseWhen(input, tz, now)
    if (/^\d{1,2}:\d{2}$/.test(input.trim()) && t < now) t = new Date(t.getTime() + 86400000)
    return t.toISOString()
  }

  // ── 고치기 / 지우기 ──────────────────────────────────

  server.registerTool(
    'update_record',
    {
      title: '기록 고치기',
      description:
        '기록 하나를 고친다. record_id 는 list_records 나 저장 결과의 id. 바꿀 항목만 넣는다. ' +
        '그 기록 종류에 맞는 항목만 적용된다 (예: 분유 양은 amount_ml, 수면 깬 시각은 woke_at).',
      inputSchema: {
        record_id: z.string(),
        at: z.string().optional().describe('발생 시각 (수면은 잠든 시각)'),
        memo: z.string().max(1000).nullable().optional().describe('null 이면 메모 삭제'),
        method: z.enum(['breast', 'formula', 'pumped', 'solid']).optional(),
        amount_ml: z.number().positive().max(1000).optional(),
        left_min: z.number().min(0).max(120).optional(),
        right_min: z.number().min(0).max(120).optional(),
        pee: z.boolean().optional(),
        poo: z.boolean().optional(),
        poo_color: pooColor.optional(),
        poo_texture: pooTexture.optional(),
        woke_at: z.string().optional(),
        place: sleepPlace.optional(),
        weight_kg: z.number().min(0.5).max(30).optional(),
        height_cm: z.number().min(25).max(130).optional(),
        head_cm: z.number().min(20).max(60).optional(),
        visit_type: z.enum(['clinic', 'vaccine', 'checkup']).optional(),
        hospital: z.string().max(100).optional(),
        title: z.string().max(200).optional(),
        vaccines: z.array(z.enum(vaccineIds)).optional(),
        next_appointment_at: z.string().optional(),
      },
      annotations: WRITE,
    },
    run(async (a: Record<string, unknown> & { record_id: string }) => {
      assertCanWrite(ctx)
      const r = await ctx.store.getRecord(ctx.family.id, a.record_id)
      if (!r) throw new UserError('그 id 의 기록을 찾지 못했어요. list_records 로 확인해 주세요.')
      const now = ctx.now()
      const t = (v: unknown) => (typeof v === 'string' ? parseWhen(v, tz, now).toISOString() : undefined)
      const pick = <T extends object>(m: Record<string, [keyof T, (v: unknown) => unknown]>) => {
        const out: Partial<T> = {}
        for (const [k, [field, conv]] of Object.entries(m)) if (a[k] !== undefined) out[field] = conv(a[k]) as T[keyof T]
        return out
      }
      const id = (v: unknown) => v
      const min = (v: unknown) => Math.round((v as number) * 60)
      let data: object
      switch (r.kind) {
        case 'feed':
          data = { ...r.data, ...pick<typeof r.data>({ method: ['method', id], amount_ml: ['amountMl', id], left_min: ['leftSec', min], right_min: ['rightSec', min] }) }
          break
        case 'diaper':
          data = { ...r.data, ...pick<typeof r.data>({ pee: ['pee', id], poo: ['poo', id], poo_color: ['pooColor', id], poo_texture: ['pooTexture', id] }) }
          break
        case 'sleep':
          data = { ...r.data, ...pick<typeof r.data>({ woke_at: ['endAt', t], place: ['place', id] }) }
          break
        case 'growth':
          data = { ...r.data, ...pick<typeof r.data>({ weight_kg: ['weightKg', id], height_cm: ['heightCm', id], head_cm: ['headCm', id] }) }
          break
        case 'hospital':
          data = {
            ...r.data,
            ...pick<typeof r.data>({ visit_type: ['visitType', id], hospital: ['place', id], title: ['title', id], vaccines: ['vaccines', id], next_appointment_at: ['nextAt', (v) => parseFuture(v as string)] }),
          }
          break
      }
      const newAt = t(a.at)
      if (r.kind === 'sleep') {
        const s = new Date(newAt ?? r.at)
        const e = new Date((data as { endAt: string }).endAt)
        if (s >= e) throw new UserError('잠든 시각이 깬 시각보다 늦어요.')
      }
      const updated = await ctx.store.updateRecord(ctx.family.id, r.id, {
        at: newAt,
        memo: a.memo === undefined ? undefined : (a.memo as string | null),
        data,
      })
      return { updated: present(updated!, ctx, await members()), before: describe(r, tz) }
    }),
  )

  server.registerTool(
    'delete_record',
    {
      title: '기록 지우기',
      description: '기록 하나를 지운다. 가족 모두의 기록에서 사라진다. 지우기 전에 어떤 기록인지 사용자에게 확인한다.',
      inputSchema: { record_id: z.string() },
      annotations: DESTROY,
    },
    run(async (a: { record_id: string }) => {
      assertCanWrite(ctx)
      const r = await ctx.store.deleteRecord(ctx.family.id, a.record_id)
      if (!r) throw new UserError('그 id 의 기록을 찾지 못했어요.')
      return { deleted: present(r, ctx, await members()) }
    }),
  )

  // ── 가족 / 아기 ─────────────────────────────────────

  server.registerTool(
    'get_family',
    {
      title: '가족 정보',
      description: '가족 이름, 시간대, 지금 연결된 사람(나), 가족 구성원과 권한, 아기 정보와 수유 간격 설정.',
      inputSchema: {},
      annotations: READ,
    },
    run(async () => {
      const [all, babies] = await Promise.all([members(), ctx.store.listBabies(ctx.family.id)])
      const ms = all.filter((m) => !m.removed)
      return {
        family: ctx.family.name,
        timezone: tz,
        me: { id: ctx.member.id, relation: ctx.member.relation, role: ctx.member.role },
        members: ms.map((m) => ({ id: m.id, relation: m.relation, role: m.role })),
        babies: babies.map((b) => ({
          name: b.name,
          birth_date: b.birthDate,
          sex: b.sex,
          feeding_interval: b.feedIntervalMin ? hm(b.feedIntervalMin * 60) : '설정 안 함',
        })),
        roles: { owner: '관리자 (가족 관리 가능)', editor: '기록 가능', viewer: '보기만' },
      }
    }),
  )

  server.registerTool(
    'update_baby',
    {
      title: '아기 정보 수정',
      description:
        '아기 이름, 생일, 성별, 수유 간격을 바꾼다. 수유 간격(feeding_interval_min)을 정하면 get_status 가 다음 수유 예정 시각을 알려준다 (0이면 끔).',
      inputSchema: {
        baby,
        name: z.string().min(1).max(40).optional(),
        birth_date: date.optional(),
        sex: z.enum(['girl', 'boy']).optional(),
        feeding_interval_min: z.number().int().min(0).max(600).optional().describe('예: 180 = 3시간. 0 이면 끔'),
      },
      annotations: WRITE,
    },
    run(async (a: { baby?: string; name?: string; birth_date?: string; sex?: 'girl' | 'boy'; feeding_interval_min?: number }) => {
      assertCanWrite(ctx)
      if (a.feeding_interval_min && a.feeding_interval_min < 30) throw new UserError('수유 간격은 30분 이상이어야 해요 (0이면 끔).')
      const b = await resolveBaby(ctx, a.baby)
      const updated = await ctx.store.updateBaby(ctx.family.id, b.id, {
        ...(a.name ? { name: a.name } : {}),
        ...(a.birth_date ? { birthDate: a.birth_date } : {}),
        ...(a.sex ? { sex: a.sex } : {}),
        ...(a.feeding_interval_min !== undefined ? { feedIntervalMin: a.feeding_interval_min || null } : {}),
      })
      return { updated: updated && { name: updated.name, birth_date: updated.birthDate, sex: updated.sex, feeding_interval: updated.feedIntervalMin ? hm(updated.feedIntervalMin * 60) : '설정 안 함' } }
    }),
  )

  server.registerTool(
    'add_baby',
    {
      title: '아기 추가',
      description: '가족에 아기를 한 명 더 등록한다 (둘째, 쌍둥이).',
      inputSchema: { name: z.string().min(1).max(40), birth_date: date, sex: z.enum(['girl', 'boy']).optional() },
      annotations: WRITE,
    },
    run(async (a: { name: string; birth_date: string; sex?: 'girl' | 'boy' }) => {
      assertCanWrite(ctx)
      const b = await ctx.store.addBaby({ familyId: ctx.family.id, name: a.name, birthDate: a.birth_date, sex: a.sex ?? null, feedIntervalMin: null })
      return { added: { name: b.name, birth_date: b.birthDate, sex: b.sex } }
    }),
  )

  server.registerTool(
    'invite_member',
    {
      title: '가족 초대',
      description:
        '가족 구성원을 추가하고, 그 사람 전용 커넥터 URL 을 만든다. 받은 사람은 Claude 앱의 커넥터 설정에 이 URL 을 넣으면 ' +
        '같은 기록을 보고 남길 수 있다. URL 은 비밀번호와 같으니 본인에게만 전달하라고 안내한다. 관리자만 쓸 수 있다.',
      inputSchema: {
        relation: z.string().min(1).max(20).describe('아기와의 관계: 아빠, 할머니, 이모 …'),
        role: z.enum(['editor', 'viewer']).optional().describe('editor=기록 가능(기본), viewer=보기만'),
      },
      annotations: WRITE,
    },
    run(async (a: { relation: string; role?: 'editor' | 'viewer' }) => {
      assertOwner(ctx)
      if (!ctx.publicBaseUrl) throw new UserError('서버에 PUBLIC_BASE_URL 이 설정되지 않아 초대 링크를 만들 수 없어요.')
      const m = await ctx.store.addMember(ctx.family.id, a.relation, a.role ?? 'editor')
      const token = newToken()
      await ctx.store.saveToken(m.id, hashToken(token))
      return {
        member: { id: m.id, relation: m.relation, role: m.role },
        connector_url: connectorUrl(ctx.publicBaseUrl, token),
        how_to: 'Claude 앱 → 설정 → 커넥터 → 커스텀 커넥터 추가 → 이 URL 붙여넣기. 이 URL 은 다시 볼 수 없으니 바로 전달하세요.',
      }
    }),
  )

  server.registerTool(
    'remove_member',
    {
      title: '가족에서 빼기',
      description: '가족 구성원을 빼고 그 사람의 커넥터 URL 을 무효로 만든다. 남긴 기록은 그대로 남는다. 관리자만 쓸 수 있다.',
      inputSchema: { member_id: z.string().describe('get_family 의 members[].id') },
      annotations: DESTROY,
    },
    run(async (a: { member_id: string }) => {
      assertOwner(ctx)
      if (a.member_id === ctx.member.id) throw new UserError('자기 자신은 뺄 수 없어요.')
      const removed = await ctx.store.removeMember(ctx.family.id, a.member_id)
      if (!removed) throw new UserError('그 id 의 가족 구성원을 찾지 못했어요.')
      return { removed: true }
    }),
  )
}
