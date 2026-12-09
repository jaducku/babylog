// mcp/.env 가 있으면 읽어서 process.env 에 넣는다 (이미 설정된 값은 그대로 둔다)
try {
  process.loadEnvFile('.env')
} catch {
  // .env 없음 — 환경 변수만 쓴다
}
