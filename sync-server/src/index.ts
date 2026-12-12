import { Hono } from 'hono'
import { cors } from 'hono/cors'
import type { SyncDeviceInfo } from '../../src/shared/sync'
import { createAuth, type CapturedMagicLink } from './auth'
import type { SyncEnv } from './env'

export { UserSyncDO } from './user-sync-do'

interface AuthedUser {
  id: string
  email: string
  name: string
  sessionToken: string
}

const app = new Hono<{ Bindings: SyncEnv; Variables: { user: AuthedUser } }>()

app.use(
  '*',
  cors({
    origin: '*',
    allowHeaders: ['Content-Type', 'Authorization', 'X-Cooper-Device-Id'],
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    exposeHeaders: ['set-auth-token']
  })
)

function resolveBaseUrl(env: SyncEnv, reqUrl: string): string {
  if (env.BETTER_AUTH_URL) return env.BETTER_AUTH_URL.replace(/\/+$/, '')
  const u = new URL(reqUrl)
  return `${u.protocol}//${u.host}`
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

app.get('/health', (c) => c.json({ ok: true, service: 'cooper-sync-server' }))

/**
 * Convenience endpoint for Cooper's desktop client: requests a Better Auth magic link
 * pointed at `/auth/cooper-callback` and, when running locally with ALLOW_DEV_MAGIC_LINK=true
 * and no RESEND_API_KEY, returns `devMagicLinkUrl` so local development works without SMTP.
 */
app.post('/api/magic-link/request', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { email?: string; name?: string }
  const email = (body.email ?? '').trim().toLowerCase()
  if (!email || !email.includes('@')) {
    return c.json({ error: 'Please enter a valid email address.' }, 400)
  }

  const baseURL = resolveBaseUrl(c.env, c.req.url)
  let captured: CapturedMagicLink | null = null
  const auth = createAuth(c.env, baseURL, (link) => {
    captured = link
  })

  const callbackURL = `${baseURL}/auth/cooper-callback`
  const req = new Request(`${baseURL}/api/auth/sign-in/magic-link`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email,
      name: body.name || email.split('@')[0],
      callbackURL
    })
  })
  const res = await auth.handler(req)
  if (!res.ok) {
    const errText = await res.text().catch(() => 'Could not send magic link')
    return c.json({ error: errText }, res.status as 400)
  }

  const allowDev = c.env.ALLOW_DEV_MAGIC_LINK === 'true' && !c.env.RESEND_API_KEY
  return c.json({
    ok: true,
    email,
    devMagicLinkUrl: allowDev && captured ? (captured as CapturedMagicLink).url : null
  })
})

/**
 * Direct token exchange for desktop clients when the user pastes a magic link URL
 * (or clicks "Complete local dev sign-in") directly inside Cooper.
 */
app.post('/api/magic-link/exchange', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { token?: string }
  const token = (body.token ?? '').trim()
  if (!token) return c.json({ error: 'Missing magic link token' }, 400)

  const baseURL = resolveBaseUrl(c.env, c.req.url)
  const auth = createAuth(c.env, baseURL)
  const verifyUrl = `${baseURL}/api/auth/magic-link/verify?token=${encodeURIComponent(token)}`
  const res = await auth.handler(new Request(verifyUrl, { method: 'GET' }))

  const authToken = res.headers.get('set-auth-token')
  if (authToken) {
    const sessionRes = await auth.api.getSession({
      headers: new Headers({ Authorization: `Bearer ${authToken}` })
    })
    if (sessionRes?.user) {
      return c.json({
        token: authToken,
        user: {
          id: sessionRes.user.id,
          email: sessionRes.user.email,
          name: sessionRes.user.name
        }
      })
    }
  }

  // Fallback: extract session from Set-Cookie header returned by verify.
  const setCookie = res.headers.get('set-cookie')
  if (setCookie) {
    const cookiePair = setCookie.split(';')[0]
    const sessionRes = await auth.api.getSession({
      headers: new Headers({ Cookie: cookiePair })
    })
    if (sessionRes?.user && sessionRes.session?.token) {
      return c.json({
        token: sessionRes.session.token,
        user: {
          id: sessionRes.user.id,
          email: sessionRes.user.email,
          name: sessionRes.user.name
        }
      })
    }
  }

  return c.json({ error: 'Magic link is invalid or has expired.' }, 401)
})

/**
 * Browser landing page after clicking a magic link in email.
 * Redirects to `cooper://auth?token=...` and offers a copyable fallback token.
 */
