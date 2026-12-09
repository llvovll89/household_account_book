import {useEffect, useMemo, useRef, useState} from "react";
import {
    Pin,
    Pencil,
    Trash2,
    X,
    Check,
    ChevronDown,
    CalendarDays,
    LayoutGrid,
    CalendarRange,
    Plus,
    Search,
} from "lucide-react";
import type {Memo} from "../types";
import {
    MEMO_CATEGORIES,
    CATEGORY_EMOJI,
    CATEGORY_COLOR,
} from "../types";
import FancyDatePicker from "./FancyDatePicker";
import EmptyState from "./ui/EmptyState";
import {parseYmdLocal, toLocalDateStr, toYearMonth} from "../lib/format";
import {showToast} from "../lib/toast";
import { InlineDialog } from './ui/InlineDialog'

interface Props {
    memos: Memo[];
    onAdd: (
        title: string,
        content: string,
        category?: string,
        date?: string,
        dateEnd?: string,
    ) => void;
    onUpdate: (
        id: string,
        title: string,
        content: string,
        category?: string,
        date?: string,
        dateEnd?: string,
    ) => void;
    onDelete: (id: string) => void;
    onTogglePin: (id: string) => void;
    externalAddTrigger?: number;
}

type MemoQueueItem = {
    title: string;
    content: string;
    category?: string;
    date: string;
    dateEnd?: string;
};

