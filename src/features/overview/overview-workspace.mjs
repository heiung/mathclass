// Copyright (c) 2026 HeiuNG. All Rights Reserved.
// Bộ trợ giúp thuần túy cho trang Tổng quan (/overview) — Trung tâm bồi dưỡng năng khiếu
// Tuân thủ nghiêm ngặt CSP (không dùng inline style) và múi giờ Việt Nam (Asia/Ho_Chi_Minh).

import {
  weekDays,
  classGrade,
  formatClassDisplayName,
  sortClasses,
  addIsoDays,
  parseIsoDateParts,
  isoDayOfWeek,
  timeZone
} from '../../../shared/classroom.mjs';

const SHORT_DAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

const WEEKDAY_SHORT_TO_ISO = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7
};

const NAMED_VI_DAY_TOKENS = [
  { re: /(?<!\p{L})thứ\s*hai(?!\p{L})/giu, day: 1 },
  { re: /(?<!\p{L})thứ\s*ba(?!\p{L})/giu, day: 2 },
  { re: /(?<!\p{L})thứ\s*tư(?!\p{L})/giu, day: 3 },
  { re: /(?<!\p{L})thứ\s*năm(?!\p{L})/giu, day: 4 },
  { re: /(?<!\p{L})thứ\s*sáu(?!\p{L})/giu, day: 5 },
  { re: /(?<!\p{L})thứ\s*bảy(?!\p{L})/giu, day: 6 },
  { re: /(?<!\p{L})(?:chủ\s*nhật|cn)(?!\p{L})/giu, day: 7 }
];

const TIME_RANGE_REGEX = /(\d{1,2})\s*[:h]\s*(\d{2})\s*[–—\-]\s*(\d{1,2})\s*[:h]\s*(\d{2})/i;

/**
 * Lấy thông tin ngày giờ hiện tại theo múi giờ Asia/Ho_Chi_Minh.
 */
export function getVietnamNowParts(now = Date.now()) {
  const ts = Number.isFinite(Number(now)) ? Number(now) : Date.now();
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });
  const map = {};
  for (const part of fmt.formatToParts(new Date(ts))) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  const isoDay = WEEKDAY_SHORT_TO_ISO[map.weekday] || 1;
  const hour = Number.parseInt(map.hour, 10) % 24;
  const minute = Number.parseInt(map.minute, 10) || 0;
  const dayName = weekDays[isoDay - 1] || 'Thứ Hai';
  const day = String(map.day || '01').padStart(2, '0');
  const month = String(map.month || '01').padStart(2, '0');
  const year = String(map.year || '2026');
  return {
    isoDay,
    hour,
    minute,
    minutesOfDay: hour * 60 + minute,
    dayName,
    yearNum: Number.parseInt(year, 10) || 2026,
    monthNum: Number.parseInt(month, 10) || 1,
    dayNum: Number.parseInt(day, 10) || 1,
    isoDate: `${year}-${month}-${day}`,
    dateLabel: `${dayName}, ${day}/${month}/${year}`
  };
}

/**
 * Chuyển chuỗi giờ ("HH:MM" hoặc "HHhMM") sang tổng số phút trong ngày.
 */
export function parseTimeToMinutes(value) {
  const match = /^\s*(\d{1,2})\s*[:h]\s*(\d{2})\s*$/i.exec(String(value || ''));
  if (!match) return null;
  const hour = Number.parseInt(match[1], 10);
  const minute = Number.parseInt(match[2], 10);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }
  return hour * 60 + minute;
}

