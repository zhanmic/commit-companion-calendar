import type { TenantConfig } from '../tenants/types'

/** Group and event/meet chips carried on an email “Open schedule” link. */
export interface ScheduleLinkPrefs {
  /** Known group ids in tenant order. Null when the link does not set groups. */
  groups: string[] | null
  showEvents: boolean | null
  showMeets: boolean | null
}

function parseFlag(value: string | null): boolean | null {
  if (value == null) return null
  const flag = value.trim().toLowerCase()
  if (flag === '1' || flag === 'true' || flag === 'yes') return true
  if (flag === '0' || flag === 'false' || flag === 'no') return false
  return null
}

/**
 * Read `?groups=&events=&meets=` from a schedule link.
 * Group ids are the subscription’s groups (comma-separated). Unknown ids are
 * dropped. Returns null when the link does not name a selection.
 */
export function readScheduleLinkPrefs(
  search: string,
  tenant: TenantConfig,
): ScheduleLinkPrefs | null {
  const raw = search.startsWith('?') ? search.slice(1) : search
  const params = new URLSearchParams(raw)
  const hasGroups = params.has('groups')
  const showEvents = parseFlag(params.get('events'))
  const showMeets = parseFlag(params.get('meets'))
  if (!hasGroups && showEvents == null && showMeets == null) return null

  let groups: string[] | null = null
  if (hasGroups) {
    const allowed = new Set(tenant.groups.map((group) => group.id))
    const asked = new Set(
      (params.get('groups') ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter((id) => allowed.has(id)),
    )
    if (asked.size > 0) {
      groups = tenant.groups
        .map((group) => group.id)
        .filter((id) => asked.has(id))
    }
  }

  if (!groups && showEvents == null && showMeets == null) return null
  return { groups, showEvents, showMeets }
}
