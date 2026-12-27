import type { H3Event } from 'h3'
import type { User } from '@supabase/supabase-js'
import { isStaleAuthSessionMessage } from '~~/shared/auth/sessionErrors'
import { createServiceClient } from './supabase'

/**
 * Validate access token via Auth HTTP API (publishable key as apikey).
 * Avoids supabase-js server "Auth session missing!" when there is no local session.
 */
async function fetchAuthUser(accessToken: string): Promise<User> {
  const config = useRuntimeConfig()
  const url = (config.public.supabaseUrl as string || '').replace(/\/$/, '')
  const anonKey = config.public.supabaseAnonKey as string
  if (!url || !anonKey) {
    throw createError({
      statusCode: 500,
      statusMessage: 'Supabase public credentials are not configured',
    })
  }

  try {
    const user = await $fetch<User>(`${url}/auth/v1/user`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: anonKey,
      },
    })
    if (!user?.id) {
      throw createError({ statusCode: 401, statusMessage: 'Invalid session' })
    }
    return user
  } catch (err: unknown) {
    const e = (err ?? {}) as {
      statusCode?: number
      status?: number
      data?: { msg?: string; message?: string }
    }
    const statusCode = Number(e.statusCode ?? e.status ?? 401)
    const message = 'data' in e
      ? String(e.data?.msg || e.data?.message || '')
      : err instanceof Error
        ? err.message
        : ''
    const stale = isStaleAuthSessionMessage(message)
    const mappedStatus = stale || statusCode === 403 ? 401 : statusCode || 401
    throw createError({
      statusCode: mappedStatus,
      // Never leak raw Auth internals to the client toast.
      statusMessage: mappedStatus === 401 ? 'Invalid session' : message || 'Invalid session',
    })
  }
}

export async function requireAuthUser(event: H3Event): Promise<{
  user: User
  accessToken: string
  supabase: ReturnType<typeof createServiceClient>
}> {
  const header = getHeader(event, 'authorization')
  const accessToken = header?.replace(/^Bearer\s+/i, '').trim()
  if (!accessToken) {
    throw createError({ statusCode: 401, statusMessage: 'Authorization required' })
  }

  const user = await fetchAuthUser(accessToken)
  return {
    user,
    accessToken,
    supabase: createServiceClient(),
  }
}
