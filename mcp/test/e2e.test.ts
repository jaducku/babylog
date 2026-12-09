import assert from 'node:assert/strict'
import type { Server } from 'node:http'
import { after, before, describe, test } from 'node:test'

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

import { createFamily } from '../src/cli/seed.js'
import { buildApp } from '../src/server.js'
import { MemoryStore } from '../src/store/memory.js'

// 2026-12-09 14:00 KST
let nowMs = Date.parse('2026-12-09T05:00:00Z')
const advance = (min: number) => (nowMs += min * 60000)

const store = new MemoryStore()
let server: Server
let base: string
let momUrl: string

async function connect(url: string) {
  const client = new Client({ name: 'test', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url)))
  return client
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const r = await client.callTool({ name, arguments: args })
  const text = (r.content as { type: string; text: string }[])[0].text
  if (r.isError) return { error: text }
  return JSON.parse(text)
}

before(async () => {
  await new Promise<void>((resolve) => {
    server = buildApp({ store, publicBaseUrl: 'http://placeholder', now: () => new Date(nowMs) }).listen(0, resolve)
  })
  const port = (server.address() as { port: number }).port
  base = `http://127.0.0.1:${port}`
  const fam = await createFamily(store, base, {
    babyName: '하린',
    birthDate: '2026-11-16',
    sex: 'girl',
    relation: '엄마',
    feedIntervalMin: 180,
  })
  momUrl = fam.url
})

after(() => server.close())

