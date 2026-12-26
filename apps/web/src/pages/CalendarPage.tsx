import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import { api, isApiError } from "@/services/api";
import { useSession } from "@/services/session";
import { PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, ConfirmDialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Alert, EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";

type View = "month" | "week" | "day" | "agenda";

interface CalendarEvent {
  id: string;
  title: string;
  description: string | null;
  category: string;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  location: string | null;
  allDay: boolean;
  isPublic: boolean;
  audience: string | null;
  classId: string | null;
  sectionId: string | null;
  recurrenceRule: string | null;
  type?: string;
}

const categories = ["academic", "exam", "holiday", "meeting", "deadline", "event", "other", "general"];
const categoryClasses: Record<string, string> = {
  academic: "bg-brand-50 text-brand border-brand/20",
  exam: "bg-danger-50 text-danger border-danger/20",
  holiday: "bg-success-50 text-success border-success/20",
  meeting: "bg-warning-50 text-warning border-warning/20",
  deadline: "bg-danger-50 text-danger border-danger/20",
  event: "bg-surface-muted text-ink border-surface-line",
  other: "bg-surface-muted text-ink-soft border-surface-line",
  general: "bg-surface-muted text-ink-soft border-surface-line",
};

const iso = (d: Date) => d.toISOString().slice(0, 10);
const atStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
const addMonths = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth() + n, 1);

export function CalendarPage() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [view, setView] = useState<View>("month");
  const [cursor, setCursor] = useState(() => atStart(new Date()));
  const [category, setCategory] = useState("");
  const [selected, setSelected] = useState<CalendarEvent | null>(null);
  const [editing, setEditing] = useState<CalendarEvent | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<CalendarEvent | null>(null);

  const range = useMemo(() => {
    if (view === "day") {
      return { start: iso(cursor), end: iso(cursor) };
    }
    if (view === "week") {
      const start = addDays(cursor, -((cursor.getDay() + 6) % 7));
      return { start: iso(start), end: iso(addDays(start, 6)) };
    }
    if (view === "agenda") {
      return { start: iso(cursor), end: iso(addDays(cursor, 90)) };
    }
    const start = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const gridStart = addDays(start, -((start.getDay() + 6) % 7));
    return { start: iso(gridStart), end: iso(addDays(gridStart, 41)) };
  }, [cursor, view]);

  const q = useQuery({
    queryKey: ["calendar-events", range.start, range.end, category],
    queryFn: () =>
      api.get<{ data: CalendarEvent[] }>(
        `/calendar/events?startDate=${range.start}&endDate=${range.end}${category ? `&category=${category}` : ""}`,
      ),
  });
  const remove = useMutation({
    mutationFn: () => api.del(`/calendar/events/${deleting!.id}`),
    onSuccess: async () => {
      toast("success", "Calendar event deleted");
      setDeleting(null);
      setSelected(null);
      await qc.invalidateQueries({ queryKey: ["calendar-events"] });
    },
  });

  const navigate = (direction: -1 | 1) => {
    if (view === "month") setCursor(addMonths(cursor, direction));
    else setCursor(addDays(cursor, view === "agenda" ? direction * 30 : direction * (view === "week" ? 7 : 1)));
  };

  const events = q.data?.data ?? [];
  const canManage = can("academic.setup") || can("grades.enter") || can("attendance.mark");

  return (
    <>
      <PageHeader
        title="School calendar"
        help="Academic dates and authorized school activities"
        action={
          canManage ? (
            <Button icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setCreating(true)}>
              Add event
            </Button>
          ) : null
        }
      />

      <Card>
        <CardHeader
          title={
            view === "month"
              ? cursor.toLocaleDateString(undefined, { month: "long", year: "numeric" })
              : cursor.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" })
          }
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Event category" className="h-9 w-auto">
                <option value="">All categories</option>
                {categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
              <div className="flex rounded-lg border border-surface-line">
                <button type="button" className="px-2 py-1.5 hover:bg-surface-muted" onClick={() => navigate(-1)} aria-label="Previous"><ChevronLeft className="h-4 w-4" /></button>
                <button type="button" className="border-x border-surface-line px-3 py-1.5 text-sm font-semibold hover:bg-surface-muted" onClick={() => setCursor(atStart(new Date()))}>Today</button>
                <button type="button" className="px-2 py-1.5 hover:bg-surface-muted" onClick={() => navigate(1)} aria-label="Next"><ChevronRight className="h-4 w-4" /></button>
              </div>
            </div>
          }
        />
        <CardBody>
          <div className="mb-4 flex gap-1 rounded-lg bg-surface-muted p-1">
            {(["month", "week", "day", "agenda"] as View[]).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className={`flex-1 rounded-md px-3 py-2 text-sm font-semibold capitalize ${view === v ? "bg-white text-brand shadow-sm" : "text-ink-soft"}`}
              >
                {v}
              </button>
            ))}
          </div>
          {q.isLoading ? <Skeleton className="h-96" /> : q.error ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : (
            view === "month" ? <MonthView cursor={cursor} events={events} onSelect={setSelected} /> :
            view === "week" ? <WeekView cursor={cursor} events={events} onSelect={setSelected} /> :
            view === "day" ? <DayView cursor={cursor} events={events} onSelect={setSelected} /> :
            <AgendaView events={events} onSelect={setSelected} />
          )}
        </CardBody>
      </Card>

      {selected ? (
        <EventDetails
          event={selected}
          canManage={canManage}
          onClose={() => setSelected(null)}
          onEdit={() => { setEditing(selected); setSelected(null); }}
          onDelete={() => setDeleting(selected)}
        />
      ) : null}
      {creating ? <EventDialog onClose={() => setCreating(false)} initialDate={iso(cursor)} /> : null}
      {editing ? <EventDialog onClose={() => setEditing(null)} initialDate={iso(cursor)} event={editing} /> : null}
      {deleting ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setDeleting(null)}
          title="Delete calendar event"
          message={`Delete "${deleting.title}"?`}
          confirmLabel="Delete"
          loading={remove.isPending}
          onConfirm={() => remove.mutate()}
        />
      ) : null}
    </>
  );
}

