const macDateRanges = { queue: null, push: null };
const macDatePresets = [["今天", 0, 0], ["昨天", -1, -1], ["近7天", -6, 0], ["近15天", -14, 0], ["近30天", -29, 0]];
const macDateFormatter = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
});
const macMonthFormatter = new Intl.DateTimeFormat("zh-CN", { timeZone: "UTC", year: "numeric", month: "long" });
const macCalendarIcon = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4m8-4v4M3 10h18"/></svg>';
let macOpenDates = null;

function macDateKey(value) {
  if (value == null || value === "") return "";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? macDateFormatter.format(date) : "";
}

function macMatchesDateRange(section, createdAt) {
  const range = macDateRanges[section];
  if (!range) return true;
  const date = macDateKey(createdAt);
  return date >= range.start && date <= range.end;
}

function macDateFilter(section) {
  const range = macDateRanges[section];
  const show = value => value.replaceAll("-", "/");
  const label = range ? show(range.start) + " 至 " + show(range.end) : "开始日期 至 结束日期";
  return '<button type="button" class="button ghost mac-date-trigger' + (range ? ' is-filtered' : '') +
    '" id="macDateTrigger-' + section + '" data-mac-date-trigger="' + section +
    '" aria-haspopup="dialog" aria-controls="macDatePopover" aria-expanded="' +
    (macOpenDates?.section === section) + '" aria-label="日期筛选，' + label + '">' +
    macCalendarIcon + '<span>' + label + '</span></button>';
}

