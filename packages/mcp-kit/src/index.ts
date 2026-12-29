import { NodeStreamableHTTPServerTransport } from "@modelcontextprotocol/node";
import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { CallAudit, clientName, logError } from "@babylog/core/audit";
import { AuthError, userFromToken, verifyToken, type User } from "@babylog/core/auth";
import { UserError } from "@babylog/core/repo";
import { TOKEN_PREFIX } from "@babylog/core/tokens";
import { Router, type Request, type Response } from "express";
import { decodeJwt, type JWTPayload } from "jose";

/** The token is valid but its holder may not use this server (e.g. not an operator). */
export class Forbidden extends Error {}

export interface McpEndpoint {
  /** Public base URL of the server; the MCP endpoint (and token audience) is `${publicUrl}/mcp`. */
  publicUrl: string;
  /** Keycloak realm issuer. */
  issuer: string;
  /** Shown by clients on the consent / connect screen. */
  resourceName: string;
  /** Client scopes clients should request. */
  scopes: string[];
  /** Extra check on a verified token; throw Forbidden to refuse. */
  authorize?: (payload: JWTPayload) => void;
  /**
   * Accept personal access tokens besides Keycloak's: the user a token stands for, or AuthError.
   * Without it they are refused like any other unknown token.
   */
  personalToken?: (token: string) => Promise<User>;
  /** A fresh MCP server bound to this user for every request (stateless). */
  createServer: (user: User, audit: CallAudit | null) => McpServer;
}

/**
 * /mcp and the OAuth protected resource metadata (RFC 9728) for one MCP server, with CORS
 * for browser-based clients. Expects express.json() to have parsed the body.
 */
export function mcpRouter(ep: McpEndpoint): Router {
  const router = Router();
  const resourceUrl = `${ep.publicUrl}/mcp`;
  const resourceMetadataUrl = `${ep.publicUrl}/.well-known/oauth-protected-resource/mcp`;

  // Let browser-based MCP clients read the auth challenge.
  router.use(["/mcp", "/.well-known"], (req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version");
    res.setHeader("Access-Control-Expose-Headers", "WWW-Authenticate, Mcp-Session-Id");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    if (req.method === "OPTIONS") return void res.sendStatus(204);
    next();
  });

  const protectedResource = {
    resource: resourceUrl,
    authorization_servers: [ep.issuer],
    // Claude registers its client with exactly these scopes. Keycloak's DCR policy
    // rejects "openid" (not a client scope); profile/email put name and email in the token.
    scopes_supported: ep.scopes,
    bearer_methods_supported: ["header"],
    resource_name: ep.resourceName,
  };
  // RFC 9728: path-inserted form for /mcp, plus the root form some clients try.
  router.get(["/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-protected-resource"], (_req, res) => {
    res.json(protectedResource);
  });

  function challenge(res: Response, error?: "invalid_token") {
    // RFC 6750 §3.1: no error code when the request simply carried no token.
    const params = [
      ...(error ? [`error="${error}"`, `error_description="The access token is invalid or expired"`] : []),
      `resource_metadata="${resourceMetadataUrl}"`,
      `scope="${ep.scopes.join(" ")}"`,
    ];
    res
      .status(401)
      .set("WWW-Authenticate", `Bearer ${params.join(", ")}`)
      .json({ error: error ?? "unauthorized", error_description: error ? "The access token is invalid or expired" : "Authorization required" });
  }

  /**
   * Why a token was refused, with only the claims that decide it (audience, client, scopes, realm roles,
   * expiry): never the subject, name or email.
   */
  function logRejected(token: string, err: Error) {
    let claims: JWTPayload = {};
    try {
      claims = decodeJwt(token);
    } catch {}
    const roles = (claims.realm_access as { roles?: unknown } | undefined)?.roles;
    console.warn(
      JSON.stringify({
        level: "warn",
        context: "mcp auth rejected",
        reason: err instanceof Forbidden ? "forbidden" : err.message,
        aud: claims.aud,
        azp: claims.azp,
        scope: claims.scope,
        roles: Array.isArray(roles) ? roles : null,
        expiresIn: typeof claims.exp === "number" ? claims.exp - Math.floor(Date.now() / 1000) : null,
      }),
    );
  }

  async function handle(req: Request, res: Response) {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) return challenge(res);

    const token = header.slice(7).trim();
    let user: User;
    try {
      if (ep.personalToken && token.startsWith(TOKEN_PREFIX)) {
        user = await ep.personalToken(token);
      } else {
        const payload = await verifyToken(token, resourceUrl);
        ep.authorize?.(payload);
        user = await userFromToken(payload);
      }
    } catch (err) {
      if (err instanceof AuthError || err instanceof Forbidden) logRejected(token, err);
      if (err instanceof AuthError) return challenge(res, "invalid_token");
      if (err instanceof Forbidden) {
        return void res
          .status(403)
          .set("WWW-Authenticate", `Bearer error="insufficient_scope", resource_metadata="${resourceMetadataUrl}"`)
          .json({ error: "forbidden", error_description: err.message });
      }
      throw err;
    }

    // Audit tool calls (metadata only). Calls the SDK rejects before our handler runs
    // (bad arguments, unknown tool) are recorded as "rejected" once the response is sent.
    const message = Array.isArray(req.body) ? req.body[0] : req.body;
    const audit =
      message?.method === "tools/call" && typeof message.params?.name === "string"
        ? new CallAudit(user.id, message.params.name, clientName(req.headers["user-agent"]))
        : null;
    res.on("finish", () => audit?.record("rejected", "INVALID_REQUEST"));

    const server = ep.createServer(user, audit);
    const transport = new NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  }

  router.post("/mcp", (req, res) => {
    handle(req, res).catch((err) => {
      logError("mcp request", err);
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null });
      }
    });
  });
  // Stateless server: no SSE stream or session to resume or delete.
  router.all("/mcp", (_req, res) => {
    res.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed" }, id: null });
  });
  return router;
}

export function ok(text: string, structuredContent?: Record<string, unknown>): CallToolResult {
  return { content: [{ type: "text", text }], ...(structuredContent ? { structuredContent } : {}) };
}

/**
 * The result of a tool that has no screen. Some programs hand the model only structuredContent when
 * there is one, so what is said (a change since last time, a likely double, what to do next) is in it too.
 */
export function say(text: string, data: Record<string, unknown> = {}): CallToolResult {
  return ok(text, { text, ...data });
}

/**
 * Wrap tool handlers: domain errors (UserError) become tool errors the model can read,
 * anything else a generic message, and each outcome is audited (code only, never the message).
 */
export function guarded(audit: CallAudit | null) {
  return function guard<A>(fn: (args: A) => Promise<CallToolResult>) {
    return async (args: A): Promise<CallToolResult> => {
      try {
        const result = await fn(args);
        audit?.record("ok");
        return result;
      } catch (err) {
        if (err instanceof UserError) {
          audit?.record("user_error", err.code);
          return { isError: true, content: [{ type: "text", text: err.message }] };
        }
        audit?.record("server_error", "INTERNAL");
        logError(`tool ${audit?.tool ?? "?"}`, err);
        return { isError: true, content: [{ type: "text", text: "서버 오류가 발생했습니다. 잠시 후 다시 시도하세요." }] };
      }
    };
  };
}