function EventPill({ event, onSelect }: { event: CalendarEvent; onSelect: (event: CalendarEvent) => void }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(event)}
      className={`w-full truncate rounded border px-1.5 py-1 text-left text-xs font-semibold ${categoryClasses[event.category] ?? categoryClasses.general}`}
      title={`${event.startTime ? `${event.startTime} ` : ""}${event.title}`}
    >
      {event.startTime ? <span className="mr-1 tabular-nums">{event.startTime.slice(0, 5)}</span> : null}
      {event.title}
    </button>
  );
}

function MonthView({
  cursor,
  events,
  onSelect,
}: {
  cursor: Date;
  events: CalendarEvent[];
  onSelect: (event: CalendarEvent) => void;
}) {
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const start = addDays(first, -((first.getDay() + 6) % 7));
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const today = iso(new Date());
  return (
    <div className="overflow-x-auto">
      <div className="grid min-w-[700px] grid-cols-7">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <div key={d} className="border-b border-surface-line px-2 py-2 text-center text-xs font-semibold uppercase text-ink-faint">{d}</div>
        ))}
        {days.map((day) => {
          const key = iso(day);
          const dayEvents = events.filter((e) => e.startDate <= key && e.endDate >= key);
          return (
            <div key={key} className={`min-h-28 border-b border-r border-surface-line p-2 ${day.getMonth() !== cursor.getMonth() ? "bg-surface-muted/40" : ""}`}>
              <div className={`mb-1 flex h-7 w-7 items-center justify-center rounded-full text-xs ${key === today ? "bg-brand text-white" : "text-ink-soft"}`}>{day.getDate()}</div>
              <div className="space-y-1">
                {dayEvents.slice(0, 3).map((e) => <EventPill key={e.id} event={e} onSelect={onSelect} />)}
                {dayEvents.length > 3 ? <p className="text-xs text-ink-faint">+{dayEvents.length - 3} more</p> : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function WeekView({
  cursor,
  events,
  onSelect,
}: {
  cursor: Date;
  events: CalendarEvent[];
  onSelect: (event: CalendarEvent) => void;
}) {
  const start = addDays(cursor, -((cursor.getDay() + 6) % 7));
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  return (
    <div className="grid overflow-x-auto sm:grid-cols-7">
      {days.map((day) => {
        const key = iso(day);
        const dayEvents = events.filter((e) => e.startDate <= key && e.endDate >= key);
        return (
          <div key={key} className="min-h-72 min-w-28 border-b border-r border-surface-line p-2">
            <p className={`mb-2 text-xs font-semibold ${key === iso(new Date()) ? "text-brand" : "text-ink-soft"}`}>{day.toLocaleDateString(undefined, { weekday: "short", day: "numeric" })}</p>
            <div className="space-y-2">
              {dayEvents.map((e) => <EventPill key={e.id} event={e} onSelect={onSelect} />)}
              {dayEvents.length === 0 ? <span className="text-xs text-ink-faint">—</span> : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function DayView({
  cursor,
  events,
  onSelect,
}: {
  cursor: Date;
  events: CalendarEvent[];
  onSelect: (event: CalendarEvent) => void;
}) {
  const key = iso(cursor);
  const dayEvents = events.filter((e) => e.startDate <= key && e.endDate >= key).sort((a, b) => (a.startTime ?? "").localeCompare(b.startTime ?? ""));
  if (!dayEvents.length) return <EmptyState title="No events scheduled" />;
  return (
    <div className="divide-y divide-surface-line">
      {dayEvents.map((e) => (
        <button key={e.id} type="button" onClick={() => onSelect(e)} className="flex w-full items-start gap-4 px-2 py-3 text-left hover:bg-surface-muted">
          <span className="w-16 shrink-0 text-sm tabular-nums text-ink-soft">{e.allDay ? "All day" : e.startTime?.slice(0, 5) ?? "—"}</span>
          <span className={`min-w-0 flex-1 rounded border px-3 py-2 ${categoryClasses[e.category] ?? categoryClasses.general}`}>
            <span className="block font-semibold">{e.title}</span>
            {e.location ? <span className="text-xs opacity-75">{e.location}</span> : null}
          </span>
        </button>
      ))}
    </div>
  );
}

function AgendaView({ events, onSelect }: { events: CalendarEvent[]; onSelect: (event: CalendarEvent) => void }) {
  const sorted = [...events].sort((a, b) => a.startDate.localeCompare(b.startDate) || (a.startTime ?? "").localeCompare(b.startTime ?? ""));
  if (!sorted.length) return <EmptyState title="No upcoming events" />;
  return (
    <div className="divide-y divide-surface-line">
      {sorted.map((e) => (
        <button key={e.id} type="button" onClick={() => onSelect(e)} className="flex w-full items-center gap-4 px-2 py-3 text-left hover:bg-surface-muted">
          <CalendarDays className="h-5 w-5 shrink-0 text-brand" aria-hidden />
          <span className="w-28 shrink-0 text-sm text-ink-soft">{e.startDate}{e.endDate !== e.startDate ? ` – ${e.endDate}` : ""}</span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{e.title}</span>
            {e.description ? <span className="block truncate text-sm text-ink-soft">{e.description}</span> : null}
          </span>
          <span className={`rounded border px-2 py-1 text-xs ${categoryClasses[e.category] ?? categoryClasses.general}`}>{e.category}</span>
        </button>
      ))}
    </div>
  );
}

function EventDetails({
  event,
  canManage,
  onClose,
  onEdit,
  onDelete,
}: {
  event: CalendarEvent;
  canManage: boolean;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={event.title}
      description={`${event.startDate}${event.endDate !== event.startDate ? ` – ${event.endDate}` : ""}${event.startTime ? ` · ${event.startTime.slice(0, 5)} – ${event.endTime?.slice(0, 5) ?? ""}` : ""}`}
      footer={
        canManage ? (
          <>
            <Button variant="secondary" icon={<Trash2 className="h-4 w-4" aria-hidden />} onClick={onDelete}>
              Delete
            </Button>
            <Button onClick={onEdit}>Edit</Button>
          </>
        ) : (
          <Button variant="secondary" onClick={onClose}>Close</Button>
        )
      }
    >
      <div className="space-y-3 text-sm">
        {event.description ? <p className="text-ink-soft">{event.description}</p> : null}
        <dl className="grid gap-2 sm:grid-cols-2">
          <div><dt className="text-xs text-ink-faint">Category</dt><dd className="font-semibold capitalize">{event.category}</dd></div>
          <div><dt className="text-xs text-ink-faint">Audience</dt><dd className="font-semibold capitalize">{event.audience ?? "school"}</dd></div>
          {event.location ? <div><dt className="text-xs text-ink-faint">Location</dt><dd className="font-semibold">{event.location}</dd></div> : null}
          {event.recurrenceRule && event.recurrenceRule !== "none" ? <div><dt className="text-xs text-ink-faint">Repeats</dt><dd className="font-semibold capitalize">{event.recurrenceRule}</dd></div> : null}
        </dl>
      </div>
    </Dialog>
  );
}

function EventDialog({
  onClose,
  initialDate,
  event,
}: {
  onClose: () => void;
  initialDate: string;
  event?: CalendarEvent;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({
    title: event?.title ?? "",
    description: event?.description ?? "",
    category: event?.category ?? "general",
    startDate: event?.startDate ?? initialDate,
    endDate: event?.endDate ?? initialDate,
    startTime: event?.startTime?.slice(0, 5) ?? "",
    endTime: event?.endTime?.slice(0, 5) ?? "",
    location: event?.location ?? "",
    allDay: event?.allDay ?? true,
    isPublic: event?.isPublic ?? true,
    audience: event?.audience ?? "school",
    recurrenceRule: event?.recurrenceRule ?? "none",
  });
  const save = useMutation({
    mutationFn: () => {
      const body = {
        title: form.title,
        description: form.description || undefined,
        category: form.category,
        startDate: form.startDate,
        endDate: form.endDate,
        startTime: form.allDay ? undefined : form.startTime || undefined,
        endTime: form.allDay ? undefined : form.endTime || undefined,
        location: form.location || undefined,
        allDay: form.allDay,
        isPublic: form.isPublic,
        audience: form.audience,
        recurrenceRule: form.recurrenceRule,
      };
      return event
        ? api.patch(`/calendar/events/${event.id}`, body)
        : api.post("/calendar/events", body);
    },
    onSuccess: async () => {
      toast("success", event ? "Calendar event updated" : "Calendar event created");
      await qc.invalidateQueries({ queryKey: ["calendar-events"] });
      onClose();
    },
  });
  const error = isApiError(save.error)
    ? (Object.values(save.error.fields ?? {})[0] ?? save.error.message)
    : null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  const set = (key: keyof typeof form) => (value: string | boolean) =>
    setForm((old) => ({ ...old, [key]: value }));

  return (
    <Dialog
      open
      onOpenChange={(next) => !next && onClose()}
      title={event ? "Edit calendar event" : "Add calendar event"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="calendar-event-form" loading={save.isPending} disabled={!form.title.trim() || !form.startDate || !form.endDate}>
            Save
          </Button>
        </>
      }
    >
      <form id="calendar-event-form" className="grid gap-4" onSubmit={submit}>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Field label="Event title" required>
          {(p) => <Input {...p} value={form.title} onChange={(e) => set("title")(e.target.value)} />}
        </Field>
        <Field label="Description">
          {(p) => <Textarea {...p} value={form.description} onChange={(e) => set("description")(e.target.value)} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category" required>
            {(p) => <Select {...p} value={form.category} onChange={(e) => set("category")(e.target.value)}>{categories.map((c) => <option key={c} value={c}>{c}</option>)}</Select>}
          </Field>
          <Field label="Audience">
            {(p) => (
              <Select {...p} value={form.audience} onChange={(e) => set("audience")(e.target.value)}>
                <option value="school">Whole school</option>
                <option value="staff">Staff</option>
                <option value="teachers">Teachers</option>
                <option value="parents">Parents</option>
                <option value="students">Students</option>
                <option value="class">Class</option>
                <option value="section">Section</option>
              </Select>
            )}
          </Field>
          <Field label="Start date" required>
            {(p) => <Input {...p} type="date" value={form.startDate} onChange={(e) => set("startDate")(e.target.value)} />}
          </Field>
          <Field label="End date" required>
            {(p) => <Input {...p} type="date" value={form.endDate} onChange={(e) => set("endDate")(e.target.value)} />}
          </Field>
          <Field label="Location">
            {(p) => <Input {...p} value={form.location} onChange={(e) => set("location")(e.target.value)} />}
          </Field>
          <Field label="Repeats">
            {(p) => (
              <Select {...p} value={form.recurrenceRule} onChange={(e) => set("recurrenceRule")(e.target.value)}>
                <option value="none">Does not repeat</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </Select>
            )}
          </Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.allDay} onChange={(e) => set("allDay")(e.target.checked)} /> All day</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.isPublic} onChange={(e) => set("isPublic")(e.target.checked)} /> Published to portal users</label>
          {!form.allDay ? (
            <>
              <Field label="Start time" required>
                {(p) => <Input {...p} type="time" value={form.startTime} onChange={(e) => set("startTime")(e.target.value)} />}
              </Field>
              <Field label="End time" required>
                {(p) => <Input {...p} type="time" value={form.endTime} onChange={(e) => set("endTime")(e.target.value)} />}
              </Field>
            </>
          ) : null}
        </div>
      </form>
    </Dialog>
  );
}
