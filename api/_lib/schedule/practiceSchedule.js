/**
 * Commit `website-practice-schedule` → concrete practice occurrences.
 *
 * Official team calendars merge this feed with website-data-2b events.
 * Slots are weekly (days Sun=0…Sat=6) inside a season window; overrides are
 * dated add / remove / modify rows with local HH:mm wall times.
 */
import { fromZonedTime, toZonedTime } from 'date-fns-tz'

/** Prefer short pool labels when Commit stores the long venue name. */
const LOCATION_SHORT_NAMES = {
  'Bethlehem High School': 'BHS',
  'Bethlehem Middle School': 'BMS',
  'Siena University': 'Siena',
  'Elm Park': 'Elm Ave',
  'Bethlehem Central High School': 'BCHS',
  'Bethlehem Central Middle School': 'BCMS',
}

function parseHm(value) {
  if (typeof value !== 'string') return null
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/)
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return null
  }
  return { hours, minutes }
}

function localInstant(dayKey, hm, timeZone) {
  const year = Number(dayKey.slice(0, 4))
  const month = Number(dayKey.slice(5, 7))
  const day = Number(dayKey.slice(8, 10))
  if (!year || !month || !day || !hm) return null
  return fromZonedTime(
    new Date(year, month - 1, day, hm.hours, hm.minutes, 0, 0),
    timeZone,
  )
}

