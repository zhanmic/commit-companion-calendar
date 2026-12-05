import { useEffect, useMemo, useState } from 'react'
import {
  fetchPracticeSchedule,
  fetchScheduleData,
  fetchTeamConfig,
} from './api/commit'
import { GroupFilters } from './components/GroupFilters'
import { MonthSchedule } from './components/MonthSchedule'
import { SettingsButton } from './components/SettingsButton'
import { SubscribeButton } from './components/SubscribeButton'
import { SubscribeCalendarButton } from './components/SubscribeCalendarButton'
import { ThemeToggle } from './components/ThemeToggle'
import { WeekNav } from './components/WeekNav'
import { WeekSchedule } from './components/WeekSchedule'
import { expandEvents, expandMeets, expandPractices } from './lib/expand'
import {
  expandPracticeSchedules,
  mergePracticeOccurrences,
  type PracticeSchedulePayload,
} from './lib/practiceSchedule'
import { alwaysShowGroups, groupOrder } from './lib/groups'
import {
  getMonthModel,
  parseScheduleSearch,
  pathWithScheduleSearch,
  shiftMonth,
  type ScheduleView,
} from './lib/month'
import { navigate } from './lib/routing'
import {
  OPERATOR_ADMIN_EVENT,
  syncOperatorAdminFromUrl,
} from './lib/admin'
import { readScheduleLinkPrefs } from './lib/scheduleLink'
import {
  applyPublicScheduleLocks,
  getStoredSettings,
  setStoredSettings,
  type ScheduleSettings,
} from './lib/settings'
import { sharePage } from './lib/share'
import {
  getWeekModel,
  instantFromDay,
  shiftWeek,
} from './lib/week'
import { LegalFooter } from './legal/LegalPage'
import { PRODUCT_NAME } from './product'
import { useTenant } from './tenants/TenantContext'
import type { TenantConfig } from './tenants/types'
import type { CommitEvent, CommitMeet } from './types'
import './App.css'

/** Saved filters, overridden when an email link names groups or event/meet chips. */
function loadInitialFilters(tenant: TenantConfig) {
  const stored = getStoredSettings(tenant)
  const link = readScheduleLinkPrefs(window.location.search, tenant)
  if (!link) {
    return {
      settings: stored,
      selected: new Set(stored.defaultGroups),
      showMeets: stored.defaultShowMeets,
      showEvents: stored.defaultShowEvents,
    }
  }
  const settings: ScheduleSettings = {
    ...stored,
    defaultGroups: link.groups ?? stored.defaultGroups,
    defaultShowEvents: link.showEvents ?? stored.defaultShowEvents,
    defaultShowMeets: link.showMeets ?? stored.defaultShowMeets,
  }
  return {
    settings,
    selected: new Set(settings.defaultGroups),
    showMeets: settings.defaultShowMeets,
    showEvents: settings.defaultShowEvents,
  }
}

