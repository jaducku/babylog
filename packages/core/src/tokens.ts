import { createHash, randomBytes } from "node:crypto";
import { AuthError, type User } from "./auth.js";
import { sql } from "./db.js";
import { UserError } from "./repo.js";

/**
 * Personal access tokens: a person makes one in the web app and puts it in a program that cannot go
 * through the login page (Claude Code, a script), which then acts as that person on the service MCP
 * server. We keep only a hash, so a token can be shown once and never again.
 */
export const TOKEN_PREFIX = "blp_";
/** How long a token may last, in days. There is none without an end. */
export const TOKEN_DAYS = [30, 90, 365] as const;
export const MAX_TOKENS = 10;

/** The token has 256 random bits, so a plain hash is enough: there is nothing to guess. */
const digest = (token: string) => createHash("sha256").update(token).digest();

export interface TokenInfo {
  id: string;
  name: string;
  /** Its last characters, to tell tokens apart. */
  hint: string;
  created_on: string;
  expires_on: string;
  last_used: string | null;
  expired: boolean;
}

/** Make a token. The returned text is the only copy. */
export async function createToken(user: User, opts: { name: string; days: number }): Promise<string> {
  const name = opts.name.trim().slice(0, 40);
  if (!name) throw new UserError("TOKEN_NAME", "토큰 이름을 넣어 주세요.");
  if (!TOKEN_DAYS.some((d) => d === opts.days)) throw new UserError("TOKEN_DAYS", "토큰 기간을 골라 주세요.");
  const token = TOKEN_PREFIX + randomBytes(32).toString("base64url");
  const made = await sql`
    insert into personal_tokens (user_id, name, token_hash, hint, expires_at)
    select ${user.id}, ${name}, ${digest(token)}, ${token.slice(-4)}, now() + ${opts.days} * interval '1 day'
    where (select count(*) from personal_tokens where user_id = ${user.id} and expires_at > now()) < ${MAX_TOKENS}`;
  if (made.count === 0) throw new UserError("TOKEN_LIMIT", `토큰은 ${MAX_TOKENS}개까지 만들 수 있습니다.`);
  return token;
}

/** The person's tokens, newest first; expired ones too, so it is clear why a program stopped working. */
export async function listTokens(user: User, timezone: string): Promise<TokenInfo[]> {
  return sql<TokenInfo[]>`
    select id, name, hint, expires_at <= now() as expired,
      to_char(created_at at time zone ${timezone}, 'YYYY-MM-DD') as created_on,
      to_char(expires_at at time zone ${timezone}, 'YYYY-MM-DD') as expires_on,
      to_char(last_used_at at time zone ${timezone}, 'YYYY-MM-DD HH24:MI') as last_used
    from personal_tokens where user_id = ${user.id} order by created_at desc`;
}

export async function revokeToken(user: User, id: string): Promise<void> {
  await sql`delete from personal_tokens where id::text = ${id} and user_id = ${user.id}`;
}

/**
 * The person a token stands for. `isActive` asks Keycloak whether the account may still log in:
 * a token does not go through Keycloak, so a suspended account would otherwise keep its access.
 */
export async function userFromPersonalToken(token: string, isActive: (sub: string) => Promise<boolean>): Promise<User> {
  const [row] = await sql<(User & { token_id: string })[]>`
    select t.id as token_id, u.id, u.sub, u.email, u.name
    from personal_tokens t join users u on u.id = t.user_id
    where t.token_hash = ${digest(token)} and t.expires_at > now()`;
  if (!row) throw new AuthError("personal token unknown or expired");
  const { token_id, ...user } = row;
  if (!(await isActive(user.sub))) throw new AuthError("personal token of an inactive account");
  // Not on every call: a program may make many in a row.
  const used = await sql`
    update personal_tokens set last_used_at = now()
    where id = ${token_id} and (last_used_at is null or last_used_at < now() - interval '1 minute')`;
  if (used.count) await sql`update users set last_seen_at = now() where id = ${user.id}`;
  return user;
}
