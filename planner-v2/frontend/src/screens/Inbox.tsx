import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Empty } from "../components/Empty";
import { createTask, getInbox, getTasks, patchTask, resolveInbox } from "../api";
import type { InboxItem, Priority, Project, Task } from "../types";
import { AttachmentThumb } from "../components/AttachmentThumb";
import { TaskItem } from "../components/TaskItem";
import { BatchBar } from "../components/BatchBar";
import { PriorityPicker } from "../components/pickers";
import { resolveColor } from "../lib/projectColor";
import { PRIO_RANK, projectRankMap } from "../lib/taskSort";

// Для пользователя Inbox — единая лента. Внутренние InboxItem и Task смешиваются
// по created_at; тип записи не создаёт отдельную видимую секцию.

const MONTH_SHORT = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

function pad(n: number): string {
  return `${n}`.padStart(2, "0");
}
function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function dayLabel(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  const today = new Date();
  const tKey = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const yest = new Date(today);
  yest.setDate(today.getDate() - 1);
  const yKey = `${yest.getFullYear()}-${pad(yest.getMonth() + 1)}-${pad(yest.getDate())}`;
  if (key === tKey) return "Сегодня";
  if (key === yKey) return "Вчера";
  const base = `${d} ${MONTH_SHORT[m - 1]}`;
  return y === today.getFullYear() ? base : `${base} ${y}`;
}
function hasPhoto(it: InboxItem): boolean {
  return !!it.attachments?.some((attachment) => attachment.kind === "photo");
}
function hasLink(it: InboxItem): boolean {
  return it.kind === "link" || !!it.attachments?.some((attachment) => attachment.kind === "link");
}
function inboxMeta(it: InboxItem): string | null {
  if (hasPhoto(it)) return "фото";
  if (hasLink(it)) return "ссылка";
  return it.source === "session" ? "из сессий" : null;
}
// Заголовок сырой карточки: текст подписи, иначе осмысленный фоллбэк (не «(photo)»).
function inboxTitle(it: InboxItem): string {
  if (it.raw_content) return it.raw_content;
  if (hasPhoto(it) || it.kind === "photo") return "Фото без подписи";
  return "Без названия";
}