function macOffsetDate(key, days = 0, months = 0) {
  const date = new Date(key + "T00:00:00Z");
  if (months) date.setUTCMonth(date.getUTCMonth() + months);
  if (days) date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const macDatePopover = document.createElement("div");
macDatePopover.id = "macDatePopover";
macDatePopover.setAttribute("popover", "auto");
macDatePopover.setAttribute("role", "dialog");
macDatePopover.setAttribute("aria-label", "选择日期范围");
document.body.append(macDatePopover);

function renderMacDateMonth(month, today, range, anchor, secondary = false) {
  const first = new Date(month + "T00:00:00Z");
  const offset = (first.getUTCDay() + 6) % 7;
  const days = Array.from({ length: 42 }, (_, index) => {
    const date = macOffsetDate(month, index - offset);
    const inMonth = date.slice(0, 7) === month.slice(0, 7);
    if (!inMonth) return '<span class="mac-date-overflow">' + Number(date.slice(-2)) + '</span>';
    const endpoint = anchor ? date === anchor : date === range?.start || date === range?.end;
    const between = !anchor && range && date > range.start && date < range.end;
    return '<button type="button" data-mac-date-day="' + date + '" aria-label="' + date +
      '" aria-pressed="' + endpoint + '"' + (date === today ? ' aria-current="date"' : '') +
      (date > today ? ' disabled' : '') + (between ? ' class="in-range"' : '') + '>' +
      Number(date.slice(-2)) + '</button>';
  }).join("");
  return '<section class="mac-date-month' + (secondary ? ' is-secondary' : '') + '"><h3>' +
    macMonthFormatter.format(first) + '</h3><div class="mac-date-calendar">' +
    [..."一二三四五六日"].map(day => '<span class="mac-date-weekday">' + day + '</span>').join("") + days + '</div></section>';
}

function renderMacDatePopover() {
  const { section, month, today, anchor } = macOpenDates;
  const range = macDateRanges[section];
  const currentMonth = today.slice(0, 7) + "-01";
  const nav = (months, label) => {
    const direction = months < 0 ? -1 : 1;
    const path = direction < 0
      ? (Math.abs(months) === 12 ? "m13 5-7 7 7 7m7-14-7 7 7 7" : "m15 5-7 7 7 7")
      : (Math.abs(months) === 12 ? "m4 5 7 7-7 7m7-14 7 7-7 7" : "m9 5 7 7-7 7");
    return '<button type="button" class="icon-button" data-mac-date-month="' + months + '" aria-label="' + label +
      '"' + (months > 0 && month >= currentMonth ? ' disabled' : '') +
      '><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="' +
      path + '"/></svg></button>';
  };
  macDatePopover.innerHTML = '<div class="mac-date-popover-body"><div class="mac-date-presets" aria-label="快捷日期">' +
    macDatePresets.map(([label, from, to], index) => '<button type="button" class="button ghost" data-mac-date-preset="' +
      index + '" aria-pressed="' + (range?.start === macOffsetDate(today, from) && range?.end === macOffsetDate(today, to)) +
      '">' + label + '</button>').join("") + '</div><div class="mac-date-months">' +
    '<div class="mac-date-navigation">' + '<div>' + nav(-12, "上一年") + nav(-1, "上个月") + '</div><div>' + nav(1, "下个月") + nav(12, "下一年") + '</div>' + '</div>' +
    renderMacDateMonth(month, today, range, anchor) +
    renderMacDateMonth(macOffsetDate(month, 0, 1), today, range, anchor, true) + '</div></div>' +
    '<div class="mac-date-footer"><span role="status">' + (anchor ? '已选 ' + anchor.replaceAll("-", "/") + '，请选择结束日期' : '可选择开始和结束日期') +
    '</span><button type="button" class="button ghost" data-mac-date-clear>清除日期</button></div>';
}

function positionMacDatePopover() {
  if (!macOpenDates || !macDatePopover.matches(":popover-open")) return;
  const trigger = document.getElementById("macDateTrigger-" + macOpenDates.section);
  if (!trigger) {
    macDatePopover.hidePopover();
    return;
  }
  const bounds = trigger.getBoundingClientRect();
  const top = bounds.bottom + 8;
  macDatePopover.style.left = Math.max(12, Math.min(bounds.left, window.innerWidth - macDatePopover.offsetWidth - 12)) + "px";
  macDatePopover.style.top = Math.max(12, Math.min(top, window.innerHeight - macDatePopover.offsetHeight - 12)) + "px";
}

function applyMacDateRange(range) {
  const { section } = macOpenDates;
  macDateRanges[section] = range;
  macDatePopover.hidePopover();
  macOpenDates = null;
  if (section === "queue") void renderMacQueue(false, true);
  else renderMacPushList();
  document.getElementById("macDateTrigger-" + section)?.focus({ preventScroll: true });
}

document.addEventListener("click", event => {
  const trigger = event.target.closest("[data-mac-date-trigger]");
  if (!trigger) return;
  const section = trigger.dataset.macDateTrigger;
  if (macOpenDates?.section === section && macDatePopover.matches(":popover-open")) {
    macDatePopover.hidePopover();
    return;
  }
  const today = macDateKey(Date.now());
  macOpenDates = { section, today, month: (macDateRanges[section]?.start || today).slice(0, 7) + "-01", anchor: null };
  renderMacDatePopover();
  macDatePopover.showPopover({ source: trigger });
  trigger.setAttribute("aria-expanded", "true");
  positionMacDatePopover();
  (macDatePopover.querySelector('[aria-current="date"]:not(:disabled)') ||
    macDatePopover.querySelector("[data-mac-date-day]:not(:disabled)"))?.focus({ preventScroll: true });
});

macDatePopover.addEventListener("beforetoggle", event => {
  if (event.newState !== "closed" || !macOpenDates) return;
  document.getElementById("macDateTrigger-" + macOpenDates.section)?.setAttribute("aria-expanded", "false");
  macOpenDates = null;
});

macDatePopover.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button || !macOpenDates) return;
  const { today, anchor, month } = macOpenDates;
  if (button.hasAttribute("data-mac-date-clear")) return applyMacDateRange(null);
  if (button.dataset.macDatePreset !== undefined) {
    const [, from, to] = macDatePresets[Number(button.dataset.macDatePreset)];
    return applyMacDateRange({ start: macOffsetDate(today, from), end: macOffsetDate(today, to) });
  }
  if (button.dataset.macDateMonth) {
    const nextMonth = macOffsetDate(month, 0, Number(button.dataset.macDateMonth));
    const currentMonth = today.slice(0, 7) + "-01";
    macOpenDates.month = nextMonth > currentMonth ? currentMonth : nextMonth;
    renderMacDatePopover();
    (macDatePopover.querySelector('[data-mac-date-month="' + button.dataset.macDateMonth + '"]:not(:disabled)') ||
      macDatePopover.querySelector("[data-mac-date-day]:not(:disabled)"))?.focus({ preventScroll: true });
  }
  const date = button.dataset.macDateDay;
  if (!date || date > today) return;
  if (anchor) {
    const [start, end] = [anchor, date].sort();
    return applyMacDateRange({ start, end });
  }
  macOpenDates.anchor = date;
  renderMacDatePopover();
  macDatePopover.querySelector('[data-mac-date-day="' + date + '"]')?.focus({ preventScroll: true });
});

window.addEventListener("resize", positionMacDatePopover);
window.addEventListener("scroll", positionMacDatePopover, { passive: true });