/** Week / month schedule UI for the active tenant (e.g. /1). */
export function TenantSchedule() {
  const tenant = useTenant()
  const [initialFilters] = useState(() => loadInitialFilters(tenant))
  const [view, setView] = useState<ScheduleView>(
    () => parseScheduleSearch(window.location.search, tenant.defaultTimeZone).view,
  )
  const [anchor, setAnchor] = useState(
    () =>
      parseScheduleSearch(window.location.search, tenant.defaultTimeZone).anchor,
  )
  const [events, setEvents] = useState<CommitEvent[]>([])
  const [meets, setMeets] = useState<CommitMeet[]>([])
  const [practiceSchedule, setPracticeSchedule] =
    useState<PracticeSchedulePayload | null>(null)
  const [timeZone, setTimeZone] = useState(tenant.defaultTimeZone)
  const [settings, setSettings] = useState<ScheduleSettings>(
    initialFilters.settings,
  )
  const [selected, setSelected] = useState<Set<string>>(initialFilters.selected)
  const [showMeets, setShowMeets] = useState(initialFilters.showMeets)
  const [showEvents, setShowEvents] = useState(initialFilters.showEvents)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [isMobile, setIsMobile] = useState(false)
  const [shareFeedback, setShareFeedback] = useState<string | null>(null)

  function goTo(
    nextView: ScheduleView,
    next: Date,
    historyMode: 'push' | 'replace' = 'push',
  ) {
    setView(nextView)
    setAnchor(next)
    const dest = pathWithScheduleSearch(
      window.location.pathname,
      nextView,
      next,
      timeZone,
    )
    const current = window.location.pathname + window.location.search
    if (dest === current) return
    if (historyMode === 'push') window.history.pushState({}, '', dest)
    else window.history.replaceState({}, '', dest)
  }

  function goToWeek(next: Date, historyMode: 'push' | 'replace' = 'push') {
    goTo('week', next, historyMode)
  }

  useEffect(() => {
    document.title = `${tenant.displayName} · ${PRODUCT_NAME}`
  }, [tenant])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      await syncOperatorAdminFromUrl()
      if (cancelled) return
      // Re-apply locks after operator unlock/clear from ?admin=
      setSettings((prev) => applyPublicScheduleLocks(prev))
    })()
    return () => {
      cancelled = true
    }
  }, [tenant.slug])

  useEffect(() => {
    function onOperatorAdmin() {
      setSettings((prev) => applyPublicScheduleLocks(prev))
    }
    window.addEventListener(OPERATOR_ADMIN_EVENT, onOperatorAdmin)
    return () =>
      window.removeEventListener(OPERATOR_ADMIN_EVENT, onOperatorAdmin)
  }, [])

  useEffect(() => {
    function onPopState() {
      const parsed = parseScheduleSearch(window.location.search, timeZone)
      setView(parsed.view)
      setAnchor(parsed.anchor)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [timeZone])

  useEffect(() => {
    const dest = pathWithScheduleSearch(
      window.location.pathname,
      view,
      anchor,
      timeZone,
    )
    const current = window.location.pathname + window.location.search
    if (dest !== current) window.history.replaceState({}, '', dest)
  }, [view, anchor, timeZone])

  useEffect(() => {
    if (!shareFeedback) return
    const id = window.setTimeout(() => setShareFeedback(null), 1800)
    return () => window.clearTimeout(id)
  }, [shareFeedback])

  async function shareTeamLink() {
    const result = await sharePage({
      title: `${tenant.displayName} · ${PRODUCT_NAME}`,
      text: `Weekly swim schedule for ${tenant.displayName}`,
    })
    if (result === 'copied') setShareFeedback('Link copied')
    else if (result === 'failed') setShareFeedback('Could not copy')
  }

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 720px)')
    const update = () => setIsMobile(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    const locked = applyPublicScheduleLocks(settings)
    if (
      locked.includeTeamEvents !== settings.includeTeamEvents ||
      locked.queryMeets !== settings.queryMeets
    ) {
      setSettings(locked)
      return
    }
    setStoredSettings(tenant, locked)
  }, [tenant, settings])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        setLoading(true)
        setError(null)
        const [config, schedule, practiceScheduleRaw] = await Promise.all([
          fetchTeamConfig(tenant.superTeamId),
          fetchScheduleData(tenant.superTeamId, settings.queryMeets),
          fetchPracticeSchedule(tenant.superTeamId).catch(() => null),
        ])
        if (cancelled) return
        setTimeZone(config.superTeam?.timezone ?? tenant.defaultTimeZone)
        setEvents(schedule.events ?? [])
        setMeets(settings.queryMeets ? (schedule.meets ?? []) : [])
        setPracticeSchedule(
          practiceScheduleRaw
            ? {
                locations:
                  practiceScheduleRaw.locations ??
                  practiceScheduleRaw.superTeam?.locations ??
                  [],
                schedules: practiceScheduleRaw.schedules ?? [],
              }
            : null,
        )
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load schedule')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [tenant, settings.queryMeets])

  const week = useMemo(
    () => getWeekModel(anchor, timeZone),
    [anchor, timeZone],
  )
  const month = useMemo(
    () => getMonthModel(anchor, timeZone),
    [anchor, timeZone],
  )

  const expandOptions = useMemo(
    () => ({
      timeZone,
      practiceNameFormat: settings.practiceNameFormat,
      parsePractice: tenant.parsePractice,
    }),
    [timeZone, settings.practiceNameFormat, tenant],
  )

  const range = view === 'month' ? month : week

  const rangeOccurrences = useMemo(() => {
    const practices = expandPractices(
      events,
      range.rangeStart,
      range.rangeEnd,
      expandOptions,
    )
    const schedulePractices = expandPracticeSchedules(
      practiceSchedule,
      range.rangeStart,
      range.rangeEnd,
      expandOptions,
    )
    const mergedPractices = mergePracticeOccurrences(
      practices,
      schedulePractices,
      timeZone,
    )

    const teamEvents = settings.includeTeamEvents
      ? expandEvents(
          events.filter((e) => e.label === 'event'),
          range.rangeStart,
          range.rangeEnd,
          expandOptions,
        )
      : []

    const meetOccurrences = settings.queryMeets
      ? expandMeets(meets, range.rangeStart, range.rangeEnd, tenant.parseMeet)
      : []

    return [...mergedPractices, ...teamEvents, ...meetOccurrences].sort(
      (a, b) => a.start.getTime() - b.start.getTime(),
    )
  }, [
    events,
    meets,
    practiceSchedule,
    range,
    expandOptions,
    settings,
    tenant,
    timeZone,
  ])

  const practiceOccurrences = useMemo(
    () => rangeOccurrences.filter((o) => o.label === 'practice'),
    [rangeOccurrences],
  )

  const eventOccurrences = useMemo(
    () => rangeOccurrences.filter((o) => o.label === 'event'),
    [rangeOccurrences],
  )

  const meetOccurrences = useMemo(
    () => rangeOccurrences.filter((o) => o.label === 'meet'),
    [rangeOccurrences],
  )

  const availableTeams = useMemo(() => {
    const present = new Set<string>()
    for (const occ of practiceOccurrences) {
      for (const t of occ.subTeams) present.add(t)
    }
    const always = new Set(alwaysShowGroups(tenant))
    return groupOrder(tenant).filter((t) => always.has(t) || present.has(t))
  }, [practiceOccurrences, tenant])

  const counts = useMemo(() => {
    const map: Partial<Record<string, number>> = {}
    for (const occ of practiceOccurrences) {
      for (const t of occ.subTeams) {
        map[t] = (map[t] ?? 0) + 1
      }
    }
    return map
  }, [practiceOccurrences])

  const filtered = useMemo(() => {
    const practices = practiceOccurrences.filter((o) =>
      tenant.occurrenceMatchesTeams(o.subTeams, selected),
    )
    const teamEvents =
      settings.includeTeamEvents && showEvents ? eventOccurrences : []
    const shownMeets =
      settings.queryMeets && showMeets ? meetOccurrences : []
    return [...practices, ...teamEvents, ...shownMeets].sort(
      (a, b) => a.start.getTime() - b.start.getTime(),
    )
  }, [
    practiceOccurrences,
    eventOccurrences,
    meetOccurrences,
    selected,
    settings.includeTeamEvents,
    settings.queryMeets,
    showEvents,
    showMeets,
    tenant,
  ])

  const fitMode = isMobile
  const fitScroll = fitMode && view === 'week' && filtered.length > 8
  const isMonth = view === 'month'
  const countPeriod = isMonth ? 'this month' : 'this week'

  function onToggleView() {
    if (view === 'week') goTo('month', anchor)
    else goToWeek(anchor)
  }

  return (
    <div
      className={`app${fitMode ? ' app--fit' : ''}${fitScroll ? ' app--fit-scroll' : ''}${
        isMonth ? ' app--month' : ''
      }`}
      data-tenant={tenant.slug}
    >
      <div className="app__glow" aria-hidden />
      <header className="hero">
        <div className="hero__top">
          <div className="hero__controls">
            <SettingsButton settings={settings} onChange={setSettings} />
            <SubscribeButton
              selectedGroups={selected}
              showEvents={showEvents}
              showMeets={showMeets}
            />
          </div>
          <div className="hero__brand-block">
            <button
              type="button"
              className="hero__product"
              onClick={() => navigate('/')}
            >
              {PRODUCT_NAME}
            </button>
            <button
              type="button"
              className="hero__brand"
              onClick={() => void shareTeamLink()}
              aria-label={`Share ${tenant.displayName} schedule link`}
              title="Share schedule link"
            >
              {tenant.displayName}
            </button>
            {shareFeedback ? (
              <span className="hero__share-toast" role="status" aria-live="polite">
                {shareFeedback}
              </span>
            ) : null}
          </div>
          <div className="hero__actions">
            <SubscribeCalendarButton
              variant="hero"
              query={{
                team: tenant.shortSlug || tenant.slug,
                groups: [...selected],
                includeMeets: Boolean(settings.queryMeets && showMeets),
                includeEvents: Boolean(
                  settings.includeTeamEvents && showEvents,
                ),
              }}
              calendarName={tenant.displayName}
              includesLabel={subscribeIncludesLabel(
                [...selected],
                Boolean(settings.queryMeets && showMeets),
                Boolean(settings.includeTeamEvents && showEvents),
              )}
            />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="panel">
        <WeekNav
          label={isMonth ? month.label : week.label}
          view={view}
          onPrev={() =>
            isMonth
              ? goTo('month', shiftMonth(anchor, -1, timeZone))
              : goToWeek(shiftWeek(anchor, -1))
          }
          onNext={() =>
            isMonth
              ? goTo('month', shiftMonth(anchor, 1, timeZone))
              : goToWeek(shiftWeek(anchor, 1))
          }
          onToday={() => (isMonth ? goTo('month', new Date()) : goToWeek(new Date()))}
          onToggleView={onToggleView}
        />

        {loading ? (
          <div className="state">Loading schedule…</div>
        ) : error ? (
          <div className="state state--error">{error}</div>
        ) : (
          <>
            <GroupFilters
              available={availableTeams}
              selected={selected}
              onChange={setSelected}
              counts={counts}
              countPeriod={countPeriod}
              eventFilter={
                settings.includeTeamEvents
                  ? {
                      count: eventOccurrences.length,
                      selected: showEvents,
                      onChange: setShowEvents,
                    }
                  : null
              }
              meetFilter={
                settings.queryMeets
                  ? {
                      count: meetOccurrences.length,
                      selected: showMeets,
                      onChange: setShowMeets,
                    }
                  : null
              }
              weekCalendar={
                isMonth
                  ? null
                  : {
                      occurrences: filtered,
                      calendarName: `${tenant.displayName} · ${week.label}`,
                      timeZone,
                    }
              }
            />

            {isMonth ? (
              <MonthSchedule
                month={month}
                occurrences={filtered}
                timeZone={timeZone}
                selectedGroups={selected}
                fitMode={fitMode}
                detailLevel={settings.monthDetailLevel}
                onOpenWeek={(day) => goToWeek(instantFromDay(day, timeZone))}
              />
            ) : filtered.length === 0 ? (
              <div className="state">
                No sessions this week for the selected groups.
              </div>
            ) : (
              <WeekSchedule
                week={week}
                occurrences={filtered}
                timeZone={timeZone}
                selectedGroups={selected}
                fitMode={fitMode}
              />
            )}
          </>
        )}

        <footer className="footer">
          {tenant.links.officialCalendar ? (
            <>
              <a
                href={tenant.links.officialCalendar}
                target="_blank"
                rel="noreferrer"
              >
                Official Commit calendar
              </a>
              <span>·</span>
            </>
          ) : null}
          <span>{timeZone.replace(/_/g, ' ')}</span>
          <span>·</span>
          <LegalFooter />
        </footer>
      </main>
    </div>
  )
}

function subscribeIncludesLabel(
  groups: string[],
  includeMeets: boolean,
  includeEvents: boolean,
) {
  const bits = [
    ...groups,
    includeMeets ? 'meets' : null,
    includeEvents ? 'events' : null,
  ].filter(Boolean)
  if (bits.length === 0) return ''
  if (bits.length === 1) return String(bits[0])
  if (bits.length === 2) return `${bits[0]} and ${bits[1]}`
  return `${bits.slice(0, -1).join(', ')}, and ${bits[bits.length - 1]}`
}
