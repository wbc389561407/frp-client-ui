/**
 * Generate a URL-safe id from a display name.
 * "家庭穿透" -> "jiating", "Office-Tunnel" -> "office-tunnel"
 */
export function generateId(name: string): string {
  // Try to convert Chinese to pinyin-ish (simplified: use timestamp hash for non-ascii)
  const ascii = name.replace(/[^a-zA-Z0-9]/g, '').toLowerCase()
  if (ascii.length >= 2) {
    return ascii.substring(0, 20)
  }
  // Fall back to sanitized name + short hash
  const sanitized = name.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase()
  const hash = Math.abs(hashCode(name + Date.now())).toString(36).substring(0, 6)
  return `${sanitized || 'profile'}_${hash}`
}

function hashCode(str: string): number {
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i)
    hash = ((hash << 5) - hash) + char
    hash = hash & hash
  }
  return hash
}

/**
 * Sanitize a service id to be valid for Windows service names.
 * Only alphanumeric and underscore, max 256 chars.
 */
export function sanitizeServiceId(id: string): string {
  const cleaned = id.replace(/[^a-zA-Z0-9_]/g, '_')
  return `FrpClient_${cleaned.substring(0, 50)}`
}