function formatHHMM(minutes) {
  const h = String(Math.floor(minutes / 60)).padStart(2, '0');
  const m = String(minutes % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function parseDaysFromSegmentPrefix(prefix) {
  const found = [];
  const addDay = dayNum => {
    if (dayNum >= 1 && dayNum <= 7 && !found.includes(dayNum)) found.push(dayNum);
  };

  let scrubbed = String(prefix || '');
  for (const { re, day } of NAMED_VI_DAY_TOKENS) {
    re.lastIndex = 0;
    if (re.test(scrubbed)) addDay(day);
    re.lastIndex = 0;
    scrubbed = scrubbed.replace(re, ' ');
  }

  // Hỗ trợ dạng rút gọn nhiều thứ liên tiếp: "Thứ 2, 5" hoặc "Thứ 3, 5, 7" hoặc "T2, T6"
  const thuListRegex = /(?<!\p{L})(?:thứ|t)\s*([2-7](?:\s*[,/&và\-]\s*(?:thứ|t)?\s*[2-7])*)(?!\d)/giu;
  let match;
  while ((match = thuListRegex.exec(scrubbed)) !== null) {
    const nums = match[1].match(/[2-7]/g) || [];
    for (const digit of nums) addDay(Number(digit) - 1);
  }

  return found;
}

/**
 * Trích xuất danh sách khung giờ học chuẩn {day, start, end} từ dữ liệu lớp học.
 */
export function extractClassScheduleSlots(klass) {
  if (!klass || typeof klass !== 'object') return [];

  const structured = Array.isArray(klass.scheduleSlots)
    ? klass.scheduleSlots
    : Array.isArray(klass.schedule_slots)
      ? klass.schedule_slots
      : null;

  const validStructured = [];
  if (structured && structured.length) {
    for (const slot of structured) {
      if (!slot || !Number.isInteger(slot.day) || slot.day < 1 || slot.day > 7) continue;
      const startMin = parseTimeToMinutes(slot.start);
      const endMin = parseTimeToMinutes(slot.end);
      if (startMin === null || endMin === null || endMin <= startMin) continue;
      validStructured.push({
        day: slot.day,
        start: formatHHMM(startMin),
        end: formatHHMM(endMin),
        startMin,
        endMin
      });
    }
  }
  if (validStructured.length) {
    return validStructured.sort((a, b) => a.day - b.day || a.startMin - b.startMin);
  }

  const rawText = String(klass.schedule || '').trim();
  if (!rawText) return [];

  const parsed = [];
  const seen = new Set();
  for (const segment of rawText.split(/[;\n]+/)) {
    const clean = segment.trim();
    if (!clean) continue;
    const rangeMatch = TIME_RANGE_REGEX.exec(clean);
    if (!rangeMatch) continue;
    const startStr = `${rangeMatch[1].padStart(2, '0')}:${rangeMatch[2]}`;
    const endStr = `${rangeMatch[3].padStart(2, '0')}:${rangeMatch[4]}`;
    const startMin = parseTimeToMinutes(startStr);
    const endMin = parseTimeToMinutes(endStr);
    if (startMin === null || endMin === null || endMin <= startMin) continue;

    const prefix = clean.slice(0, rangeMatch.index);
    const days = parseDaysFromSegmentPrefix(prefix);
    for (const day of days) {
      const key = `${day}|${startStr}|${endStr}`;
      if (seen.has(key)) continue;
      seen.add(key);
      parsed.push({ day, start: startStr, end: endStr, startMin, endMin });
    }
  }

  return parsed.sort((a, b) => a.day - b.day || a.startMin - b.startMin);
}

/**
 * Xây dựng lịch học/dạy sắp tới trong 7 ngày tới tính từ thời điểm hiện tại (giờ Việt Nam).
 */
export function buildUpcomingScheduleItems(classesList = [], now = Date.now()) {
  const nowParts = getVietnamNowParts(now);
  const items = [];

  for (const klass of sortClasses(Array.isArray(classesList) ? classesList : [])) {
    const slots = extractClassScheduleSlots(klass);
    const grade = classGrade(klass.name);
    for (const slot of slots) {
      let dayOffset = (slot.day - nowParts.isoDay + 7) % 7;
      let status = 'upcoming';
      if (dayOffset === 0) {
        if (slot.endMin <= nowParts.minutesOfDay) {
          dayOffset = 7;
        } else if (slot.startMin <= nowParts.minutesOfDay) {
          status = 'live';
        } else {
          status = 'today';
        }
      } else if (dayOffset === 1) {
        status = 'tomorrow';
      }

      const dayName = weekDays[slot.day - 1] || 'Thứ Hai';
      const relativeDayLabel =
        status === 'live' || status === 'today'
          ? 'Hôm nay'
          : status === 'tomorrow'
            ? 'Ngày mai'
            : dayName;

      items.push({
        classObj: klass,
        classId: klass.id,
        className: formatClassDisplayName(klass.name),
        grade,
        day: slot.day,
        dayName,
        relativeDayLabel,
        start: slot.start,
        end: slot.end,
        timeRange: `${slot.start}–${slot.end}`,
        startMin: slot.startMin,
        endMin: slot.endMin,
        dayOffset,
        status
      });
    }
  }

  items.sort(
    (a, b) =>
      a.dayOffset - b.dayOffset ||
      a.startMin - b.startMin ||
      a.grade - b.grade ||
      a.className.localeCompare(b.className, 'vi')
  );
  return items;
}

function resolveWeekEventStatus(day, startMin, endMin, nowParts) {
  if (day < nowParts.isoDay) return 'past';
  if (day > nowParts.isoDay) return 'upcoming';
  if (endMin <= nowParts.minutesOfDay) return 'past';
  if (startMin <= nowParts.minutesOfDay) return 'live';
  return 'today';
}

function compactClassLabel(name) {
  const clean = String(name || '').trim();
  return clean.replace(/^Lớp\s+/i, '').trim() || clean;
}

function layoutDayCalendarEvents(dayEvents, startHour, totalRows) {
  if (!dayEvents.length) return [];
  const sorted = [...dayEvents].sort(
    (a, b) =>
      a.startMin - b.startMin ||
      b.endMin - a.endMin ||
      a.grade - b.grade ||
      a.className.localeCompare(b.className, 'vi')
  );

  const clusters = [];
  let currentCluster = [];
  let clusterMaxEnd = -1;

  for (const ev of sorted) {
    if (!currentCluster.length || ev.startMin < clusterMaxEnd) {
      currentCluster.push(ev);
      if (ev.endMin > clusterMaxEnd) clusterMaxEnd = ev.endMin;
    } else {
      clusters.push(currentCluster);
      currentCluster = [ev];
      clusterMaxEnd = ev.endMin;
    }
  }
  if (currentCluster.length) clusters.push(currentCluster);

  const gridStartMin = startHour * 60;
  const laidOut = [];

  for (const cluster of clusters) {
    const laneEnds = [];
    const assigned = [];
    for (const ev of cluster) {
      let chosen = laneEnds.findIndex(endMin => endMin <= ev.startMin);
      if (chosen === -1) {
        chosen = laneEnds.length;
        laneEnds.push(ev.endMin);
      } else {
        laneEnds[chosen] = ev.endMin;
      }
      assigned.push({ ev, chosen });
    }
    const laneCount = Math.min(6, Math.max(1, laneEnds.length));
    for (const { ev, chosen } of assigned) {
      const rowStart = Math.max(1, Math.min(totalRows, Math.round((ev.startMin - gridStartMin) / 15) + 1));
      const rawSpan = Math.max(2, Math.round((ev.endMin - ev.startMin) / 15));
      const rowSpan = Math.min(40, Math.max(1, Math.min(totalRows - rowStart + 1, rawSpan)));
      laidOut.push({
        ...ev,
        laneIndex: Math.min(laneCount - 1, chosen),
        laneCount,
        rowStart,
        rowSpan
      });
    }
  }

  return laidOut;
}

/**
 * Xây dựng dữ liệu khung Lịch tuần kiểu Google Calendar (Thứ 2 → Chủ nhật, giờ Việt Nam)
 * phản ánh lịch cố định và mọi điều chỉnh buổi học trong tuần hiện tại.
 */
export function buildWeeklyCalendarModel(classesList = [], now = Date.now(), { sessionOverrides = [] } = {}) {
  const nowParts = getVietnamNowParts(now);
  const weekStartIso = addIsoDays(nowParts.isoDate, -(nowParts.isoDay - 1)) || nowParts.isoDate;
  const weekEndIso = addIsoDays(weekStartIso, 6) || nowParts.isoDate;

  const days = [];
  const dayByIso = new Map();
  for (let i = 0; i < 7; i++) {
    const isoDate = addIsoDays(weekStartIso, i) || nowParts.isoDate;
    const parts = parseIsoDateParts(isoDate) || { year: nowParts.yearNum, month: nowParts.monthNum, day: nowParts.dayNum };
    const info = {
      isoDay: i + 1,
      isoDate,
      dayOfMonth: parts.day,
      month: parts.month,
      year: parts.year,
      shortLabel: SHORT_DAY_LABELS[i],
      fullLabel: weekDays[i],
      dateShort: `${String(parts.day).padStart(2, '0')}/${String(parts.month).padStart(2, '0')}`,
      isToday: isoDate === nowParts.isoDate
    };
    days.push(info);
    dayByIso.set(i + 1, info);
  }

  const startDay = days[0];
  const endDay = days[6];
  const monthLabel =
    startDay.year !== endDay.year
      ? `Tháng ${startDay.month}/${startDay.year} – ${endDay.month}/${endDay.year}`
      : startDay.month !== endDay.month
        ? `Tháng ${startDay.month} – ${endDay.month}, ${endDay.year}`
        : `Tháng ${startDay.month}, ${startDay.year}`;
  const weekRangeLabel = `Tuần ${startDay.dateShort} – ${endDay.dateShort}`;

  const sortedClasses = sortClasses(Array.isArray(classesList) ? classesList : []);
  const classMetaMap = new Map();
  const events = [];

  sortedClasses.forEach((klass, idx) => {
    const grade = classGrade(klass.name);
    const displayName = formatClassDisplayName(klass.name);
    const toneIndex = idx % 6;
    const slots = extractClassScheduleSlots(klass);
    classMetaMap.set(klass.id, { klass, displayName, grade, toneIndex, slots });

    for (const slot of slots) {
      const dayMeta = dayByIso.get(slot.day);
      events.push({
        id: `${klass.id}-${slot.day}-${slot.start}-${slot.end}`,
        classId: klass.id,
        className: displayName,
        shortClassName: compactClassLabel(klass.name),
        grade,
        day: slot.day,
        isoDate: dayMeta?.isoDate || weekStartIso,
        start: slot.start,
        end: slot.end,
        startMin: slot.startMin,
        endMin: slot.endMin,
        timeRange: `${slot.start}–${slot.end}`,
        status: resolveWeekEventStatus(slot.day, slot.startMin, slot.endMin, nowParts),
        toneIndex,
        isAdjusted: false,
        sessionNumber: null
      });
    }
  });

  for (const ov of Array.isArray(sessionOverrides) ? sessionOverrides : []) {
    if (!ov?.classId || !classMetaMap.has(ov.classId)) continue;
    const dateParts = parseIsoDateParts(ov.date);
    if (!dateParts || dateParts.iso < weekStartIso || dateParts.iso > weekEndIso) continue;
    const overrideDay = isoDayOfWeek(dateParts.iso);
    if (!overrideDay) continue;

    const meta = classMetaMap.get(ov.classId);
    const fallbackSlot = meta.slots.find(s => s.day === overrideDay) || meta.slots[0] || null;
    const parsedStartMin = parseTimeToMinutes(ov.start);
    const parsedEndMin = parseTimeToMinutes(ov.end);
    const startMin = parsedStartMin !== null ? parsedStartMin : (fallbackSlot?.startMin ?? null);
    const endMin = parsedEndMin !== null ? parsedEndMin : (fallbackSlot?.endMin ?? null);
    if (startMin === null || endMin === null || endMin <= startMin) continue;

    const start = formatHHMM(startMin);
    const end = formatHHMM(endMin);
    const status = resolveWeekEventStatus(overrideDay, startMin, endMin, nowParts);
    const sessionNum = Number.isInteger(Number(ov.sessionNumber)) ? Number(ov.sessionNumber) : null;

    const existingSameDay = events.find(e => e.classId === ov.classId && e.day === overrideDay && !e.isAdjusted);
    if (existingSameDay) {
      existingSameDay.start = start;
      existingSameDay.end = end;
      existingSameDay.startMin = startMin;
      existingSameDay.endMin = endMin;
      existingSameDay.timeRange = `${start}–${end}`;
      existingSameDay.status = status;
      existingSameDay.isAdjusted = true;
      existingSameDay.sessionNumber = sessionNum;
      existingSameDay.id = `${ov.classId}-${overrideDay}-${start}-${end}-adj`;
    } else {
      events.push({
        id: `${ov.classId}-${overrideDay}-${start}-${end}-adj-${sessionNum || events.length}`,
        classId: meta.klass.id,
        className: meta.displayName,
        shortClassName: compactClassLabel(meta.klass.name),
        grade: meta.grade,
        day: overrideDay,
        isoDate: dateParts.iso,
        start,
        end,
        startMin,
        endMin,
        timeRange: `${start}–${end}`,
        status,
        toneIndex: meta.toneIndex,
        isAdjusted: true,
        sessionNumber: sessionNum
      });
    }
  }

  const eventsByDay = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [] };
  if (!events.length) {
    return {
      days,
      monthLabel,
      weekRangeLabel,
      totalEvents: 0,
      adjustedCount: 0,
      hasEvents: false,
      hours: [],
      startHour: 17,
      endHour: 22,
      totalHours: 5,
      totalRows: 20,
      nowIndicator: null,
      eventsByDay
    };
  }

  const minStartMin = Math.min(...events.map(e => e.startMin));
  const maxEndMin = Math.max(...events.map(e => e.endMin));
  const rawStartHour = Math.floor(minStartMin / 60);
  const rawEndHour = Math.ceil(maxEndMin / 60);
  let startHour = rawStartHour > 7 && minStartMin % 60 === 0 && (rawEndHour - rawStartHour) <= 5
    ? Math.max(0, rawStartHour - 1)
    : Math.max(0, rawStartHour);
  if (startHour > 20) startHour = Math.min(startHour, Math.max(0, rawEndHour - 4));
  const endHour = Math.min(24, Math.max(rawEndHour, startHour + 4));
  if (endHour - startHour < 4) startHour = Math.max(0, endHour - 4);
  const totalHours = endHour - startHour;
  const totalRows = totalHours * 4;

  const hours = [];
  for (let h = startHour; h <= endHour; h++) {
    hours.push({
      hour: h,
      label: `${String(h).padStart(2, '0')}:00`,
      isBoundaryEnd: h === endHour
    });
  }

  for (let d = 1; d <= 7; d++) {
    const dayEvents = events.filter(e => e.day === d);
    eventsByDay[d] = layoutDayCalendarEvents(dayEvents, startHour, totalRows);
  }

  let nowIndicator = null;
  if (nowParts.minutesOfDay >= startHour * 60 && nowParts.minutesOfDay < endHour * 60) {
    const row = Math.max(1, Math.min(totalRows, Math.floor((nowParts.minutesOfDay - startHour * 60) / 15) + 1));
    nowIndicator = {
      isoDay: nowParts.isoDay,
      row,
      timeLabel: `${String(nowParts.hour).padStart(2, '0')}:${String(nowParts.minute).padStart(2, '0')}`
    };
  }

  const adjustedCount = events.filter(e => e.isAdjusted).length;
  return {
    days,
    monthLabel,
    weekRangeLabel,
    totalEvents: events.length,
    adjustedCount,
    hasEvents: true,
    hours,
    startHour,
    endHour,
    totalHours,
    totalRows,
    nowIndicator,
    eventsByDay
  };
}

/**
 * Phân loại mức độ khẩn của bài tập theo mốc mở & hạn nộp.
 */
export function describeAssignmentUrgency(assignment = {}, now = Date.now()) {
  const ts = Number.isFinite(Number(now)) ? Number(now) : Date.now();
  const opensAt = Number(assignment?.opens_at || 0);
  const closesAt = Number(assignment?.closes_at || 0);

  if (opensAt > ts) {
    return {
      tone: 'upcoming',
      badgeText: 'Sắp mở',
      detailText: 'Chưa đến giờ mở bài tập',
      isUrgent: false
    };
  }

  if (!closesAt) {
    return {
      tone: 'open',
      badgeText: 'Đang mở',
      detailText: 'Đang trong thời gian làm bài',
      isUrgent: false
    };
  }

  const diffMs = closesAt - ts;
  if (diffMs <= 0) {
    return {
      tone: 'urgent',
      badgeText: 'Đã hết hạn',
      detailText: 'Đã qua hạn hoàn thành',
      isUrgent: true
    };
  }

  if (diffMs <= 24 * 3600 * 1000) {
    const hrs = Math.floor(diffMs / 3600000);
    return {
      tone: 'urgent',
      badgeText: 'Hạn hôm nay',
      detailText: hrs >= 1 ? `Còn khoảng ${hrs} giờ` : 'Còn dưới 1 giờ',
      isUrgent: true
    };
  }

  if (diffMs <= 72 * 3600 * 1000) {
    const daysLeft = Math.max(2, Math.ceil(diffMs / (24 * 3600 * 1000)));
    return {
      tone: 'soon',
      badgeText: `Còn ${daysLeft} ngày`,
      detailText: `Đến hạn trong ${daysLeft} ngày tới`,
      isUrgent: true
    };
  }

  return {
    tone: 'open',
    badgeText: 'Đang mở',
    detailText: 'Còn thời gian làm bài',
    isUrgent: false
  };
}

/**
 * Lọc danh sách lớp trên Tổng quan theo cấp học ('all' | 'thcs' | 'thpt').
 */
export function filterOverviewClasses(classesList = [], levelFilter = 'all') {
  const sorted = sortClasses(Array.isArray(classesList) ? classesList : []);
  if (levelFilter === 'thcs') {
    return sorted.filter(c => {
      const g = classGrade(c.name);
      return g >= 6 && g <= 9;
    });
  }
  if (levelFilter === 'thpt') {
    return sorted.filter(c => {
      const g = classGrade(c.name);
      return g >= 10 && g <= 12;
    });
  }
  return sorted;
}

/**
 * Chuẩn hóa nhãn và sắc độ trạng thái điểm danh.
 */
export function formatAttendanceStatusMeta(status) {
  switch (String(status || '').trim()) {
    case 'present':
      return { label: 'Có mặt', tone: 'present' };
    case 'late':
      return { label: 'Đi muộn', tone: 'late' };
    case 'excused':
      return { label: 'Vắng có phép', tone: 'excused' };
    case 'absent':
      return { label: 'Vắng không phép', tone: 'absent' };
    default:
      return { label: 'Chưa ghi nhận', tone: 'neutral' };
  }
}

/**
 * Chuyển ngày ISO 'YYYY-MM-DD' sang 'DD/MM/YYYY'.
 */
export function formatVnIsoDate(dateStr) {
  const m = /^\s*(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr || ''));
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return String(dateStr || '').trim();
}

