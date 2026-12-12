import { betterAuth } from 'better-auth'
import { bearer, magicLink } from 'better-auth/plugins'
import { Kysely } from 'kysely'
import { D1Dialect } from 'kysely-d1'
import type { SyncEnv } from './env'

export interface CapturedMagicLink {
  email: string
  url: string
  token: string
}

async function sendViaResend(env: SyncEnv, email: string, url: string): Promise<void> {
  const from = env.EMAIL_FROM || 'Cooper Sync <sync@cooper.browser>'
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from,
      to: [email],
      subject: 'Sign in to Cooper Sync',
      html: [
        '<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;max-width:440px;margin:24px auto;color:#18181b;">',
        '<h2 style="margin:0 0 12px;font-size:20px;">Sign in to Cooper</h2>',
        '<p style="margin:0 0 20px;line-height:1.5;color:#52525b;">Click the button below to link this device to your encrypted Cooper Sync vault. This link expires in 10 minutes.</p>',
        `<p style="margin:0 0 24px;"><a href="${url}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:#18181b;color:#fff;text-decoration:none;font-weight:500;">Sign in to Cooper</a></p>`,
        `<p style="margin:0;font-size:12px;color:#71717a;word-break:break-all;">Or paste this link into Cooper Settings → Account &amp; Sync:<br>${url}</p>`,
        '</div>'
      ].join('')
    })
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Resend failed (${res.status}): ${text}`)
  }
}

export function createAuth(
  env: SyncEnv,
  baseURL: string,
  onMagicLink?: (link: CapturedMagicLink) => void
) {
  const secret = env.BETTER_AUTH_SECRET || 'cooper-local-dev-secret-change-in-production-32chars'
  const db = new Kysely({ dialect: new D1Dialect({ database: env.DB }) })

  return betterAuth({
    database: {
      db,
      type: 'sqlite'
    },
    baseURL,
    secret,
    trustedOrigins: [baseURL, 'http://127.0.0.1:8787', 'http://localhost:8787'],
    session: {
      expiresIn: 60 * 60 * 24 * 30, // 30 days
      updateAge: 60 * 60 * 24 // refresh daily
    },
    plugins: [
      bearer(),
      magicLink({
        expiresIn: 60 * 10, // 10 minutes
        async sendMagicLink({ email, url, token }) {
          onMagicLink?.({ email, url, token })
          if (env.RESEND_API_KEY) {
            await sendViaResend(env, email, url)
          } else {
            console.log(`[cooper-sync] Magic link for ${email}: ${url}`)
          }
        }
      })
    ]
  })
}
