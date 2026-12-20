// Sessão de administrador assinada com HMAC (Web Crypto: funciona no proxy e no servidor).
// Formato do cookie: "<expiraEmMs>.<assinaturaHex>". Sem ADMIN_SECRET_KEY, o admin fica bloqueado.

export const ADMIN_COOKIE = 'admin_session'
export const ADMIN_SESSION_MAX_AGE = 60 * 60 * 24 * 7 // 7 dias, em segundos

function getSecret(): string | null {
  const secret = process.env.ADMIN_SECRET_KEY
  return secret && secret.length >= 12 ? secret : null
}

async function hmac(message: string, secret: string) {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(`admin-session:${secret}`),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message))
  return Array.from(new Uint8Array(sig), b => b.toString(16).padStart(2, '0')).join('')
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export function isAdminConfigured() {
  return getSecret() !== null
}

export async function checkAdminPassword(password: string) {
  const secret = getSecret()
  if (!secret) return false
  // Compara os HMACs (mesmo tamanho), evitando vazar informação pelo tempo de resposta.
  return safeEqual(await hmac(`pw:${password}`, secret), await hmac(`pw:${secret}`, secret))
}

export async function createAdminSessionValue() {
  const secret = getSecret()
  if (!secret) throw new Error('ADMIN_SECRET_KEY não configurada.')
  const expires = Date.now() + ADMIN_SESSION_MAX_AGE * 1000
  return `${expires}.${await hmac(String(expires), secret)}`
}

export async function isAdminSession(value: string | undefined | null) {
  const secret = getSecret()
  if (!secret || !value) return false
  const [expires, signature] = value.split('.')
  if (!expires || !signature || !/^\d+$/.test(expires)) return false
  if (Number(expires) < Date.now()) return false
  return safeEqual(signature, await hmac(expires, secret))
}