function formatDate(ts: number) {
    const d = new Date(ts);
    const today = new Date();
    const isToday =
        d.getFullYear() === today.getFullYear() &&
        d.getMonth() === today.getMonth() &&
        d.getDate() === today.getDate();
    return isToday
        ? `오늘 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
        : `${d.getMonth() + 1}.${String(d.getDate()).padStart(2, "0")}`;
}

function formatMemoDate(dateStr: string, dateEndStr?: string) {
    const [, m, d] = dateStr.split("-");
    const start = `${parseInt(m)}.${d}`;
    if (!dateEndStr) return start;
    const [, em, ed] = dateEndStr.split("-");
    return `${start}~${parseInt(em)}.${ed}`;
}

// 파스텔 카드 배경 — 실제 색은 테마별로 interface.css의 --memo-card-* 에서 정의
const CARD_COLORS = [
    "var(--memo-card-0)",
    "var(--memo-card-1)",
    "var(--memo-card-2)",
    "var(--memo-card-3)",
    "var(--memo-card-4)",
    "var(--memo-card-5)",
    "var(--memo-card-6)",
];

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

function todayStr() {
    return toLocalDateStr();
}

export default function MemoSection({
    memos: allMemos,
    onAdd,
    onUpdate,
    onDelete,
    onTogglePin,
    externalAddTrigger = 0,
}: Props) {
    const [showForm, setShowForm] = useState(false);
    const [viewMode, setViewMode] = useState<"cards" | "calendar">("cards");
    const [calendarMonth, setCalendarMonth] = useState(() => new Date());
    const [selectedDate, setSelectedDate] = useState<string | null>(null);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [title, setTitle] = useState("");
    const [content, setContent] = useState("");
    const [category, setCategory] = useState(MEMO_CATEGORIES[0]);
    const [date, setDate] = useState(todayStr());
    const [dateEnd, setDateEnd] = useState("");
    const [showDateEnd, setShowDateEnd] = useState(false);
    const [queue, setQueue] = useState<MemoQueueItem[]>([]);
    const [search, setSearch] = useState("");
    const prevExternalAddTriggerRef = useRef(externalAddTrigger);
    const pendingMemoDeleteTimers = useRef<
        Map<string, ReturnType<typeof setTimeout>>
    >(new Map());
    const [pendingDeleteIds, setPendingDeleteIds] = useState<Set<string>>(
        () => new Set(),
    );
    // 실행 취소를 기다리는 메모는 카드·캘린더에서 바로 숨긴다.
    const memos = useMemo(
        () =>
            pendingDeleteIds.size === 0
                ? allMemos
                : allMemos.filter((m) => !pendingDeleteIds.has(m.id)),
        [allMemos, pendingDeleteIds],
    );

    function setMemoPending(id: string, pending: boolean) {
        setPendingDeleteIds((prev) => {
            const next = new Set(prev);
            if (pending) next.add(id);
            else next.delete(id);
            return next;
        });
    }

    function handleDeleteWithUndo(id: string) {
        setMemoPending(id, true);
        const timer = setTimeout(() => {
            onDelete(id);
            pendingMemoDeleteTimers.current.delete(id);
            setMemoPending(id, false);
        }, 3500);
        pendingMemoDeleteTimers.current.set(id, timer);
        showToast("메모가 삭제됐어요", 3500, "info", {
            label: "실행 취소",
            onClick: () => {
                clearTimeout(pendingMemoDeleteTimers.current.get(id));
                pendingMemoDeleteTimers.current.delete(id);
                setMemoPending(id, false);
            },
        });
    }

    const sorted = useMemo(() => {
        const base = [...memos].sort((a, b) => {
            if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
            return b.updatedAt - a.updatedAt;
        });
        if (!search.trim()) return base;
        const q = search.toLowerCase();
        return base.filter(
            (m) =>
                m.title.toLowerCase().includes(q) ||
                m.content.toLowerCase().includes(q) ||
                (m.category ?? "").toLowerCase().includes(q),
        );
    }, [memos, search]);

    const memoByDate = useMemo(() => {
        const map = new Map<string, Memo[]>();
        for (const memo of memos) {
            const startKey =
                memo.date ?? toLocalDateStr(new Date(memo.updatedAt));
            // 기간 메모는 시작일·종료일에만 표시 (중간 날짜 제외)
            const keys = memo.dateEnd ? [startKey, memo.dateEnd] : [startKey];
            for (const key of keys) {
                const prev = map.get(key);
                if (prev) {
                    if (!prev.find((m) => m.id === memo.id)) prev.push(memo);
                } else {
                    map.set(key, [memo]);
                }
            }
        }
        for (const [, arr] of map) {
            arr.sort((a, b) => b.updatedAt - a.updatedAt);
        }
        return map;
    }, [memos]);

    const calendarYearMonth = toYearMonth(calendarMonth);

    const calendarCells = useMemo(() => {
        const year = calendarMonth.getFullYear();
        const month = calendarMonth.getMonth() + 1;
        const firstDay = new Date(year, month - 1, 1).getDay();
        const daysInMonth = new Date(year, month, 0).getDate();
        const today = toLocalDateStr();

        const result: {date: string | null; count: number; isToday: boolean}[] =
            [];

        for (let i = 0; i < firstDay; i++) {
            result.push({date: null, count: 0, isToday: false});
        }

        for (let d = 1; d <= daysInMonth; d++) {
            const date = `${calendarYearMonth}-${String(d).padStart(2, "0")}`;
            const count = memoByDate.get(date)?.length ?? 0;
            result.push({date, count, isToday: date === today});
        }

        return result;
    }, [calendarMonth, calendarYearMonth, memoByDate]);

    const selectedDateMemos = useMemo(() => {
        if (!selectedDate) return [];
        return memoByDate.get(selectedDate) ?? [];
    }, [memoByDate, selectedDate]);

    function openNew() {
        setEditingId(null);
        setTitle("");
        setContent("");
        setCategory(MEMO_CATEGORIES[0]);
        setDate(todayStr());
        setDateEnd("");
        setShowDateEnd(false);
        setQueue([]);
        setShowForm(true);
    }

    useEffect(() => {
        if (externalAddTrigger !== prevExternalAddTriggerRef.current) {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            openNew();
            prevExternalAddTriggerRef.current = externalAddTrigger;
        }
    }, [externalAddTrigger]);

    function openEdit(m: Memo) {
        setEditingId(m.id);
        setTitle(m.title);
        setContent(m.content);
        setCategory(m.category ?? MEMO_CATEGORIES[0]);
        setDate(m.date ?? todayStr());
        if (m.dateEnd) {
            setDateEnd(m.dateEnd);
            setShowDateEnd(true);
        } else {
            setDateEnd("");
            setShowDateEnd(false);
        }
        setQueue([]);
        setShowForm(true);
    }

    function toggleDateEnd() {
        if (showDateEnd) {
            setShowDateEnd(false);
            setDateEnd("");
        } else {
            setShowDateEnd(true);
            setDateEnd(date);
        }
    }

    function buildCurrentItem(): MemoQueueItem | null {
        if (!title.trim() && !content.trim()) return null;
        return {
            title,
            content,
            category: category || undefined,
            date,
            dateEnd: showDateEnd && dateEnd ? dateEnd : undefined,
        };
    }

    function handleAddToQueue() {
        const item = buildCurrentItem();
        if (!item) return;
        setQueue((prev) => [...prev, item]);
        setTitle("");
        setContent("");
        setCategory(MEMO_CATEGORIES[0]);
        setDateEnd("");
        setShowDateEnd(false);
        // 날짜 유지
    }

    function handleSave() {
        const current = buildCurrentItem();
        const isEdit = !!editingId;

        if (isEdit) {
            if (!current) return;
            onUpdate(
                editingId!,
                current.title,
                current.content,
                current.category,
                current.date,
                current.dateEnd,
            );
        } else {
            const all = current ? [...queue, current] : queue;
            if (all.length === 0) return;
            for (const item of all) {
                onAdd(
                    item.title,
                    item.content,
                    item.category,
                    item.date,
                    item.dateEnd,
                );
            }
        }

        setShowForm(false);
        resetForm();
    }

    function resetForm() {
        setTitle("");
        setContent("");
        setCategory(MEMO_CATEGORIES[0]);
        setDate(todayStr());
        setDateEnd("");
        setShowDateEnd(false);
        setEditingId(null);
        setQueue([]);
    }

    function handleCancel() {
        setShowForm(false);
        resetForm();
    }

    const color = CATEGORY_COLOR[category] ?? {
        bg: "rgba(139,149,161,0.12)",
        text: "#8B95A1",
    };

    function prevCalendarMonth() {
        setCalendarMonth(
            (prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1),
        );
    }

    function nextCalendarMonth() {
        setCalendarMonth(
            (prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1),
        );
    }

    function formatSelectedDateLabel(date: string) {
        const d = parseYmdLocal(date);
        return `${d.getMonth() + 1}월 ${d.getDate()}일`;
    }

    return (
        <div className="space-y-3 tab-content">
            <div className="flex items-center gap-2">
                <div className="flex items-center gap-2">
                    <button
                        onClick={() => {
                            setViewMode("cards");
                            setSelectedDate(null);
                        }}
                        aria-pressed={viewMode === "cards"}
                        className={`tap-target px-3 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 ${viewMode === "cards" ? "bg-action text-on-action" : "bg-raised text-muted"}`}
                    >
                        <LayoutGrid size={12} />
                        카드
                    </button>
                    <button
                        onClick={() => setViewMode("calendar")}
                        aria-pressed={viewMode === "calendar"}
                        className={`tap-target px-3 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 ${viewMode === "calendar" ? "bg-action text-on-action" : "bg-raised text-muted"}`}
                    >
                        <CalendarDays size={12} />
                        캘린더
                    </button>
                </div>
                {viewMode === "cards" && memos.length > 0 && (
                    <div className="ml-auto flex items-center gap-1.5 bg-surface rounded-xl px-2.5 py-1.5 min-w-0 max-w-35">
                        <Search size={11} className="text-muted shrink-0" />
                        <input
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="검색..."
                            className="bg-transparent text-white text-xs placeholder:text-tone-slate outline-none w-full min-w-0"
                        />
                        {search && (
                            <button
                                onClick={() => setSearch("")}
                                aria-label="검색어 지우기"
                                className="w-11 h-11 -my-3 -mr-3 flex items-center justify-center shrink-0"
                            >
                                <X size={12} className="text-muted" />
                            </button>
                        )}
                    </div>
                )}
            </div>

            {viewMode === "cards" && sorted.length === 0 && !showForm && (
                <div className="bg-surface rounded-2xl tab-content">
                    {search ? (
                        <EmptyState
                            emoji="🔍"
                            title="검색 결과 없음"
                            description={`"${search}"에 해당하는 메모가 없어요`}
                            action={{ label: "검색 초기화", onClick: () => setSearch("") }}
                        />
                    ) : (
                        <EmptyState
                            emoji="📝"
                            title="메모가 없어요"
                            description="예산 목표, 할 일 등을 기록해보세요"
                            action={{ label: "메모 작성", onClick: openNew }}
                        />
                    )}
                </div>
            )}

            {viewMode === "cards" && sorted.length > 0 && (
                <div className="grid grid-cols-2 gap-3 tab-content">
                    {sorted.map((memo, idx) => {
                        // 삭제/정렬 후에도 카드 색상이 바뀌지 않도록 ID 기반으로 고정
                        const idSum = memo.id
                            .split("")
                            .reduce((s, c) => s + c.charCodeAt(0), 0);
                        const bg = CARD_COLORS[idSum % CARD_COLORS.length];
                        const catColor = memo.category
                            ? (CATEGORY_COLOR[memo.category] ?? {
                                  bg: "rgba(139,149,161,0.12)",
                                  text: "#8B95A1",
                              })
                            : null;
                        return (
                            <div
                                key={memo.id}
                                className="rounded-2xl p-4 flex flex-col gap-2 relative group border border-white/4 list-item-enter"
                                style={{
                                    backgroundColor: bg,
                                    animationDelay: `${idx * 40}ms`,
                                }}
                            >
                                {memo.pinned && (
                                    <div className="absolute top-3.5 right-3.5">
                                        <Pin
                                            size={11}
                                            className="text-warning"
                                            fill="#F5BE3A"
                                        />
                                    </div>
                                )}

                                <h3 className="text-[13px] font-bold text-white leading-tight pr-5 truncate">
                                    {memo.title || "(제목 없음)"}
                                </h3>

                                {/* 카테고리 */}
                                {memo.category && catColor && (
                                    <div
                                        className="flex items-center gap-1 px-2 py-0.5 rounded-lg self-start"
                                        style={{backgroundColor: catColor.bg}}
                                    >
                                        <span className="text-[11px]">
                                            {CATEGORY_EMOJI[memo.category] ??
                                                "📦"}
                                        </span>
                                        <span
                                            className="text-[10px] font-bold"
                                            style={{color: catColor.text}}
                                        >
                                            {memo.category}
                                        </span>
                                    </div>
                                )}

                                {memo.content && (
                                    <p className="text-[12px] text-muted whitespace-pre-wrap line-clamp-4 leading-relaxed flex-1">
                                        {memo.content}
                                    </p>
                                )}

                                <div className="flex flex-wrap items-center justify-between gap-x-1 mt-auto pt-2 border-t border-white/5">
                                    <span className="text-[10px] text-muted">
                                        {memo.date
                                            ? formatMemoDate(
                                                  memo.date,
                                                  memo.dateEnd,
                                              )
                                            : formatDate(memo.updatedAt)}
                                    </span>
                                    <div className="flex -mr-2 -mb-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100 transition-opacity">
                                        <button
                                            onClick={() => onTogglePin(memo.id)}
                                            aria-label={
                                                memo.pinned
                                                    ? "고정 해제"
                                                    : "메모 고정"
                                            }
                                            className="tap-target-y w-9 h-9 flex items-center justify-center rounded-lg hover:bg-white/5 transition-colors"
                                        >
                                            <Pin
                                                size={14}
                                                className={
                                                    memo.pinned
                                                        ? "text-warning"
                                                        : "text-muted"
                                                }
                                            />
                                        </button>
                                        <button
                                            onClick={() => openEdit(memo)}
                                            aria-label="메모 수정"
                                            className="tap-target-y w-9 h-9 flex items-center justify-center rounded-lg hover:bg-white/5 transition-colors"
                                        >
                                            <Pencil
                                                size={14}
                                                className="text-muted"
                                            />
                                        </button>
                                        <button
                                            onClick={() =>
                                                handleDeleteWithUndo(memo.id)
                                            }
                                            aria-label="메모 삭제"
                                            className="tap-target-y w-9 h-9 flex items-center justify-center rounded-lg hover:bg-tone-red/15 transition-colors"
                                        >
                                            <Trash2
                                                size={14}
                                                className="text-expense"
                                            />
                                        </button>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {viewMode === "calendar" && (
                <div className="space-y-3 tab-content">
                    <div className="bg-surface rounded-2xl overflow-hidden">
                        <div className="flex items-center justify-between px-4 py-3 border-b border-white/6">
                            <button
                                onClick={prevCalendarMonth}
                                className="px-2.5 py-1 rounded-lg bg-raised text-muted text-xs font-bold"
                            >
                                이전
                            </button>
                            <span className="text-sm font-bold text-white">
                                {calendarMonth.getFullYear()}년{" "}
                                {calendarMonth.getMonth() + 1}월
                            </span>
                            <button
                                onClick={nextCalendarMonth}
                                className="px-2.5 py-1 rounded-lg bg-raised text-muted text-xs font-bold"
                            >
                                다음
                            </button>
                        </div>

                        <div className="grid grid-cols-7 border-b border-white/6">
                            {WEEKDAYS.map((day, idx) => (
                                <div
                                    key={day}
                                    className={`text-center py-2 text-[11px] font-bold ${idx === 0 ? "text-expense" : idx === 6 ? "text-accent" : "text-muted"}`}
                                >
                                    {day}
                                </div>
                            ))}
                        </div>

                        <div className="grid grid-cols-7">
                            {calendarCells.map((cell, idx) => {
                                const colIdx = idx % 7;
                                const isSelected = cell.date === selectedDate;

                                return (
                                    <button
                                        key={idx}
                                        onClick={() => {
                                            if (!cell.date) return;
                                            setSelectedDate(cell.date);
                                        }}
                                        disabled={!cell.date}
                                        className={`relative flex flex-col items-center justify-start pt-1.5 pb-1 min-h-14.5 border-r border-b border-white/4 transition-colors ${(idx + 1) % 7 === 0 ? "border-r-0" : ""} ${isSelected ? "bg-tone-blue/15" : cell.date ? "hover:bg-white/4" : ""}`}
                                    >
                                        {cell.date && (
                                            <>
                                                <span
                                                    className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${cell.isToday ? "bg-action text-on-action" : colIdx === 0 ? "text-tone-red/80" : colIdx === 6 ? "text-tone-blue/80" : "text-fg-strong"}`}
                                                >
                                                    {parseInt(
                                                        cell.date.split("-")[2],
                                                        10,
                                                    )}
                                                </span>
                                                {cell.count > 0 && (
                                                    <>
                                                        <span className="mt-0.5 text-[10px] font-semibold text-muted">
                                                            {cell.count}개
                                                        </span>
                                                        <div className="w-1 h-1 rounded-full mt-0.5 bg-action text-on-action" />
                                                    </>
                                                )}
                                            </>
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>
            )}

            {selectedDate && (
                <InlineDialog
                    onClose={() => setSelectedDate(null)}
                    label={`${formatSelectedDateLabel(selectedDate)} 일정`}
                    containerClassName="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
                    panelClassName="modal-panel w-full max-w-md bg-surface rounded-2xl overflow-hidden border border-white/8 max-h-[75vh] flex flex-col"
                >
                        <div className="px-4 py-3 border-b border-white/6 flex items-center justify-between shrink-0">
                            <p className="text-sm font-bold text-white">
                                {formatSelectedDateLabel(selectedDate)} 일정
                            </p>
                            <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-muted">
                                    {selectedDateMemos.length}개
                                </span>
                                <button
                                    onClick={() => setSelectedDate(null)}
                                    className="w-11 h-11 rounded-full bg-raised flex items-center justify-center"
                                    aria-label="상세 닫기"
                                >
                                    <X size={12} className="text-muted" />
                                </button>
                            </div>
                        </div>

                        {selectedDateMemos.length === 0 ? (
                            <div className="py-10 text-center flex flex-col items-center gap-2">
                                <span className="text-3xl">📅</span>
                                <p className="text-sm text-muted">
                                    이 날짜에는 메모가 없어요
                                </p>
                                <button
                                    onClick={() => {
                                        setSelectedDate(null);
                                        openNew();
                                    }}
                                    className="mt-2 text-xs font-bold px-4 py-2 rounded-xl bg-raised text-muted hover:text-white hover:bg-tone-hover transition-colors"
                                >
                                    메모 작성
                                </button>
                            </div>
                        ) : (
                            <div className="overflow-y-auto">
                                {selectedDateMemos.map((memo, idx) => {
                                    const catColor = memo.category
                                        ? (CATEGORY_COLOR[memo.category] ?? {
                                              bg: "rgba(139,149,161,0.12)",
                                              text: "#8B95A1",
                                          })
                                        : null;
                                    return (
                                        <div
                                            key={memo.id}
                                            className={`px-4 py-3 ${idx < selectedDateMemos.length - 1 ? "border-b border-white/4" : ""}`}
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0">
                                                    <p className="text-sm font-bold text-white truncate">
                                                        {memo.title ||
                                                            "(제목 없음)"}
                                                    </p>
                                                    {memo.content && (
                                                        <p className="text-xs text-muted mt-1 whitespace-pre-wrap line-clamp-3">
                                                            {memo.content}
                                                        </p>
                                                    )}
                                                    {memo.category &&
                                                        catColor && (
                                                            <div
                                                                className="inline-flex items-center gap-1 mt-2 px-2 py-0.5 rounded-lg"
                                                                style={{
                                                                    backgroundColor:
                                                                        catColor.bg,
                                                                }}
                                                            >
                                                                <span className="text-[11px]">
                                                                    {CATEGORY_EMOJI[
                                                                        memo
                                                                            .category
                                                                    ] ?? "📦"}
                                                                </span>
                                                                <span
                                                                    className="text-[10px] font-bold"
                                                                    style={{
                                                                        color: catColor.text,
                                                                    }}
                                                                >
                                                                    {
                                                                        memo.category
                                                                    }
                                                                </span>
                                                            </div>
                                                        )}
                                                    {memo.dateEnd && (
                                                        <p className="text-[10px] text-accent mt-1 font-semibold">
                                                            {formatMemoDate(
                                                                memo.date ??
                                                                    selectedDate,
                                                                memo.dateEnd,
                                                            )}{" "}
                                                            기간
                                                        </p>
                                                    )}
                                                </div>
                                                <div className="flex -my-1 -mr-1 shrink-0">
                                                    <button
                                                        onClick={() =>
                                                            onTogglePin(memo.id)
                                                        }
                                                        aria-label={
                                                            memo.pinned
                                                                ? "고정 해제"
                                                                : "메모 고정"
                                                        }
                                                        className="w-10 h-10 flex items-center justify-center rounded-lg hover:bg-white/5 transition-colors"
                                                    >
                                                        <Pin
                                                            size={14}
                                                            className={
                                                                memo.pinned
                                                                    ? "text-warning"
                                                                    : "text-muted"
                                                            }
                                                        />
                                                    </button>
                                                    <button
                                                        onClick={() => {
                                                            setSelectedDate(
                                                                null,
                                                            );
                                                            openEdit(memo);
                                                        }}
                                                        aria-label="메모 수정"
                                                        className="w-10 h-10 flex items-center justify-center rounded-lg hover:bg-white/5 transition-colors"
                                                    >
                                                        <Pencil
                                                            size={14}
                                                            className="text-muted"
                                                        />
                                                    </button>
                                                    <button
                                                        onClick={() =>
                                                            handleDeleteWithUndo(
                                                                memo.id,
                                                            )
                                                        }
                                                        aria-label="메모 삭제"
                                                        className="w-10 h-10 flex items-center justify-center rounded-lg hover:bg-tone-red/15 transition-colors"
                                                    >
                                                        <Trash2
                                                            size={14}
                                                            className="text-expense"
                                                        />
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                </InlineDialog>
            )}

            {showForm && (
                <InlineDialog
                    onClose={handleCancel}
                    label="메모 입력"
                    containerClassName="fixed inset-0 z-50 bg-black/60 flex items-end justify-center modal-backdrop"
                    panelClassName="bg-surface w-full max-w-lg rounded-t-[28px] max-h-[90vh] flex flex-col border-t border-white/6 modal-panel"
                >
                        <div className="flex justify-center pt-3 pb-1 shrink-0">
                            <div className="w-9 h-1 bg-white/10 rounded-full" />
                        </div>

                        <div className="overflow-y-auto flex-1 px-5 pb-5 space-y-4">
                            <div className="flex items-center justify-between pt-1">
                                <div>
                                    <h3 className="text-[17px] font-bold text-white">
                                        {editingId ? "메모 수정" : "새 메모"}
                                    </h3>
                                    {queue.length > 0 && (
                                        <p className="text-xs text-accent font-semibold mt-0.5">
                                            대기 중 {queue.length}건
                                        </p>
                                    )}
                                </div>
                                <button
                                    onClick={handleCancel}
                                    aria-label="닫기"
                                    className="w-11 h-11 rounded-full bg-raised flex items-center justify-center"
                                >
                                    <X size={14} className="text-muted" />
                                </button>
                            </div>

                            {/* 대기열 */}
                            {queue.length > 0 && (
                                <div className="bg-raised rounded-2xl overflow-hidden">
                                    {queue.map((item, idx) => (
                                        <div
                                            key={idx}
                                            className={`flex items-center gap-2 px-3 py-2.5 ${idx < queue.length - 1 ? "border-b border-white/4" : ""}`}
                                        >
                                            <div className="flex-1 min-w-0">
                                                <p className="text-[12px] font-bold text-white truncate">
                                                    {item.title ||
                                                        "(제목 없음)"}
                                                </p>
                                                <p className="text-[10px] text-muted">
                                                    {item.dateEnd
                                                        ? `${item.date}~${item.dateEnd}`
                                                        : item.date}
                                                </p>
                                            </div>
                                            <button
                                                onClick={() =>
                                                    setQueue((prev) =>
                                                        prev.filter(
                                                            (_, i) => i !== idx,
                                                        ),
                                                    )
                                                }
                                                className="w-11 h-11 -my-2 -mr-2 rounded-full flex items-center justify-center shrink-0 hover:bg-tone-red/15 transition-colors"
                                                aria-label="대기열에서 제거"
                                            >
                                                <X
                                                    size={10}
                                                    className="text-expense"
                                                />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            )}

                            <input
                                type="text"
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                                placeholder="제목"
                                autoFocus
                                className="w-full text-[17px] font-bold text-white placeholder-tone-slate focus:outline-none bg-transparent"
                            />
                            <textarea
                                value={content}
                                onChange={(e) => {
                                    setContent(e.target.value);
                                    e.currentTarget.style.height = "auto";
                                    e.currentTarget.style.height = `${Math.min(e.currentTarget.scrollHeight, 240)}px`;
                                }}
                                placeholder="내용을 입력하세요..."
                                rows={4}
                                className="w-full text-[14px] text-muted placeholder-tone-slate focus:outline-none resize-none leading-relaxed bg-transparent"
                                style={{minHeight: "96px"}}
                            />

                            <div className="h-px bg-white/6" />

                            {/* 날짜 섹션 */}
                            <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                    <p className="text-[10px] font-semibold text-muted uppercase tracking-wide">
                                        날짜
                                    </p>
                                    <button
                                        type="button"
                                        onClick={toggleDateEnd}
                                        className={`flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-lg transition-colors ${
                                            showDateEnd
                                                ? "bg-tone-blue/20 text-accent"
                                                : "bg-raised text-muted hover:text-tone-gray"
                                        }`}
                                    >
                                        <CalendarRange size={10} />
                                        기간 설정
                                    </button>
                                </div>

                                {!showDateEnd ? (
                                    <div className="grid grid-cols-2 gap-2">
                                        <div className="bg-raised rounded-xl px-3 py-2.5">
                                            <p className="text-[10px] font-semibold text-muted mb-1 uppercase tracking-wide">
                                                날짜
                                            </p>
                                            <FancyDatePicker
                                                value={date}
                                                onChange={setDate}
                                                size="sm"
                                            />
                                        </div>
                                        <div className="bg-raised rounded-xl px-3 py-2.5">
                                            <p className="text-[10px] font-semibold text-muted mb-1 uppercase tracking-wide">
                                                카테고리
                                            </p>
                                            <div className="flex items-center gap-1.5">
                                                <div
                                                    className="w-5 h-5 rounded-lg flex items-center justify-center text-xs shrink-0"
                                                    style={{
                                                        backgroundColor:
                                                            color.bg,
                                                    }}
                                                >
                                                    {CATEGORY_EMOJI[category] ??
                                                        "📦"}
                                                </div>
                                                <div className="relative flex-1 min-w-0">
                                                    <select
                                                        value={category}
                                                        onChange={(e) =>
                                                            setCategory(
                                                                e.target.value,
                                                            )
                                                        }
                                                        className="w-full appearance-none bg-transparent text-[13px] font-bold focus:outline-none pr-4 truncate"
                                                        style={{
                                                            color: color.text,
                                                        }}
                                                    >
                                                        {MEMO_CATEGORIES.map((c) => (
                                                            <option
                                                                key={c}
                                                                value={c}
                                                                className="bg-raised text-white"
                                                            >
                                                                {c}
                                                            </option>
                                                        ))}
                                                    </select>
                                                    <ChevronDown
                                                        size={11}
                                                        className="absolute right-0 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="space-y-2">
                                        <div className="grid grid-cols-2 gap-2">
                                            <div className="bg-raised rounded-xl px-3 py-2.5">
                                                <p className="text-[10px] font-semibold text-muted mb-1 uppercase tracking-wide">
                                                    시작일
                                                </p>
                                                <FancyDatePicker
                                                    value={date}
                                                    onChange={setDate}
                                                    size="sm"
                                                />
                                            </div>
                                            <div className="bg-raised rounded-xl px-3 py-2.5">
                                                <p className="text-[10px] font-semibold text-muted mb-1 uppercase tracking-wide">
                                                    종료일
                                                </p>
                                                <FancyDatePicker
                                                    value={dateEnd || date}
                                                    onChange={setDateEnd}
                                                    min={date}
                                                    size="sm"
                                                />
                                            </div>
                                        </div>
                                        <div className="bg-raised rounded-xl px-3 py-2.5">
                                            <p className="text-[10px] font-semibold text-muted mb-1 uppercase tracking-wide">
                                                카테고리
                                            </p>
                                            <div className="flex items-center gap-1.5">
                                                <div
                                                    className="w-5 h-5 rounded-lg flex items-center justify-center text-xs shrink-0"
                                                    style={{
                                                        backgroundColor:
                                                            color.bg,
                                                    }}
                                                >
                                                    {CATEGORY_EMOJI[category] ??
                                                        "📦"}
                                                </div>
                                                <div className="relative flex-1 min-w-0">
                                                    <select
                                                        value={category}
                                                        onChange={(e) =>
                                                            setCategory(
                                                                e.target.value,
                                                            )
                                                        }
                                                        className="w-full appearance-none bg-transparent text-[13px] font-bold focus:outline-none pr-4 truncate"
                                                        style={{
                                                            color: color.text,
                                                        }}
                                                    >
                                                        {MEMO_CATEGORIES.map((c) => (
                                                            <option
                                                                key={c}
                                                                value={c}
                                                                className="bg-raised text-white"
                                                            >
                                                                {c}
                                                            </option>
                                                        ))}
                                                    </select>
                                                    <ChevronDown
                                                        size={11}
                                                        className="absolute right-0 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div className="flex justify-end gap-2 pt-1 border-t border-white/6">
                                <button
                                    onClick={handleCancel}
                                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold text-muted bg-raised hover:bg-tone-hover transition-colors"
                                >
                                    <X size={13} /> 취소
                                </button>
                                {!editingId && (
                                    <button
                                        type="button"
                                        onClick={handleAddToQueue}
                                        className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold text-muted bg-raised hover:bg-tone-hover transition-colors"
                                    >
                                        <Plus size={13} /> 항목 추가
                                    </button>
                                )}
                                <button
                                    onClick={handleSave}
                                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold bg-action text-on-action hover:bg-action-hover transition-colors"
                                >
                                    <Check size={13} />
                                    {editingId
                                        ? "저장"
                                        : queue.length > 0
                                          ? `전체 저장 (${queue.length + (title.trim() || content.trim() ? 1 : 0)}건)`
                                          : "저장"}
                                </button>
                            </div>
                        </div>
                </InlineDialog>
            )}
        </div>
    );
}
