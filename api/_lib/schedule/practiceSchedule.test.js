process.env.TZ = 'UTC'

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { format } from 'date-fns'
import { toZonedTime } from 'date-fns-tz'
import { getTenantBySlug } from '../tenants.js'
import { expandScheduleDay } from './publicQuery.js'
import {
  expandPracticeSchedules,
  mergePracticeOccurrences,
  slimPracticeSchedule,
} from './practiceSchedule.js'

const TZ = 'America/New_York'
const tenant = getTenantBySlug('DelmarDolfins')

async function delmarOptions() {
  const { getTenantParsers } = await import('./parse.js')
  const parsers = getTenantParsers(tenant)
  return {
    timeZone: TZ,
    practiceNameFormat: tenant.practiceNameFormat,
    parsePractice: parsers.parsePractice,
  }
}

function localLabel(date) {
  return format(toZonedTime(date, TZ), 'yyyy-MM-dd HH:mm')
}

/** Minimal Delmar-shaped feed covering Dec 5 / 8 / 10 2026. */
const DELMAR_PRACTICE_SCHEDULE = {
  locations: [
    { key: 'hq', name: 'Delmar Dolfins' },
    { key: 'siena', name: 'Siena University' },
    { key: 'academy', name: 'Albany Academy' },
  ],
  schedules: [
    {
      sourceKey: 'ps:senior',
      title: 'Senior',
      schedule: {
        startDate: '2026-09-15T04:00:00.000Z',
        endDate: '2027-04-03T03:59:59.999Z',
        slots: [
          {
            key: 'sat-senior',
            days: [6],
            startTime: '10:30',
            endTime: '13:00',
            locationKey: 'hq',
          },
        ],
        overrides: [
          {
            key: 'mod-dec5',
            date: '2026-12-05',
            type: 'modify',
            slotKey: 'sat-senior',
            startTime: '10:30',
            endTime: '13:00',
            locationKey: 'siena',
          },
          {
            key: 'add-dec8',
            date: '2026-12-08',
            type: 'add',
            startTime: '18:00',
            endTime: '20:00',
            locationKey: 'academy',
          },
          {
            key: 'add-dec10',
            date: '2026-12-10',
            type: 'add',
            startTime: '18:00',
            endTime: '20:00',
            locationKey: 'academy',
          },
        ],
      },
    },
    {
      sourceKey: 'ps:junior',
      title: 'Junior',
      schedule: {
        startDate: '2026-09-15T04:00:00.000Z',
        endDate: '2027-04-03T03:59:59.999Z',
        slots: [
          {
            key: 'sat-junior',
            days: [6],
            startTime: '10:30',
            endTime: '13:00',
            locationKey: 'siena',
          },
        ],
        overrides: [
          {
            key: 'add-jr-dec8',
            date: '2026-12-08',
            type: 'add',
            startTime: '18:00',
            endTime: '19:30',
            locationKey: 'academy',
          },
          {
            key: 'add-jr-dec10',
            date: '2026-12-10',
            type: 'add',
            startTime: '18:00',
            endTime: '19:30',
            locationKey: 'academy',
          },
        ],
      },
    },
    {
      sourceKey: 'ps:jrprep',
      title: 'Junior Prep',
      schedule: {
        startDate: '2026-09-15T04:00:00.000Z',
        endDate: '2027-04-03T03:59:59.999Z',
        slots: [
          {
            key: 'sat-jrprep',
            days: [6],
            startTime: '10:00',
            endTime: '11:15',
            locationKey: 'siena',
          },
        ],
        overrides: [],
      },
    },
    {
      sourceKey: 'ps:devo',
      title: 'Developmental',
      schedule: {
        startDate: '2026-09-15T04:00:00.000Z',
        endDate: '2027-04-03T03:59:59.999Z',
        slots: [
          {
            key: 'sat-devo',
            days: [6],
            startTime: '10:00',
            endTime: '11:15',
            locationKey: 'siena',
          },
        ],
        overrides: [],
      },
    },
  ],
}

