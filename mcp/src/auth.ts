import { createHash, randomBytes } from 'node:crypto'

/**
 * 가족 구성원마다 비밀 토큰을 하나씩 준다. 토큰은 커넥터 URL 안에 들어간다:
 *   https://<서버>/mcp/<토큰>
 * DB에는 SHA-256 해시만 저장하므로, 토큰을 잃어버리면 새로 발급해야 한다.
 */
export function newToken() {
  return randomBytes(24).toString('base64url')
}

export function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export function connectorUrl(baseUrl: string, token: string) {
  return `${baseUrl.replace(/\/+$/, '')}/mcp/${token}`
}
