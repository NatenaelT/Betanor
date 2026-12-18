"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

export type WorkspaceCalendarEvent = {
  id: string;
  title: string;
  kind: "task" | "project" | "milestone" | "tender" | "support" | "leave" | "people" | "sales" | "finance" | "contract";
  label: string;
  href: string;
  startDay: string;
  endDay?: string | null;
  startsAt?: string | null;
  localTime?: string | null;
  status?: string | null;
  details?: string | null;
};

type ViewMode = "month" | "agenda";
type FilterMode = "all" | WorkspaceCalendarEvent["kind"];

const kindStyles: Record<WorkspaceCalendarEvent["kind"], string> = {
  task: "border-blue-200 bg-blue-50 text-blue-900",
  project: "border-emerald-200 bg-emerald-50 text-emerald-900",
  milestone: "border-teal-200 bg-teal-50 text-teal-900",
  tender: "border-amber-200 bg-amber-50 text-amber-950",
  support: "border-violet-200 bg-violet-50 text-violet-900",
  leave: "border-rose-200 bg-rose-50 text-rose-900",
  people: "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-900",
  sales: "border-cyan-200 bg-cyan-50 text-cyan-900",
  finance: "border-orange-200 bg-orange-50 text-orange-900",
  contract: "border-indigo-200 bg-indigo-50 text-indigo-900",
};

const filterOptions: { value: FilterMode; label: string }[] = [
  { value: "all", label: "All activity" },
  { value: "tender", label: "Tenders" },
  { value: "task", label: "Tasks" },
  { value: "project", label: "Projects" },
  { value: "milestone", label: "Milestones" },
  { value: "support", label: "Support" },
  { value: "leave", label: "Leave" },
  { value: "people", label: "People" },
  { value: "sales", label: "Sales" },
  { value: "finance", label: "Finance" },
  { value: "contract", label: "Contracts" },
];

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function dateKey(date: Date) {
  return String(date.getUTCFullYear()) + "-" + String(date.getUTCMonth() + 1).padStart(2, "0") + "-" + String(date.getUTCDate()).padStart(2, "0");
}

function monthLabel(month: string, timezone: string) {
  const parts = month.split("-").map(Number);
  return new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: timezone })
    .format(new Date(Date.UTC(parts[0], parts[1] - 1, 15, 9)));
}

function displayDay(value: string, timezone: string) {
  return new Intl.DateTimeFormat("en", { weekday: "long", month: "short", day: "numeric", timeZone: timezone })
    .format(new Date(value + "T12:00:00Z"));
}

function eventTime(event: WorkspaceCalendarEvent, timezone: string) {
  if (event.localTime) return event.localTime;
  if (!event.startsAt) return "All day";
  return new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit", timeZone: timezone }).format(new Date(event.startsAt));
}

function daysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function monthOffset(month: string, amount: number) {
  const parts = month.split("-").map(Number);
  return dateKey(new Date(Date.UTC(parts[0], parts[1] - 1 + amount, 1))).slice(0, 7);
}

function EventLink({ event, timezone, compact = false, dayKey }: { event: WorkspaceCalendarEvent; timezone: string; compact?: boolean; dayKey?: string }) {
  const continuing = Boolean(dayKey && event.startDay !== dayKey);
  return (
    <Link
      href={event.href}
      className={"block min-w-0 rounded-lg border px-2 py-1.5 transition hover:brightness-[0.98] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--betanor-blue)] " + kindStyles[event.kind] + (compact ? " text-[10px] leading-4" : " text-xs leading-5")}
    >
      <span className="block truncate font-semibold">{continuing ? "↳ " : ""}{event.title}</span>
      {!compact ? <span className="block truncate opacity-75">{event.label} · {eventTime(event, timezone)}{event.status ? " · " + event.status.replaceAll("_", " ").toLowerCase() : ""}</span> : null}
    </Link>
  );
}

