export interface SyncEnv {
  DB: D1Database
  USER_SYNC: DurableObjectNamespace
  BETTER_AUTH_SECRET?: string
  BETTER_AUTH_URL?: string
  APP_PROTOCOL?: string
  EMAIL_FROM?: string
  RESEND_API_KEY?: string
  ALLOW_DEV_MAGIC_LINK?: string
}