describe('expandPracticeSchedules', () => {
  it('emits Delmar Saturday slots and weekday add overrides for Dec 5/8/10', async () => {
    const options = await delmarOptions()
    const rangeStart = new Date('2026-12-05T05:00:00.000Z')
    const rangeEnd = new Date('2026-12-11T05:00:00.000Z')
    const occs = expandPracticeSchedules(
      DELMAR_PRACTICE_SCHEDULE,
      rangeStart,
      rangeEnd,
      options,
    )

    const byDay = {}
    for (const occ of occs) {
      const key = localLabel(occ.start).slice(0, 10)
      byDay[key] ??= []
      byDay[key].push({
        name: occ.name,
        when: localLabel(occ.start),
        end: localLabel(occ.end),
        groups: occ.subTeams,
        location: occ.location,
      })
    }

    assert.deepEqual(
      byDay['2026-12-05'].map((row) => [row.name, row.when, row.groups, row.location]),
      [
        ['Developmental - Siena', '2026-12-05 10:00', ['DEVO'], 'Siena'],
        ['Junior Prep - Siena', '2026-12-05 10:00', ['Jr Prep'], 'Siena'],
        ['Junior - Siena', '2026-12-05 10:30', ['Jr'], 'Siena'],
        ['Senior - Siena', '2026-12-05 10:30', ['Sr'], 'Siena'],
      ],
    )
    assert.deepEqual(
      byDay['2026-12-08'].map((row) => [row.name, row.when, row.end, row.groups]),
      [
        ['Junior - Albany Academy', '2026-12-08 18:00', '2026-12-08 19:30', ['Jr']],
        ['Senior - Albany Academy', '2026-12-08 18:00', '2026-12-08 20:00', ['Sr']],
      ],
    )
    assert.deepEqual(
      byDay['2026-12-10'].map((row) => [row.name, row.when, row.end, row.groups]),
      [
        ['Junior - Albany Academy', '2026-12-10 18:00', '2026-12-10 19:30', ['Jr']],
        ['Senior - Albany Academy', '2026-12-10 18:00', '2026-12-10 20:00', ['Sr']],
      ],
    )
  })

  it('honors remove overrides on Saturday slots', async () => {
    const options = await delmarOptions()
    const schedule = {
      locations: [{ key: 'siena', name: 'Siena University' }],
      schedules: [
        {
          sourceKey: 'ps:junior',
          title: 'Junior',
          schedule: {
            startDate: '2026-09-15T04:00:00.000Z',
            endDate: '2027-04-03T03:59:59.999Z',
            slots: [
              {
                key: 'sat-junior',
                days: [6],
                startTime: '10:30',
                endTime: '13:00',
                locationKey: 'siena',
              },
            ],
            overrides: [
              {
                key: 'rm',
                date: '2026-12-05',
                type: 'remove',
                slotKey: 'sat-junior',
              },
            ],
          },
        },
      ],
    }
    const occs = expandPracticeSchedules(
      schedule,
      new Date('2026-12-05T05:00:00.000Z'),
      new Date('2026-12-06T05:00:00.000Z'),
      options,
    )
    assert.equal(occs.length, 0)
  })
})

describe('mergePracticeOccurrences', () => {
  it('dedupes same day/time/group and keeps schedule location', async () => {
    const options = await delmarOptions()
    const fromEvents = [
      {
        id: 'ev-1',
        sourceId: 'ev',
        name: 'Senior Group',
        label: 'practice',
        start: new Date('2026-12-01T23:00:00.000Z'),
        end: new Date('2026-12-02T01:00:00.000Z'),
        subTeams: ['Sr'],
        location: null,
      },
    ]
    const fromSchedules = expandPracticeSchedules(
      {
        locations: [{ key: 'academy', name: 'Albany Academy' }],
        schedules: [
          {
            sourceKey: 'ps:senior',
            title: 'Senior',
            schedule: {
              startDate: '2026-09-15T04:00:00.000Z',
              endDate: '2027-04-03T03:59:59.999Z',
              slots: [],
              overrides: [
                {
                  key: 'add',
                  date: '2026-12-01',
                  type: 'add',
                  startTime: '18:00',
                  endTime: '20:00',
                  locationKey: 'academy',
                },
              ],
            },
          },
        ],
      },
      new Date('2026-12-01T05:00:00.000Z'),
      new Date('2026-12-02T05:00:00.000Z'),
      options,
    )
    const merged = mergePracticeOccurrences(fromEvents, fromSchedules, TZ)
    assert.equal(merged.length, 1)
    assert.equal(merged[0].location, 'Albany Academy')
    assert.match(merged[0].name, /Senior/)
  })
})

describe('slimPracticeSchedule + expandScheduleDay', () => {
  it('keeps Dec 5/8/10 after slim projection', async () => {
    const slim = slimPracticeSchedule(DELMAR_PRACTICE_SCHEDULE)
    assert.equal(slim.schedules.length, 4)
    assert.equal(slim.locations.length, 3)

    const { occurrences } = expandScheduleDay(
      tenant,
      {
        events: [],
        meets: [],
        practiceSchedule: slim,
      },
      TZ,
      {
        rangeStart: new Date('2026-12-05T05:00:00.000Z'),
        rangeEnd: new Date('2026-12-11T05:00:00.000Z'),
      },
    )

    const days = new Set(
      occurrences.map((occ) => localLabel(occ.start).slice(0, 10)),
    )
    assert.equal(days.has('2026-12-05'), true)
    assert.equal(days.has('2026-12-08'), true)
    assert.equal(days.has('2026-12-10'), true)
    assert.equal(
      occurrences.some((occ) => occ.subTeams.includes('Sr') && occ.location === 'Siena'),
      true,
    )
    assert.equal(
      occurrences.some(
        (occ) =>
          occ.subTeams.includes('Jr') &&
          occ.location === 'Albany Academy' &&
          localLabel(occ.start) === '2026-12-08 18:00',
      ),
      true,
    )
  })
})