export function WorkspaceCalendar({
  events,
  month,
  timezone,
  notificationsHref,
}: {
  events: WorkspaceCalendarEvent[];
  month: string;
  timezone: string;
  notificationsHref: string;
}) {
  const [view, setView] = useState<ViewMode>("month");
  const [filter, setFilter] = useState<FilterMode>("all");
  const [showAllDays, setShowAllDays] = useState(false);
  const todayMonth = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);
  const filteredEvents = useMemo(() => events.filter((event) => filter === "all" || event.kind === filter), [events, filter]);
  const [year, rawMonth] = month.split("-").map(Number);
  const monthIndex = rawMonth - 1;
  const firstWeekday = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
  const cells = Math.ceil((firstWeekday + daysInMonth(year, rawMonth)) / 7) * 7;
  const calendarDays = Array.from({ length: cells }, (_, index) => {
    const date = new Date(Date.UTC(year, monthIndex, 1 - firstWeekday + index));
    return { key: dateKey(date), date: date.getUTCDate(), inMonth: date.getUTCMonth() === monthIndex };
  });
  const eventCountByDay = useMemo(() => {
    const map = new Map<string, WorkspaceCalendarEvent[]>();
    const first = dateKey(new Date(Date.UTC(year, monthIndex, 1 - firstWeekday)));
    const last = dateKey(new Date(Date.UTC(year, monthIndex, 1 - firstWeekday + cells - 1)));
    const start = new Date(first + "T12:00:00Z");
    const finish = new Date(last + "T12:00:00Z");
    for (const event of filteredEvents) {
      const from = new Date(event.startDay + "T12:00:00Z");
      const to = new Date((event.endDay || event.startDay) + "T12:00:00Z");
      if (to < start || from > finish) continue;
      const cursor = new Date(Math.max(from.getTime(), start.getTime()));
      const stop = new Date(Math.min(to.getTime(), finish.getTime()));
      while (cursor <= stop) {
        const key = dateKey(cursor);
        map.set(key, [...(map.get(key) ?? []), event]);
        cursor.setUTCDate(cursor.getUTCDate() + 1);
      }
    }
    for (const rows of map.values()) rows.sort((a, b) => (a.startsAt || "").localeCompare(b.startsAt || "") || a.title.localeCompare(b.title));
    return map;
  }, [cells, filteredEvents, firstWeekday, monthIndex, year]);
  const agendaDays = useMemo(() => {
    const grouped = new Map<string, WorkspaceCalendarEvent[]>();
    for (const event of filteredEvents) grouped.set(event.startDay, [...(grouped.get(event.startDay) ?? []), event]);
    return [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [filteredEvents]);
  const todayKey = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const dueCount = filteredEvents.filter((event) => event.kind === "tender" || event.kind === "task" || event.kind === "milestone").length;
  const todayCount = (eventCountByDay.get(todayKey) ?? []).length;

  return (
    <main className="mx-auto max-w-[1500px] px-4 py-6 sm:px-6 lg:px-8 lg:py-9">
      <header className="flex flex-col justify-between gap-5 xl:flex-row xl:items-end">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--betanor-blue)]">Work · Planning</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-[var(--betanor-navy)]">Calendar</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--betanor-muted)]">Tender deadlines, tasks, project milestones, support sessions, leave and other scheduled work in {timezone}.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={notificationsHref} className="inline-flex min-h-10 items-center justify-center rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm font-semibold text-[var(--betanor-navy)] transition hover:bg-slate-50">Open Noren notifications</Link>
          <Link href={"/workspace/calendar?month=" + todayMonth} className="inline-flex min-h-10 items-center justify-center rounded-lg bg-[var(--betanor-navy)] px-4 text-sm font-semibold text-white transition hover:brightness-110">Today</Link>
        </div>
      </header>

      <section className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-[var(--betanor-border)] bg-white p-4 shadow-sm"><p className="text-xs font-semibold uppercase tracking-wide text-[var(--betanor-muted)]">This month</p><p className="mt-1 text-2xl font-semibold text-[var(--betanor-navy)]">{filteredEvents.length}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">visible activities</p></div>
        <div className="rounded-xl border border-[var(--betanor-border)] bg-white p-4 shadow-sm"><p className="text-xs font-semibold uppercase tracking-wide text-[var(--betanor-muted)]">Today</p><p className="mt-1 text-2xl font-semibold text-[var(--betanor-navy)]">{todayCount}</p><p className="mt-1 text-xs text-[var(--betanor-muted)]">scheduled items</p></div>
        <div className="col-span-2 rounded-xl border border-amber-200 bg-amber-50 p-4 shadow-sm sm:col-span-1"><p className="text-xs font-semibold uppercase tracking-wide text-amber-900">Deadlines & actions</p><p className="mt-1 text-2xl font-semibold text-amber-950">{dueCount}</p><p className="mt-1 text-xs text-amber-900/75">tender, task and milestone items</p></div>
      </section>

      <section className="mt-5 overflow-hidden rounded-2xl border border-[var(--betanor-border)] bg-white shadow-sm">
        <div className="flex flex-col gap-4 border-b border-[var(--betanor-border)] p-4 sm:p-5 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Link aria-label="Previous month" href={"/workspace/calendar?month=" + monthOffset(month, -1)} className="grid size-10 place-items-center rounded-lg border border-[var(--betanor-border)] text-lg font-semibold text-[var(--betanor-navy)] hover:bg-slate-50">‹</Link>
            <h2 className="min-w-[10rem] text-xl font-semibold text-[var(--betanor-navy)]">{monthLabel(month, timezone)}</h2>
            <Link aria-label="Next month" href={"/workspace/calendar?month=" + monthOffset(month, 1)} className="grid size-10 place-items-center rounded-lg border border-[var(--betanor-border)] text-lg font-semibold text-[var(--betanor-navy)] hover:bg-slate-50">›</Link>
            <span className="ml-1 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-[var(--betanor-muted)]">{filteredEvents.length} items</span>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <label className="sr-only" htmlFor="calendar-filter">Filter calendar activity</label>
            <select id="calendar-filter" value={filter} onChange={(event) => setFilter(event.target.value as FilterMode)} className="min-h-10 w-full rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm text-[var(--betanor-text)] sm:w-auto">
              {filterOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
            <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-1" aria-label="Calendar view">
              <button type="button" onClick={() => setView("month")} aria-pressed={view === "month"} className={"min-h-8 rounded-md px-3 text-xs font-semibold " + (view === "month" ? "bg-white text-[var(--betanor-navy)] shadow-sm" : "text-[var(--betanor-muted)]")}>Month</button>
              <button type="button" onClick={() => setView("agenda")} aria-pressed={view === "agenda"} className={"min-h-8 rounded-md px-3 text-xs font-semibold " + (view === "agenda" ? "bg-white text-[var(--betanor-navy)] shadow-sm" : "text-[var(--betanor-muted)]")}>Agenda</button>
            </div>
          </div>
        </div>

        {view === "month" ? <>
          <div className="hidden grid-cols-7 border-b border-[var(--betanor-border)] bg-slate-50/70 md:grid">
            {weekdays.map((day, index) => <div key={day} className={"px-3 py-3 text-xs font-bold uppercase tracking-wide text-[var(--betanor-muted)] " + (index < 6 ? "border-r border-[var(--betanor-border)]" : "")}>{day}</div>)}
          </div>
          <div className="hidden grid-cols-7 md:grid">
            {calendarDays.map((day, index) => {
              const dayEvents = eventCountByDay.get(day.key) ?? [];
              const isToday = day.key === todayKey;
              return <div key={day.key} className={"min-h-36 border-b border-[var(--betanor-border)] p-2 " + (index % 7 < 6 ? "border-r" : "") + (day.inMonth ? " bg-white" : " bg-slate-50/50")}>
                <div className="mb-2 flex items-center justify-between px-1"><span className={"grid size-7 place-items-center rounded-full text-xs font-semibold " + (isToday ? "bg-[var(--betanor-navy)] text-white" : day.inMonth ? "text-[var(--betanor-text)]" : "text-slate-300")}>{day.date}</span>{dayEvents.length ? <span className="text-[10px] font-medium text-[var(--betanor-muted)]">{dayEvents.length}</span> : null}</div>
                <div className="space-y-1.5">{dayEvents.slice(0, 3).map((event, eventIndex) => <EventLink key={event.id + "-" + day.key + "-" + eventIndex} event={event} timezone={timezone} compact dayKey={day.key} />)}</div>
                {dayEvents.length > 3 ? <button type="button" onClick={() => { setView("agenda"); setShowAllDays(true); }} className="mt-1 px-2 text-[10px] font-semibold text-[var(--betanor-blue)] hover:underline">+{dayEvents.length - 3} more · open agenda</button> : null}
              </div>;
            })}
          </div>
          <div className="divide-y divide-[var(--betanor-border)] md:hidden">
            {agendaDays.length ? agendaDays.map(([day, dayEvents]) => <section key={day} className="p-4">
              <h3 className="mb-2 text-sm font-bold text-[var(--betanor-navy)]">{displayDay(day, timezone)}</h3>
              <div className="space-y-2">{dayEvents.map((event) => <EventLink key={event.id} event={event} timezone={timezone} dayKey={day} />)}</div>
            </section>) : <p className="p-8 text-center text-sm text-[var(--betanor-muted)]">No scheduled activity matches this filter for {monthLabel(month, timezone)}.</p>}
          </div>
        </> : <div className="divide-y divide-[var(--betanor-border)]">
          {agendaDays.length ? agendaDays.map(([day, dayEvents]) => <section key={day} className="grid gap-3 p-4 sm:grid-cols-[10rem_minmax(0,1fr)] sm:p-5">
            <h3 className="pt-1 text-sm font-bold text-[var(--betanor-navy)]">{displayDay(day, timezone)}</h3>
            <div className="space-y-2">{(showAllDays ? dayEvents : dayEvents.slice(0, 5)).map((event) => <EventLink key={event.id} event={event} timezone={timezone} />)}{dayEvents.length > 5 ? <button type="button" onClick={() => setShowAllDays((value) => !value)} className="px-2 py-1 text-xs font-semibold text-[var(--betanor-blue)] hover:underline">{showAllDays ? "Show fewer" : "Show " + (dayEvents.length - 5) + " more"}</button> : null}</div>
          </section>) : <p className="p-8 text-center text-sm text-[var(--betanor-muted)]">No scheduled activity matches this filter for {monthLabel(month, timezone)}.</p>}
        </div>}
      </section>
      <p className="mt-4 text-xs leading-5 text-[var(--betanor-muted)]">Your role and assignments control which records appear. Tender deadlines send Noren reminders 48 hours ahead, or immediately when registered with less than 48 hours remaining. Assigned tasks send a reminder 24 hours before their due date.</p>
    </main>
  );
}
