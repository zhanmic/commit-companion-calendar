/**
 * Commit `website-practice-schedule` → concrete practice occurrences.
 * Mirrors `api/_lib/schedule/practiceSchedule.js`.
 */
import { fromZonedTime, toZonedTime } from 'date-fns-tz'
import type { PracticeParser } from '../tenants/types'
import type { Occurrence } from '../types'
import { buildEventDetailFields } from './detailFields'
import type { PracticeNameFormat } from './settings'

/** Prefer short pool labels when Commit stores the long venue name. */
const LOCATION_SHORT_NAMES: Record<string, string> = {
  'Bethlehem High School': 'BHS',
  'Bethlehem Middle School': 'BMS',
  'Siena University': 'Siena',
  'Elm Park': 'Elm Ave',
  'Bethlehem Central High School': 'BCHS',
  'Bethlehem Central Middle School': 'BCMS',
}

export interface PracticeScheduleLocation {
  key: string
  name: string
}

export interface PracticeScheduleSlot {
  key: string
  days: number[]
  startTime: string
  endTime: string
  locationKey?: string
}

export interface PracticeScheduleOverride {
  key?: string
  date: string
  type: 'add' | 'remove' | 'modify' | string
  slotKey?: string
  startTime?: string
  endTime?: string
  locationKey?: string
}

export interface PracticeScheduleEntry {
  sourceKey?: string
  title: string
  schedule: {
    startDate: string
    endDate: string
    slots?: PracticeScheduleSlot[]
    overrides?: PracticeScheduleOverride[]
  }
}

export interface PracticeSchedulePayload {
  locations?: PracticeScheduleLocation[]
  schedules?: PracticeScheduleEntry[]
  /** Live Commit responses nest locations under superTeam. */
  superTeam?: {
    locations?: PracticeScheduleLocation[]
  }
}

export interface ExpandPracticeScheduleOptions {
  timeZone: string
  practiceNameFormat: PracticeNameFormat
  parsePractice: PracticeParser
}