function dayKeyInZone(date, timeZone) {
  const zoned = toZonedTime(date, timeZone)
  const yyyy = String(zoned.getFullYear())
  const mm = String(zoned.getMonth() + 1).padStart(2, '0')
  const dd = String(zoned.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

function shiftDayKey(dayKey, deltaDays) {
  const year = Number(dayKey.slice(0, 4))
  const month = Number(dayKey.slice(5, 7))
  const day = Number(dayKey.slice(8, 10))
  const utc = new Date(Date.UTC(year, month - 1, day + deltaDays))
  const yyyy = String(utc.getUTCFullYear())
  const mm = String(utc.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(utc.getUTCDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

function weekdayFromDayKey(dayKey) {
  const year = Number(dayKey.slice(0, 4))
  const month = Number(dayKey.slice(5, 7))
  const day = Number(dayKey.slice(8, 10))
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay()
}

function resolveLocationName(locationKey, locationsByKey) {
  if (!locationKey) return null
  const raw = locationsByKey.get(locationKey)
  if (!raw) return null
  if (Object.prototype.hasOwnProperty.call(LOCATION_SHORT_NAMES, raw)) {
    return LOCATION_SHORT_NAMES[raw]
  }
  // Team HQ name is not a useful pool label.
  if (/dolfins|dolphins|swim\s*club$/i.test(raw) && !/academy|high|middle|siena|elm/i.test(raw)) {
    return null
  }
  return raw
}

function practiceDedupeKey(occ, timeZone) {
  const day = dayKeyInZone(occ.start, timeZone)
  const groups = (occ.subTeams ?? []).slice().sort().join(',')
  return `${day}|${occ.start.getTime()}|${occ.end.getTime()}|${groups}`
}

/**
 * Expand Commit practice-schedule rows into practice occurrences in
 * [rangeStart, rangeEnd).
 */
export function expandPracticeSchedules(
  practiceSchedule,
  rangeStart,
  rangeEnd,
  options,
) {
  const timeZone = options.timeZone
  const parsePractice = options.parsePractice
  const practiceNameFormat = options.practiceNameFormat
  const locationsByKey = new Map(
    (practiceSchedule?.locations ?? []).map((loc) => [loc.key, loc.name]),
  )
  const results = []

  for (const entry of practiceSchedule?.schedules ?? []) {
    const schedule = entry?.schedule
    if (!schedule) continue
    const title = String(entry.title || 'Practice').trim() || 'Practice'
    const sourceKey = entry.sourceKey || entry._id || title
    const seasonStart = new Date(schedule.startDate)
    const seasonEnd = new Date(schedule.endDate)
    if (Number.isNaN(seasonStart.getTime()) || Number.isNaN(seasonEnd.getTime())) {
      continue
    }

    const windowStart =
      rangeStart.getTime() > seasonStart.getTime() ? rangeStart : seasonStart
    const windowEnd =
      rangeEnd.getTime() < seasonEnd.getTime() ? rangeEnd : seasonEnd
    if (windowStart >= windowEnd) continue

    const slots = Array.isArray(schedule.slots) ? schedule.slots : []
    const overrides = Array.isArray(schedule.overrides) ? schedule.overrides : []
    const overridesByDate = new Map()
    for (const override of overrides) {
      const date = typeof override?.date === 'string' ? override.date : ''
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
      if (!overridesByDate.has(date)) overridesByDate.set(date, [])
      overridesByDate.get(date).push(override)
    }

    let dayKey = dayKeyInZone(windowStart, timeZone)
    const endKey = dayKeyInZone(
      new Date(windowEnd.getTime() - 1),
      timeZone,
    )
    let guard = 0
    while (dayKey <= endKey && guard < 800) {
      guard += 1
      const dayOverrides = overridesByDate.get(dayKey) || []
      const removedSlots = new Set(
        dayOverrides
          .filter((row) => row.type === 'remove' && row.slotKey)
          .map((row) => row.slotKey),
      )
      const modifyBySlot = new Map(
        dayOverrides
          .filter((row) => row.type === 'modify' && row.slotKey)
          .map((row) => [row.slotKey, row]),
      )
      const dow = weekdayFromDayKey(dayKey)

      for (const slot of slots) {
        const days = Array.isArray(slot.days) ? slot.days : []
        if (!days.includes(dow)) continue
        if (removedSlots.has(slot.key)) continue
        const mod = modifyBySlot.get(slot.key)
        const startHm = parseHm(mod?.startTime || slot.startTime)
        const endHm = parseHm(mod?.endTime || slot.endTime)
        const start = localInstant(dayKey, startHm, timeZone)
        const end = localInstant(dayKey, endHm, timeZone)
        if (!start || !end) continue
        if (start < rangeStart || start >= rangeEnd) continue
        const location = resolveLocationName(
          mod?.locationKey || slot.locationKey,
          locationsByKey,
        )
        results.push(
          toPracticeOccurrence({
            id: `${sourceKey}:${slot.key}:${dayKey}`,
            sourceId: `${sourceKey}:${slot.key}`,
            title,
            start,
            end,
            location,
            parsePractice,
            practiceNameFormat,
          }),
        )
      }

      for (const add of dayOverrides.filter((row) => row.type === 'add')) {
        const startHm = parseHm(add.startTime)
        const endHm = parseHm(add.endTime)
        const start = localInstant(dayKey, startHm, timeZone)
        const end = localInstant(dayKey, endHm, timeZone)
        if (!start || !end) continue
        if (start < rangeStart || start >= rangeEnd) continue
        const location = resolveLocationName(add.locationKey, locationsByKey)
        const addKey = add.key || `${start.getTime()}`
        results.push(
          toPracticeOccurrence({
            id: `${sourceKey}:add:${addKey}`,
            sourceId: `${sourceKey}:add:${addKey}`,
            title,
            start,
            end,
            location,
            parsePractice,
            practiceNameFormat,
          }),
        )
      }

      dayKey = shiftDayKey(dayKey, 1)
    }
  }

  return results.sort(compareOccurrences)
}

function compareOccurrences(a, b) {
  const startDiff = a.start.getTime() - b.start.getTime()
  if (startDiff !== 0) return startDiff
  const endDiff = a.end.getTime() - b.end.getTime()
  if (endDiff !== 0) return endDiff
  return String(a.name).localeCompare(String(b.name))
}

function toPracticeOccurrence({
  id,
  sourceId,
  title,
  start,
  end,
  location,
  parsePractice,
  practiceNameFormat,
}) {
  const name = location ? `${title} - ${location}` : title
  const parsed = parsePractice
    ? parsePractice(name, practiceNameFormat, { description: location || undefined })
    : { subTeams: [], location: null }
  return {
    id,
    sourceId,
    name,
    label: 'practice',
    start,
    end,
    subTeams: parsed.subTeams ?? [],
    // Prefer the structured location key over title parsing.
    location: location ?? parsed.location ?? null,
  }
}

/**
 * Merge calendar-event practices with practice-schedule practices.
 * Same local day + start + end + groups → keep one row, preferring a location.
 */
export function mergePracticeOccurrences(
  fromEvents,
  fromSchedules,
  timeZone,
) {
  const merged = []
  const indexByKey = new Map()

  for (const occ of fromEvents) {
    if (occ.label === 'practice') {
      const key = practiceDedupeKey(occ, timeZone)
      indexByKey.set(key, merged.length)
    }
    merged.push(occ)
  }

  for (const occ of fromSchedules) {
    const key = practiceDedupeKey(occ, timeZone)
    const existingIndex = indexByKey.get(key)
    if (existingIndex === undefined) {
      indexByKey.set(key, merged.length)
      merged.push(occ)
      continue
    }
    const existing = merged[existingIndex]
    if (!existing.location && occ.location) {
      merged[existingIndex] = {
        ...existing,
        location: occ.location,
        name: occ.name || existing.name,
      }
    }
  }

  return merged.sort(compareOccurrences)
}

/** Slim Redis projection of the practice-schedule feed. */
export function slimPracticeSchedule(payload) {
  if (!payload || typeof payload !== 'object') {
    return { locations: [], schedules: [] }
  }
  const locations = (payload.locations ?? payload.superTeam?.locations ?? [])
    .map((loc) => ({
      key: loc.key,
      name: loc.name,
    }))
    .filter((loc) => loc.key && loc.name)

  const schedules = (payload.schedules ?? [])
    .map((entry) => {
      const schedule = entry?.schedule
      if (!schedule) return null
      return {
        sourceKey: entry.sourceKey || entry._id || entry.title,
        title: entry.title,
        schedule: {
          startDate: schedule.startDate,
          endDate: schedule.endDate,
          slots: (schedule.slots ?? []).map((slot) => ({
            key: slot.key,
            days: Array.isArray(slot.days) ? [...slot.days] : [],
            startTime: slot.startTime,
            endTime: slot.endTime,
            locationKey: slot.locationKey,
          })),
          overrides: (schedule.overrides ?? []).map((row) => ({
            key: row.key,
            date: row.date,
            type: row.type,
            slotKey: row.slotKey,
            startTime: row.startTime,
            endTime: row.endTime,
            locationKey: row.locationKey,
          })),
        },
      }
    })
    .filter(Boolean)

  return { locations, schedules }
}