app.get('/auth/cooper-callback', async (c) => {
  const baseURL = resolveBaseUrl(c.env, c.req.url)
  const auth = createAuth(c.env, baseURL)
  const session = await auth.api.getSession({ headers: c.req.raw.headers })
  if (!session?.user || !session.session?.token) {
    return c.html(
      `<!doctype html><html><body style="font-family:-apple-system,sans-serif;max-width:440px;margin:64px auto;padding:0 16px;color:#18181b;">
        <h2>Sign-in link expired</h2>
        <p style="color:#52525b;">Request a fresh magic link from Cooper Settings → Account &amp; Sync.</p>
      </body></html>`,
      401
    )
  }

  const proto = c.env.APP_PROTOCOL || 'cooper'
  const token = session.session.token
  const deepLink = `${proto}://auth?token=${encodeURIComponent(token)}`
  const safeDeepLink = escapeHtml(deepLink)
  const safeToken = escapeHtml(token)
  const safeEmail = escapeHtml(session.user.email)

  return c.html(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Signed in to Cooper</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background:#f8f8f6; color:#18181b; margin:0; display:grid; place-items:center; min-height:100vh; }
    .card { background:#fff; border:1px solid #e4e4e7; border-radius:14px; padding:28px; max-width:420px; width:calc(100% - 32px); box-shadow:0 8px 30px rgba(0,0,0,.05); }
    h1 { margin:0 0 8px; font-size:20px; }
    p { margin:0 0 18px; color:#52525b; font-size:14px; line-height:1.5; }
    .btn { display:inline-block; background:#18181b; color:#fff; text-decoration:none; padding:10px 16px; border-radius:8px; font-size:14px; font-weight:500; border:none; cursor:pointer; }
    .btn-ghost { background:#f4f4f5; color:#18181b; margin-left:8px; }
    .code { margin-top:16px; padding:10px; background:#f4f4f5; border-radius:8px; font-family:ui-monospace,SFMono-Regular,monospace; font-size:12px; word-break:break-all; color:#3f3f46; }
  </style>
</head>
<body>
  <div class="card">
    <h1>You’re signed in</h1>
    <p>Signed in as <strong>${safeEmail}</strong>. Opening Cooper…</p>
    <div>
      <a class="btn" href="${safeDeepLink}">Open Cooper</a>
      <button class="btn btn-ghost" onclick="navigator.clipboard.writeText('${safeToken}');this.textContent='Copied'">Copy sign-in token</button>
    </div>
    <div class="code">${safeToken}</div>
    <p style="margin-top:12px;margin-bottom:0;font-size:12px;">If Cooper didn’t open automatically, copy the token above and paste it into Settings → Account &amp; Sync.</p>
  </div>
  <script>window.location.href = ${JSON.stringify(deepLink)};</script>
</body>
</html>`)
})

/** Pass all Better Auth endpoints directly to Better Auth. */
app.all('/api/auth/*', async (c) => {
  const baseURL = resolveBaseUrl(c.env, c.req.url)
  const auth = createAuth(c.env, baseURL)
  return auth.handler(c.req.raw)
})

/** Authenticated middleware for /api/me, /api/devices/*, and /api/sync/* */
async function authenticate(env: SyncEnv, reqUrl: string, headers: Headers): Promise<AuthedUser | null> {
  const baseURL = resolveBaseUrl(env, reqUrl)
  const auth = createAuth(env, baseURL)
  const session = await auth.api.getSession({ headers })
  if (!session?.user || !session.session) return null

  const deviceId = headers.get('X-Cooper-Device-Id')
  if (deviceId) {
    const dev = await env.DB.prepare(
      'SELECT revoked_at FROM sync_device WHERE id = ? AND user_id = ?'
    )
      .bind(deviceId, session.user.id)
      .first<{ revoked_at: number | null }>()
    if (dev?.revoked_at) return null
  }

  return {
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
    sessionToken: session.session.token
  }
}

app.use('/api/me', async (c, next) => {
  const user = await authenticate(c.env, c.req.url, c.req.raw.headers)
  if (!user) return c.json({ error: 'Unauthorized' }, 401)
  c.set('user', user)
  await next()
})

app.use('/api/devices/*', async (c, next) => {
  const user = await authenticate(c.env, c.req.url, c.req.raw.headers)
  if (!user) return c.json({ error: 'Unauthorized' }, 401)
  c.set('user', user)
  await next()
})

app.use('/api/devices', async (c, next) => {
  const user = await authenticate(c.env, c.req.url, c.req.raw.headers)
  if (!user) return c.json({ error: 'Unauthorized' }, 401)
  c.set('user', user)
  await next()
})

app.use('/api/sync/*', async (c, next) => {
  // Support ?token=... on WebSocket upgrades since some WS clients can't send custom headers cleanly.
  const headers = new Headers(c.req.raw.headers)
  const qsToken = c.req.query('token')
  if (!headers.get('Authorization') && qsToken) {
    headers.set('Authorization', `Bearer ${qsToken}`)
  }
  const qsDevice = c.req.query('deviceId')
  if (!headers.get('X-Cooper-Device-Id') && qsDevice) {
    headers.set('X-Cooper-Device-Id', qsDevice)
  }
  const user = await authenticate(c.env, c.req.url, headers)
  if (!user) return c.json({ error: 'Unauthorized' }, 401)
  c.set('user', user)
  await next()
})

function userStub(env: SyncEnv, userId: string): DurableObjectStub {
  return env.USER_SYNC.get(env.USER_SYNC.idFromName(userId))
}

async function listUserDevices(env: SyncEnv, userId: string): Promise<SyncDeviceInfo[]> {
  const res = await env.DB.prepare(
    `SELECT id, name, platform, created_at, last_seen_at
     FROM sync_device
     WHERE user_id = ? AND revoked_at IS NULL
     ORDER BY last_seen_at DESC`
  )
    .bind(userId)
    .all<{
      id: string
      name: string
      platform: string
      created_at: number
      last_seen_at: number
    }>()

  return (res.results ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    platform: r.platform,
    createdAt: Number(r.created_at),
    lastSeenAt: Number(r.last_seen_at)
  }))
}

app.get('/api/me', async (c) => {
  const user = c.get('user')
  const devices = await listUserDevices(c.env, user.id)
  return c.json({
    user: { id: user.id, email: user.email, name: user.name },
    devices
  })
})

app.get('/api/devices', async (c) => {
  const user = c.get('user')
  const devices = await listUserDevices(c.env, user.id)
  return c.json({ devices })
})

app.post('/api/devices/register', async (c) => {
  const user = c.get('user')
  const body = (await c.req.json().catch(() => ({}))) as {
    id?: string
    name?: string
    platform?: string
  }
  const id = (body.id ?? '').trim()
  if (!id) return c.json({ error: 'Missing device id' }, 400)
  const name = (body.name ?? 'Cooper Device').trim().slice(0, 80)
  const platform = (body.platform ?? 'unknown').trim().slice(0, 32)
  const now = Date.now()

  await c.env.DB.prepare(
    `INSERT INTO sync_device (id, user_id, name, platform, created_at, last_seen_at, revoked_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       platform = excluded.platform,
       last_seen_at = excluded.last_seen_at,
       revoked_at = NULL
     WHERE sync_device.user_id = excluded.user_id`
  )
    .bind(id, user.id, name, platform, now, now)
    .run()

  const devices = await listUserDevices(c.env, user.id)
  return c.json({ ok: true, devices })
})

app.delete('/api/devices/:id', async (c) => {
  const user = c.get('user')
  const deviceId = c.req.param('id')
  await c.env.DB.prepare(
    'UPDATE sync_device SET revoked_at = ? WHERE id = ? AND user_id = ?'
  )
    .bind(Date.now(), deviceId, user.id)
    .run()
  const devices = await listUserDevices(c.env, user.id)
  return c.json({ ok: true, devices })
})

app.get('/api/sync/vault', async (c) => {
  const user = c.get('user')
  return userStub(c.env, user.id).fetch('https://user-sync.internal/vault', { method: 'GET' })
})

app.put('/api/sync/vault', async (c) => {
  const user = c.get('user')
  const body = await c.req.text()
  return userStub(c.env, user.id).fetch('https://user-sync.internal/vault', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body
  })
})

app.post('/api/sync/push', async (c) => {
  const user = c.get('user')
  const deviceId = c.req.header('X-Cooper-Device-Id')
  if (deviceId) {
    void c.env.DB.prepare('UPDATE sync_device SET last_seen_at = ? WHERE id = ? AND user_id = ?')
      .bind(Date.now(), deviceId, user.id)
      .run()
  }
  const body = await c.req.text()
  return userStub(c.env, user.id).fetch('https://user-sync.internal/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body
  })
})

app.get('/api/sync/pull', async (c) => {
  const user = c.get('user')
  const since = c.req.query('since') ?? '0'
  const limit = c.req.query('limit') ?? '500'
  return userStub(c.env, user.id).fetch(
    `https://user-sync.internal/pull?since=${encodeURIComponent(since)}&limit=${encodeURIComponent(limit)}`,
    { method: 'GET' }
  )
})

app.get('/api/sync/ws', async (c) => {
  const user = c.get('user')
  const deviceId = c.req.query('deviceId') || c.req.header('X-Cooper-Device-Id') || 'unknown'
  return userStub(c.env, user.id).fetch(
    new Request(`https://user-sync.internal/ws?deviceId=${encodeURIComponent(deviceId)}`, {
      headers: c.req.raw.headers
    })
  )
})

export default app
