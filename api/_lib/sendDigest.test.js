import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { scheduleUrlForSubscription } from './schedule/digest.js'
import { digestSentKey, subscribersPendingSend } from './sendDigest.js'
import { getTenantBySlug } from './tenants.js'

describe('digest already sent', () => {
  it('uses the local calendar day and the Sunday that starts the week', () => {
    const morning = new Date('2026-10-25T11:30:00.000Z')
    assert.equal(digestSentKey('daily', morning, 'America/New_York'), '2026-10-25')
    assert.equal(digestSentKey('weekly', morning, 'America/New_York'), '2026-10-25')
  })

  it('treats a matching sent marker as nothing left to send', () => {
    const subs = [
      { email: 'a@example.com', lastDailySentOn: '2026-10-25' },
      { email: 'b@example.com', lastDailySentOn: '2026-10-25' },
    ]
    assert.deepEqual(subscribersPendingSend(subs, 'daily', '2026-10-25'), [])
  })

  it('keeps subscribers who have not been sent this range', () => {
    const subs = [
      { email: 'a@example.com', lastWeeklySentOn: '2026-10-18' },
      { email: 'b@example.com', lastWeeklySentOn: '2026-10-25' },
    ]
    const pending = subscribersPendingSend(subs, 'weekly', '2026-10-25')
    assert.deepEqual(pending.map((sub) => sub.email), ['a@example.com'])
  })
})

describe('schedule link for a subscription', () => {
  const delmar = getTenantBySlug('DelmarDolfins')

  it('puts the subscribed groups on the open-schedule link', () => {
    const url = new URL(
      scheduleUrlForSubscription('https://myswimday.com', delmar, {
        groups: ['Jr', 'DEVO', 'Jr Prep'],
        includeEvents: true,
        includeMeets: false,
      }),
    )
    assert.equal(url.origin + url.pathname, 'https://myswimday.com/1')
    assert.equal(url.searchParams.get('groups'), 'Jr,DEVO,Jr Prep')
    assert.equal(url.searchParams.get('events'), '1')
    assert.equal(url.searchParams.get('meets'), '0')
  })

  it('treats an empty group list as every group, matching the digest', () => {
    const url = new URL(
      scheduleUrlForSubscription('https://myswimday.com/', delmar, {
        groups: [],
        includeEvents: false,
        includeMeets: false,
      }),
    )
    assert.equal(
      url.searchParams.get('groups'),
      'Sr,Jr,Jr Prep,DEVO,Sr/Jr,Other',
    )
    // Legacy false/false still means include both, same as the email body.
    assert.equal(url.searchParams.get('events'), '1')
    assert.equal(url.searchParams.get('meets'), '1')
  })

  it('can be a relative link for the confirm page', () => {
    const url = scheduleUrlForSubscription('', delmar, {
      groups: ['Sr'],
      includeEvents: true,
      includeMeets: true,
    })
    assert.equal(url.startsWith('/1?'), true)
    assert.equal(new URL(url, 'https://myswimday.com').searchParams.get('groups'), 'Sr')
  })
})