export function Inbox({
  onChange, onOpenTask, reloadKey = 0, projectsById,
}: {
  onChange: () => void;
  onOpenTask?: (t: Task) => void;
  reloadKey?: number;
  projectsById?: Map<number, Project>;
}) {
  const [items, setItems] = useState<InboxItem[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [priorityTargets, setPriorityTargets] = useState<Task[]>([]);
  const [priorityOpen, setPriorityOpen] = useState(false);
  const busy = useRef(false);

  async function load() {
    const [rawItems, inboxTasks] = await Promise.all([getInbox(), getTasks("inbox")]);
    setItems(rawItems);
    setTasks(inboxTasks.filter((task) => task.status === "todo" || task.status === "in_progress"));
  }
  useEffect(() => {
    load();
  }, [reloadKey]);

  const feed = useMemo(() => {
    const entries = [
      ...items.map((item) => ({
        key: `capture-${item.id}`,
        createdAt: item.created_at,
        capture: item,
        task: null,
      })),
      ...tasks.map((task) => ({
        key: `task-${task.id}`,
        createdAt: task.created_at ?? "1970-01-01T00:00:00Z",
        capture: null,
        task,
      })),
    ];
    return entries.sort((a, b) => {
      const byDate = Date.parse(b.createdAt) - Date.parse(a.createdAt);
      if (byDate !== 0) return byDate;
      return b.key.localeCompare(a.key);
    });
  }, [items, tasks]);

  // Иерархия Inbox:
  // день создания ↓ → «без проекта» → проекты в живом порядке шторки →
  // внутри проекта priority ↓, а при равном priority created_at ↓.
  //
  // Raw capture и задача технического is_inbox-проекта для пользователя одинаково
  // «не разобраны по проекту», поэтому лежат в первом bucket дня по свежести.
  const groups = useMemo(() => {
    const map = new Map<string, typeof feed>();
    for (const entry of feed) {
      const k = dayKey(entry.createdAt);
      const arr = map.get(k);
      if (arr) arr.push(entry);
      else map.set(k, [entry]);
    }
    const byId = projectsById ?? new Map<number, Project>();
    const rank = projectRankMap(byId);
    return [...map.entries()].map(([key, entries]) => {
      const buckets = new Map<number | "none", typeof entries>();
      for (const entry of entries) {
        const project = entry.task?.project_id != null
          ? byId.get(entry.task.project_id)
          : undefined;
        const bucketKey = project && !project.is_inbox ? project.id : "none";
        const bucket = buckets.get(bucketKey);
        if (bucket) bucket.push(entry);
        else buckets.set(bucketKey, [entry]);
      }
      const orderedBuckets = [...buckets.entries()].sort(([a], [b]) => {
        if (a === "none") return -1;
        if (b === "none") return 1;
        return (rank.get(a) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b) ?? Number.MAX_SAFE_INTEGER);
      });
      const ordered = orderedBuckets.flatMap(([bucketKey, bucket]) =>
        bucket.sort((a, b) => {
          if (bucketKey !== "none" && a.task && b.task) {
            const byPriority = PRIO_RANK[b.task.priority] - PRIO_RANK[a.task.priority];
            if (byPriority !== 0) return byPriority;
          }
          const byDate = Date.parse(b.createdAt) - Date.parse(a.createdAt);
          if (byDate !== 0) return byDate;
          return b.key.localeCompare(a.key);
        }),
      );
      return [key, ordered] as const;
    });
  }, [feed, projectsById]);

  const selectedTasks = useMemo(
    () => tasks.filter((task) => selected.has(task.id)),
    [tasks, selected],
  );

  const enterSelect = useCallback((task: Task) => {
    setSelectMode(true);
    setSelected(new Set([task.id]));
  }, []);

  const toggleSelect = useCallback((task: Task) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(task.id)) next.delete(task.id);
      else next.add(task.id);
      return next;
    });
  }, []);

  function exitSelect() {
    setSelectMode(false);
    setSelected(new Set());
  }

  function selectAllTasks() {
    setSelected(new Set(tasks.map((task) => task.id)));
  }

  function openPriorityPicker() {
    if (selectedTasks.length === 0) return;
    setPriorityTargets(selectedTasks);
    setPriorityOpen(true);
    exitSelect();
  }

  async function applyPriority(priority: Priority) {
    const ids = new Set(priorityTargets.map((task) => task.id));
    setTasks((current) =>
      current.map((task) => (ids.has(task.id) ? { ...task, priority } : task)),
    );
    setPriorityOpen(false);
    try {
      await Promise.all(
        priorityTargets.map((task) => patchTask(task.id, { priority })),
      );
      onChange();
    } catch {
      await load();
    }
  }

  // Одно действие: тап превращает raw capture в задачу Inbox и открывает её деталь.
  async function promote(it: InboxItem) {
    if (busy.current) return;
    busy.current = true;
    try {
      const task = await createTask(inboxTitle(it)); // project null → Входящие, дальше меняешь в детали
      await resolveInbox(it.id, task.id);            // перенос вложений + пометка разобранным
      await load();
      onChange();
      onOpenTask?.(task);
    } finally {
      busy.current = false;
    }
  }

  async function archiveCapture(it: InboxItem) {
    if (busy.current) return;
    busy.current = true;
    try {
      await resolveInbox(it.id);
      await load();
      onChange();
    } finally {
      busy.current = false;
    }
  }

  async function archiveTask(task: Task) {
    await patchTask(task.id, { status: "archived" });
    await load();
    onChange();
  }

  if (items.length === 0 && tasks.length === 0) {
    return <Empty text="Inbox пуст. Кидай мысли боту в Telegram." />;
  }

  return (
    <>
      {selectMode && (
        <div className="select-head">
          <button className="select-x" onClick={exitSelect} aria-label="Отменить выбор">Отмена</button>
          <span className="select-n">Выбрано: {selected.size}</span>
          <button className="select-all" onClick={selectAllTasks}>Выбрать всё</button>
        </div>
      )}

      {groups.map(([key, list]) => (
        <div key={key}>
          <div className="group-head" style={{ cursor: "default" }}>
            <span className="gh-name">{dayLabel(key)}</span>
            <span className="gh-cnt">{list.length}</span>
          </div>
          <div className="list">
            {list.map((entry) => {
              if (entry.task) {
                return (
                  <TaskItem
                    key={entry.key}
                    task={entry.task}
                    onToggle={archiveTask}
                    toggleLabel="Архивировать входящее"
                    onOpen={onOpenTask}
                    color={resolveColor(entry.task.project_id, projectsById ?? new Map())}
                    selectMode={selectMode}
                    selected={selected.has(entry.task.id)}
                    onLongPress={enterSelect}
                    onSelectToggle={toggleSelect}
                  />
                );
              }

              const it = entry.capture!;
              const meta = inboxMeta(it);
              return (
                <div key={entry.key} className="task-row">
                  <button
                    type="button"
                    className="checkbox inbox-archive"
                    aria-label="Архивировать входящее"
                    onClick={() => {
                      if (!selectMode) archiveCapture(it);
                    }}
                  />
                  <div
                    className="inbox-open-area grow"
                    onClick={() => {
                      if (!selectMode) promote(it);
                    }}
                    onKeyDown={(event) => {
                      if (!selectMode && (event.key === "Enter" || event.key === " ")) {
                        event.preventDefault();
                        promote(it);
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    aria-label={`Открыть входящее: ${inboxTitle(it)}`}
                  >
                    <div className="grow">
                      <div>{inboxTitle(it)}</div>
                      {meta && (
                        <div className="muted mono" style={{ fontSize: 13, marginTop: 2 }}>
                          {meta}
                        </div>
                      )}
                    </div>
                    {!!it.attachments?.[0] && (
                      <AttachmentThumb attachment={it.attachments[0]} className="ti-thumb" />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}

      {selectMode && (
        <BatchBar
          count={selected.size}
          onPriority={openPriorityPicker}
        />
      )}
      {priorityOpen && (
        <PriorityPicker
          value="none"
          onPick={applyPriority}
          onClose={() => setPriorityOpen(false)}
        />
      )}
    </>
  );
}
