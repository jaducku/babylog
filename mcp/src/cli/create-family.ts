/**
 * 가족을 처음 만들고 관리자(나)의 커넥터 URL 을 출력한다.
 *
 *   npm run create-family -- --baby 하린 --birth 2026-10-25 --sex girl --me 엄마
 *
 * 필요한 환경 변수: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (mcp/.env 에 넣어 두면 자동으로 읽는다)
 * PUBLIC_BASE_URL 이 없으면 http://localhost:8787 로 URL 을 만든다.
 */
import '../env.js'

import { parseArgs } from 'node:util'

import { storeFromEnv } from '../store/index.js'
import { createFamily } from './seed.js'

const { values } = parseArgs({
  options: {
    baby: { type: 'string' },
    birth: { type: 'string' },
    sex: { type: 'string' },
    me: { type: 'string', default: '엄마' },
    timezone: { type: 'string', default: 'Asia/Seoul' },
    'feed-interval': { type: 'string' },
  },
})

if (!values.baby || !values.birth || !/^\d{4}-\d{2}-\d{2}$/.test(values.birth)) {
  console.error('사용법: npm run create-family -- --baby 하린 --birth 2026-10-25 [--sex girl|boy] [--me 엄마] [--feed-interval 180]')
  process.exit(1)
}
if (values.sex && values.sex !== 'girl' && values.sex !== 'boy') {
  console.error('--sex 는 girl 또는 boy')
  process.exit(1)
}

const { store, kind } = storeFromEnv()
if (kind !== 'supabase') {
  console.error('SUPABASE_URL 과 SUPABASE_SERVICE_ROLE_KEY 를 설정해 주세요.')
  process.exit(1)
}
// 배포 전에는 내 PC 주소로 만든다. URL 의 토큰은 주소가 바뀌어도 그대로 쓸 수 있다.
const baseUrl = process.env.PUBLIC_BASE_URL ?? `http://localhost:${process.env.PORT ?? 8787}`

const r = await createFamily(store, baseUrl, {
  babyName: values.baby,
  birthDate: values.birth,
  sex: (values.sex as 'girl' | 'boy' | undefined) ?? null,
  relation: values.me!,
  timezone: values.timezone,
  feedIntervalMin: values['feed-interval'] ? Number(values['feed-interval']) : null,
})

console.log(`'${r.family.name}' 가족을 만들었어요.`)
console.log(`\n${r.member.relation}님의 커넥터 URL (다시 볼 수 없으니 저장해 두세요):\n${r.url}\n`)
console.log('Claude 앱 → 설정 → 커넥터 → 커스텀 커넥터 추가 → 이 URL 붙여넣기')