describe('babylog MCP', () => {
  let mom: Client

  before(async () => {
    mom = await connect(momUrl)
  })

  test('도구 목록', async () => {
    const { tools } = await mom.listTools()
    const names = tools.map((t) => t.name).sort()
    assert.deepEqual(names, [
      'add_baby',
      'breastfeeding_timer',
      'delete_record',
      'get_daily_summary',
      'get_family',
      'get_growth',
      'get_status',
      'get_vaccination_schedule',
      'invite_member',
      'list_records',
      'log_diaper',
      'log_feeding',
      'log_growth',
      'log_hospital_visit',
      'log_sleep',
      'remove_member',
      'sleep_timer',
      'update_baby',
      'update_record',
    ])
    assert.ok(tools.find((t) => t.name === 'get_status')?.annotations?.readOnlyHint)
    assert.ok(tools.find((t) => t.name === 'delete_record')?.annotations?.destructiveHint)
  })

  test('처음 상태', async () => {
    const s = await call(mom, 'get_status')
    assert.equal(s.baby.name, '하린')
    assert.equal(s.baby.age, '24일째 (3주 2일)')
    assert.equal(s.now, '2026-12-09 14:00')
    assert.equal(s.last.feeding, null)
  })

  test('분유 기록과 다음 수유 예정', async () => {
    const r = await call(mom, 'log_feeding', { method: 'formula', amount_ml: 120, minutes_ago: 30 })
    assert.equal(r.saved.summary, '분유 120ml')
    assert.equal(r.saved.at, '2026-12-09 13:30')
    assert.equal(r.saved.recorded_by, '엄마')

    const s = await call(mom, 'get_status')
    assert.equal(s.last.feeding.ago, '30분 전')
    assert.equal(s.next_feeding.due_at, '2026-12-09 16:30')
    assert.equal(s.next_feeding.in, '2시간 30분')
    assert.equal(s.today.formula_and_pumped_ml, 120)
  })

  test('"HH:mm" 시각은 오늘, 미래면 어제로 해석', async () => {
    const r = await call(mom, 'log_diaper', { pee: true, poo: false, at: '09:15' })
    assert.equal(r.saved.at, '2026-12-09 09:15')
    const y = await call(mom, 'log_diaper', { pee: true, poo: false, at: '23:50' })
    assert.equal(y.saved.at, '2026-12-08 23:50')
  })

  test('모유 수유 타이머: 시작 → 전환 → 끝', async () => {
    const s = await call(mom, 'breastfeeding_timer', { action: 'start', side: 'left' })
    assert.equal(s.side, '왼쪽')
    advance(10)
    await call(mom, 'breastfeeding_timer', { action: 'switch' })
    advance(7)
    const st = await call(mom, 'get_status')
    assert.equal(st.in_progress.breastfeeding.current_side, '오른쪽')
    assert.equal(st.in_progress.breastfeeding.total, '17분')
    assert.equal(st.next_feeding, null, '수유 중에는 다음 수유 예정을 보여주지 않는다')
    const done = await call(mom, 'breastfeeding_timer', { action: 'stop' })
    assert.equal(done.saved.summary, '모유 왼쪽 10분 · 오른쪽 7분')
    assert.equal(done.saved.at, '2026-12-09 14:00')
  })

  test('다음 모유는 덜 물린 쪽부터 권한다', async () => {
    const s = await call(mom, 'breastfeeding_timer', { action: 'start' })
    assert.equal(s.side, '오른쪽')
    await call(mom, 'breastfeeding_timer', { action: 'cancel' })
  })

  test('주의가 필요한 대변 색', async () => {
    const r = await call(mom, 'log_diaper', { pee: false, poo: true, poo_color: 'black', poo_texture: 'soft' })
    assert.equal(r.saved.summary, '대변 (검정, 보통)')
    assert.match(r.caution, /소아과/)
  })

  test('수면 타이머와 깨어 있는 시간', async () => {
    await call(mom, 'sleep_timer', { action: 'start', started_minutes_ago: 5 })
    advance(90)
    const st = await call(mom, 'get_status')
    assert.equal(st.in_progress.sleeping.for, '1시간 35분')
    const r = await call(mom, 'sleep_timer', { action: 'stop', place: 'bed' })
    assert.match(r.saved.summary, /^수면 1시간 35분/)
    advance(20)
    const after = await call(mom, 'get_status')
    assert.equal(after.awake_for, '20분')
  })

  test('자정을 넘긴 잠은 날짜별로 나눠 센다', async () => {
    const r = await call(mom, 'log_sleep', { fell_asleep_at: '2026-12-07 23:00', woke_at: '2026-12-08 02:00' })
    assert.match(r.saved.summary, /^수면 3시간/)
    const sum = await call(mom, 'get_daily_summary', { from: '2026-12-07', to: '2026-12-08' })
    assert.equal(sum.days[0].sleep_total, '1시간')
    assert.equal(sum.days[1].sleep_total, '2시간')
  })

  test('기록 고치기와 지우기', async () => {
    const list = await call(mom, 'list_records', { kinds: ['feed'] })
    const formula = list.records.find((x: { summary: string }) => x.summary === '분유 120ml')
    const u = await call(mom, 'update_record', { record_id: formula.id, amount_ml: 140, memo: '잘 먹음' })
    assert.equal(u.updated.summary, '분유 140ml')
    assert.equal(u.updated.memo, '잘 먹음')
    assert.equal(u.before, '분유 120ml')

    const d = await call(mom, 'delete_record', { record_id: formula.id })
    assert.equal(d.deleted.summary, '분유 140ml')
    const again = await call(mom, 'delete_record', { record_id: formula.id })
    assert.match(again.error, /찾지 못했어요/)
  })

  test('성장 기록과 WHO 구간', async () => {
    await call(mom, 'log_growth', { weight_kg: 3.24, height_cm: 50.2, at: '2026-11-16' })
    await call(mom, 'log_growth', { weight_kg: 3.84, at: '2026-12-07' })
    const g = await call(mom, 'get_growth')
    assert.equal(g.since_previous, '600g / 21일')
    assert.equal(g.daily_gain_g, 29)
    assert.match(g.measurements[1].who_weight, /^3~50백분위/)
  })

  test('예방접종 기록과 일정', async () => {
    await call(mom, 'log_hospital_visit', {
      visit_type: 'vaccine',
      hospital: '튼튼소아과',
      vaccines: ['hepb-1', 'bcg-1'],
      next_appointment_at: '2026-12-16 10:00',
      at: '2026-12-01 11:00',
    })
    const v = await call(mom, 'get_vaccination_schedule')
    assert.equal(v.done, 2)
    assert.deepEqual(v.due_now, [])
    assert.equal(v.next_up[0].id, 'hepb-2')
    assert.equal(v.next_up[0].due_from, '2026-12-16')
    assert.equal(v.appointments[0].at, '2026-12-16 10:00')
  })

  test('미래 시각은 거절', async () => {
    const r = await call(mom, 'log_diaper', { pee: true, poo: false, at: '2026-12-10 09:00' })
    assert.match(r.error, /미래/)
  })

  test('가족 초대와 권한', async () => {
    const inv = await call(mom, 'invite_member', { relation: '아빠' })
    assert.match(inv.connector_url, /^http:\/\/placeholder\/mcp\//)
    const dadUrl = inv.connector_url.replace('http://placeholder', base)
    const dad = await connect(dadUrl)

    const fam = await call(dad, 'get_family')
    assert.equal(fam.me.relation, '아빠')
    assert.equal(fam.members.length, 2)

    // 아빠가 남긴 기록이 엄마에게도 보인다
    await call(dad, 'log_feeding', { method: 'formula', amount_ml: 100 })
    const st = await call(mom, 'get_status')
    assert.equal(st.last.feeding.recorded_by, '아빠')

    // 관리자가 아니면 초대할 수 없다
    const no = await call(dad, 'invite_member', { relation: '이모' })
    assert.match(no.error, /관리자/)

    // 보기만 권한
    const gInv = await call(mom, 'invite_member', { relation: '할머니', role: 'viewer' })
    const grandma = await connect(gInv.connector_url.replace('http://placeholder', base))
    assert.ok((await call(grandma, 'get_status')).baby)
    assert.match((await call(grandma, 'log_diaper', { pee: true, poo: false })).error, /보기만/)

    // 빼면 그 URL 은 더 이상 쓸 수 없다
    await call(mom, 'remove_member', { member_id: fam.members.find((m: { relation: string }) => m.relation === '아빠').id })
    await assert.rejects(connect(dadUrl))
    // 아빠가 남긴 기록의 작성자 표시는 남는다
    const after = await call(mom, 'get_status')
    assert.equal(after.last.feeding.recorded_by, '아빠 (가족에서 빠짐)')
    assert.equal((await call(mom, 'get_family')).members.length, 2)
  })

  test('잘못된 토큰은 401', async () => {
    const res = await fetch(`${base}/mcp/not-a-real-token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    })
    assert.equal(res.status, 401)
  })
})
