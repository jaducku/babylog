import './env.js'
import { buildApp } from './server.js'
import { storeFromEnv } from './store/index.js'

const port = Number(process.env.PORT ?? 8787)
const { store, kind } = storeFromEnv()
const publicBaseUrl = process.env.PUBLIC_BASE_URL || `http://localhost:${port}`

if (kind === 'memory') {
  console.warn('⚠ SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY 가 없어 메모리 저장소로 실행해요. 재시작하면 기록이 사라져요.')
  // 바로 써 볼 수 있게 체험용 가족을 하나 만든다
  const { seedDemoFamily } = await import('./cli/seed.js')
  const { url } = await seedDemoFamily(store, publicBaseUrl)
  console.log(`체험용 커넥터 URL: ${url}`)
}

buildApp({ store, publicBaseUrl }).listen(port, () => {
  console.log(`babylog MCP 서버: ${publicBaseUrl} (저장소: ${kind})`)
})