function parseHm(value: string | undefined): { hours: number; minutes: number } | null {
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

function localInstant(
  dayKey: string,
  hm: { hours: number; minutes: number } | null,
  timeZone: string,
): Date | null {
  if (!hm) return null
  const year = Number(dayKey.slice(0, 4))
  const month = Number(dayKey.slice(5, 7))
  const day = Number(dayKey.slice(8, 10))
  if (!year || !month || !day) return null
  return fromZonedTime(
    new Date(year, month - 1, day, hm.hours, hm.minutes, 0, 0),
    timeZone,
  )
}

function dayKeyInZone(date: Date, timeZone: string): string {
  const zoned = toZonedTime(date, timeZone)
  const yyyy = String(zoned.getFullYear())
  const mm = String(zoned.getMonth() + 1).padStart(2, '0')
  const dd = String(zoned.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

function shiftDayKey(dayKey: string, deltaDays: number): string {
  const year = Number(dayKey.slice(0, 4))
  const month = Number(dayKey.slice(5, 7))
  const day = Number(dayKey.slice(8, 10))
  const utc = new Date(Date.UTC(year, month - 1, day + deltaDays))
  const yyyy = String(utc.getUTCFullYear())
  const mm = String(utc.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(utc.getUTCDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

function weekdayFromDayKey(dayKey: string): number {
  const year = Number(dayKey.slice(0, 4))
  const month = Number(dayKey.slice(5, 7))
  const day = Number(dayKey.slice(8, 10))
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay()
}

function resolveLocationName(
  locationKey: string | undefined,
  locationsByKey: Map<string, string>,
): string | null {
  if (!locationKey) return null
  const raw = locationsByKey.get(locationKey)
  if (!raw) return null
  if (Object.prototype.hasOwnProperty.call(LOCATION_SHORT_NAMES, raw)) {
    return LOCATION_SHORT_NAMES[raw]
  }
  if (
    /dolfins|dolphins|swim\s*club$/i.test(raw) &&
    !/academy|high|middle|siena|elm/i.test(raw)
  ) {
    return null
  }
  return raw
}

function practiceDedupeKey(occ: Occurrence, timeZone: string): string {
  const day = dayKeyInZone(occ.start, timeZone)
  const groups = [...occ.subTeams].sort().join(',')
  return `${day}|${occ.start.getTime()}|${occ.end.getTime()}|${groups}`
}

export function expandPracticeSchedules(
  practiceSchedule: PracticeSchedulePayload | null | undefined,
  rangeStart: Date,
  rangeEnd: Date,
  options: ExpandPracticeScheduleOptions,
): Occurrence[] {
  const timeZone = options.timeZone
  const locationsByKey = new Map(
    (practiceSchedule?.locations ?? []).map((loc) => [loc.key, loc.name]),
  )
  const results: Occurrence[] = []

  for (const entry of practiceSchedule?.schedules ?? []) {
    const schedule = entry?.schedule
    if (!schedule) continue
    const title = String(entry.title || 'Practice').trim() || 'Practice'
    const sourceKey = entry.sourceKey || title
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

    const slots = schedule.slots ?? []
    const overrides = schedule.overrides ?? []
    const overridesByDate = new Map<string, PracticeScheduleOverride[]>()
    for (const override of overrides) {
      const date = typeof override?.date === 'string' ? override.date : ''
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
      const list = overridesByDate.get(date) ?? []
      list.push(override)
      overridesByDate.set(date, list)
    }

    let dayKey = dayKeyInZone(windowStart, timeZone)
    const endKey = dayKeyInZone(new Date(windowEnd.getTime() - 1), timeZone)
    let guard = 0
    while (dayKey <= endKey && guard < 800) {
      guard += 1
      const dayOverrides = overridesByDate.get(dayKey) ?? []
      const removedSlots = new Set(
        dayOverrides
          .filter((row) => row.type === 'remove' && row.slotKey)
          .map((row) => row.slotKey as string),
      )
      const modifyBySlot = new Map(
        dayOverrides
          .filter((row) => row.type === 'modify' && row.slotKey)
          .map((row) => [row.slotKey as string, row]),
      )
      const dow = weekdayFromDayKey(dayKey)

      for (const slot of slots) {
        const days = Array.isArray(slot.days) ? slot.days : []
        if (!days.includes(dow)) continue
        if (removedSlots.has(slot.key)) continue
        const mod = modifyBySlot.get(slot.key)
        const start = localInstant(
          dayKey,
          parseHm(mod?.startTime || slot.startTime),
          timeZone,
        )
        const end = localInstant(
          dayKey,
          parseHm(mod?.endTime || slot.endTime),
          timeZone,
        )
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
            options,
          }),
        )
      }

      for (const add of dayOverrides.filter((row) => row.type === 'add')) {
        const start = localInstant(dayKey, parseHm(add.startTime), timeZone)
        const end = localInstant(dayKey, parseHm(add.endTime), timeZone)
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
            options,
          }),
        )
      }

      dayKey = shiftDayKey(dayKey, 1)
    }
  }

  return results.sort(compareOccurrences)
}

function compareOccurrences(a: Occurrence, b: Occurrence): number {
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
  options,
}: {
  id: string
  sourceId: string
  title: string
  start: Date
  end: Date
  location: string | null
  options: ExpandPracticeScheduleOptions
}): Occurrence {
  const name = location ? `${title} - ${location}` : title
  const parsed = options.parsePractice(name, options.practiceNameFormat, {
    description: location || undefined,
  })
  const subTeams = parsed.subTeams ?? []
  const resolvedLocation = location ?? parsed.location ?? null
  return {
    id,
    sourceId,
    name,
    label: 'practice',
    start,
    end,
    subTeams,
    location: resolvedLocation,
    fields: buildEventDetailFields(
      {
        _id: sourceId,
        label: 'practice',
        name: title,
        startDate: start.toISOString(),
        endDate: end.toISOString(),
      },
      name,
      subTeams,
      resolvedLocation,
      options.timeZone,
    ),
  }
}

/** Merge calendar-event practices with practice-schedule practices. */
export function mergePracticeOccurrences(
  fromEvents: Occurrence[],
  fromSchedules: Occurrence[],
  timeZone: string,
): Occurrence[] {
  const merged: Occurrence[] = []
  const indexByKey = new Map<string, number>()

  for (const occ of fromEvents) {
    if (occ.label === 'practice') {
      indexByKey.set(practiceDedupeKey(occ, timeZone), merged.length)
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
        fields: occ.fields?.length ? occ.fields : existing.fields,
      }
    }
  }

  return merged.sort(compareOccurrences)
}
