import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import express, { type Request, type Response } from 'express'

import { hashToken } from './auth.js'
import type { Ctx } from './domain/service.js'
import type { Store } from './store/index.js'
import { registerTools } from './tools.js'

export interface AppOptions {
  store: Store
  publicBaseUrl?: string
  now?: () => Date
}

export function buildMcpServer(ctx: Ctx) {
  const server = new McpServer(
    { name: 'babylog', version: '0.1.0' },
    {
      instructions: [
        `육아 기록 도구예요. 지금 연결된 사람은 '${ctx.family.name}'의 ${ctx.member.relation}입니다.`,
        `시각은 모두 ${ctx.family.timezone} 기준이에요. 사용자가 "아까", "20분 전"처럼 말하면 minutes_ago 나 at 으로 바꿔서 넘기세요.`,
        '기록을 남긴 뒤에는 무엇을 저장했는지 한 줄로 확인해 주세요. 시각이나 양이 애매하면 저장하기 전에 물어보세요.',
        '질문에 답할 때는 먼저 get_status 를 보고, 기간 통계는 get_daily_summary 를 쓰세요.',
        '의학적 판단이 필요해 보이면 소아과 상담을 권하세요.',
      ].join('\n'),
    },
  )
  registerTools(server, ctx)
  return server
}

/** 토큰 → 가족 구성원. URL 경로(/mcp/<토큰>) 또는 Authorization: Bearer <토큰> */
function tokenOf(req: Request) {
  const fromPath = req.params.token
  if (typeof fromPath === 'string' && fromPath) return fromPath
  const auth = req.headers.authorization
  return auth?.startsWith('Bearer ') ? auth.slice(7).trim() : undefined
}

export function buildApp(opts: AppOptions) {
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({ limit: '1mb' }))

  app.get('/', (_req, res) => {
    res.json({ name: 'babylog-mcp', ok: true })
  })

  const handle = async (req: Request, res: Response) => {
    const token = tokenOf(req)
    const who = token ? await opts.store.memberByTokenHash(hashToken(token)).catch(() => null) : null
    if (!who) {
      res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: '커넥터 URL이 올바르지 않거나 만료됐어요.' }, id: null })
      return
    }

    const ctx: Ctx = {
      store: opts.store,
      family: who.family,
      member: who.member,
      now: opts.now ?? (() => new Date()),
      publicBaseUrl: opts.publicBaseUrl,
    }

    // 상태 없는(stateless) 모드: 요청마다 서버와 트랜스포트를 새로 만든다.
    // 서버를 여러 대로 늘리거나 서버리스로 올려도 그대로 동작한다.
    const server = buildMcpServer(ctx)
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    res.on('close', () => {
      void transport.close()
      void server.close()
    })
    try {
      await server.connect(transport)
      await transport.handleRequest(req, res, req.body)
    } catch (e) {
      console.error(e)
      if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: '서버 오류' }, id: null })
    }
  }

  const notAllowed = (_req: Request, res: Response) => {
    res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null })
  }

  app.post('/mcp/:token', handle)
  app.post('/mcp', handle)
  app.get(['/mcp', '/mcp/:token'], notAllowed)
  app.delete(['/mcp', '/mcp/:token'], notAllowed)

  return app
}