/**
 * Định dạng thời gian tương đối bằng tiếng Việt (theo giờ Việt Nam).
 */
export function formatRelativeTimeVi(ts, now = Date.now()) {
  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum) || tsNum <= 0) return '';
  const nowNum = Number.isFinite(Number(now)) ? Number(now) : Date.now();
  const diff = Math.max(0, nowNum - tsNum);
  if (diff < 2 * 60_000) return 'Vừa xong';
  if (diff < 60 * 60_000) return `${Math.max(1, Math.floor(diff / 60_000))} phút trước`;
  if (diff < 24 * 3_600_000) return `${Math.max(1, Math.floor(diff / 3_600_000))} giờ trước`;
  if (diff < 48 * 3_600_000) return 'Hôm qua';
  if (diff < 7 * 86_400_000) return `${Math.max(2, Math.floor(diff / 86_400_000))} ngày trước`;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      day: '2-digit',
      month: '2-digit'
    }).formatToParts(new Date(tsNum));
    const map = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }
    return `${map.day || '01'}/${map.month || '01'}`;
  } catch {
    return '';
  }
}

function formatViDecimal(value) {
  const rounded = Math.round(Number(value) * 10) / 10;
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toFixed(1).replace('.', ',');
}

/**
 * Định dạng điểm số (hỗ trợ cả thang nguyên bản hoặc quy đổi thang 10).
 */
export function formatScore10(score, maxScore, { normalized = false } = {}) {
  const s = Number(score);
  const m = Number(maxScore);
  if (!Number.isFinite(s) || !Number.isFinite(m) || m <= 0) return '';
  if (normalized) {
    return `${formatViDecimal((s / m) * 10)}/10`;
  }
  return `${formatViDecimal(s)}/${formatViDecimal(m)}`;
}

/**
 * Nhãn trạng thái bài nộp của học sinh / con trên Dashboard.
 */
export function describeSubmissionStatusMeta(entry, { isParent = false } = {}) {
  const st = typeof entry === 'string' ? entry : entry?.status;
  if (st === 'graded') {
    return { tone: 'graded', label: 'GV đã nhận xét' };
  }
  if (st === 'submitted') {
    return { tone: 'submitted', label: isParent ? 'Con đã nộp' : 'Đã nộp · Chờ nhận xét' };
  }
  return { tone: 'missing', label: isParent ? 'Con chưa nộp' : 'Chưa nộp' };
}
