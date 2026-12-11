const macOwnerFilters = { queue: {}, push: {} };
const macOwnerLabels = { publisher: "发布者", team: "团队" };

function resetMacOwnerFilter(section) {
  macOwnerFilters[section] = { mine: true, kind: "publisher", value: "", options: [] };
}
resetMacOwnerFilter("queue");
resetMacOwnerFilter("push");

function macMatchesOwner(section, record) {
  const { mine, kind, value } = macOwnerFilters[section];
  return (!mine || record.is_mine === true) && (!value || String(record[kind]?.id) === value);
}

function renderMacOwnerFilter(section, records) {
  const filter = macOwnerFilters[section];
  const options = new Map();
  for (const record of records) {
    const owner = record[filter.kind];
    if (owner?.id != null && owner.name) options.set(String(owner.id), owner.name);
  }
  filter.options = [...options].sort((a, b) => a[1].localeCompare(b[1], "zh-CN"));
  const label = options.get(filter.value) || (filter.kind === "team" ? "选择团队" : "选择成员");
  const chevron = '<svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m5 8 5 5 5-5"/></svg>';
  const trigger = (part, name, accessibleLabel) => `<button type="button" class="mac-owner-trigger"
    id="macOwnerTrigger-${section}-${part}" data-mac-owner-trigger="${section}" data-owner-part="${part}"
    aria-haspopup="dialog" aria-controls="macOwnerPopover" aria-expanded="${macOwnerOpen?.section === section && macOwnerOpen.part === part}"
    aria-label="${escapeAttr(accessibleLabel)}"><span>${escapeHtml(name)}</span>${chevron}</button>`;
  return `<div class="mac-owner-picker">
    ${trigger("kind", macOwnerLabels[filter.kind], "筛选类型，" + macOwnerLabels[filter.kind])}
    ${trigger("value", label, label)}
  </div>`;
}

function renderMacOwnerMine(section) {
  return `<label class="mac-owner-mine"><input type="checkbox" data-mac-owner-mine="${section}" ${macOwnerFilters[section].mine ? "checked" : ""}>仅看我的</label>`;
}

function refreshMacOwnerFilter(section) {
  if (section === "queue") void renderMacQueue(false, true);
  else renderMacPushList();
}

const macOwnerPopover = document.createElement("div");
macOwnerPopover.id = "macOwnerPopover";
macOwnerPopover.setAttribute("popover", "auto");
macOwnerPopover.setAttribute("role", "dialog");
macOwnerPopover.setAttribute("aria-label", "搜索筛选选项");
document.body.append(macOwnerPopover);
let macOwnerOpen = null;

function renderMacOwnerOptions() {
  const filter = macOwnerFilters[macOwnerOpen.section];
  const query = macOwnerPopover.querySelector("input").value.trim().normalize("NFKC").toLowerCase();
  const matches = filter.options.filter(([, name]) => name.normalize("NFKC").toLowerCase().includes(query));
  const all = filter.kind === "team" ? "全部团队" : "全部成员";
  const items = query ? matches : [["", all], ...matches];
  const options = macOwnerPopover.querySelector(".mac-owner-options");
  options.innerHTML = items.map(([id, name]) =>
    `<button type="button" class="solo-catalog-option" data-mac-owner-value="${escapeAttr(id)}"
      aria-pressed="${id === filter.value}">${escapeHtml(name)}</button>`).join("") ||
    '<p class="mac-owner-empty" role="status">没有匹配结果</p>';
  if (!query && filter.kind === "team" && !filter.options.length) {
    options.insertAdjacentHTML("beforeend", '<p class="mac-owner-empty" role="status">暂无团队数据</p>');
  }
}

function macOwnerAnchor() {
  return document.getElementById(`macOwnerTrigger-${macOwnerOpen.section}-${macOwnerOpen.part}`);
}

function positionMacOwnerPopover() {
  if (!macOwnerOpen || !macOwnerPopover.matches(":popover-open")) return;
  const trigger = macOwnerAnchor();
  if (!trigger) {
    macOwnerPopover.hidePopover();
    return;
  }
  const bounds = trigger.getBoundingClientRect();
  macOwnerPopover.style.left = Math.max(12, Math.min(bounds.left, innerWidth - macOwnerPopover.offsetWidth - 12)) + "px";
  macOwnerPopover.style.top = Math.max(12, Math.min(bounds.bottom + 8, innerHeight - macOwnerPopover.offsetHeight - 12)) + "px";
}

document.addEventListener("click", event => {
  const trigger = event.target.closest("[data-mac-owner-trigger]");
  if (!trigger) return;
  const { macOwnerTrigger: section, ownerPart: part } = trigger.dataset;
  if (macOwnerOpen?.section === section && macOwnerOpen.part === part) {
    macOwnerPopover.hidePopover();
    return;
  }
  if (macOwnerPopover.matches(":popover-open")) macOwnerPopover.hidePopover();
  macOwnerOpen = { section, part };
  const filter = macOwnerFilters[section];
  const label = filter.kind === "team" ? "搜索团队" : "搜索成员";
  macOwnerPopover.dataset.part = part;
  macOwnerPopover.setAttribute("aria-label", part === "kind" ? "筛选类型" : "搜索筛选选项");
  if (part === "kind") {
    macOwnerPopover.innerHTML = Object.entries(macOwnerLabels).map(([kind, text]) =>
      `<button type="button" class="solo-catalog-option" data-mac-owner-choice="${kind}"
        aria-pressed="${filter.kind === kind}">${text}</button>`).join("");
  } else {
    macOwnerPopover.innerHTML = `<div class="mac-owner-search">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 4 4"/></svg>
      <input type="search" class="input" aria-label="${label}" placeholder="${label}" autocomplete="off">
      </div><div class="mac-owner-options"></div>`;
    renderMacOwnerOptions();
  }
  macOwnerPopover.showPopover({ source: trigger });
  trigger.setAttribute("aria-expanded", "true");
  positionMacOwnerPopover();
  macOwnerPopover.querySelector(part === "kind" ? 'button[aria-pressed="true"]' : "input")?.focus({ preventScroll: true });
});

macOwnerPopover.addEventListener("beforetoggle", event => {
  if (event.newState !== "closed" || !macOwnerOpen) return;
  macOwnerAnchor()?.setAttribute("aria-expanded", "false");
  macOwnerOpen = null;
});

macOwnerPopover.addEventListener("keydown", event => {
  if (event.key !== "Escape" || !macOwnerOpen) return;
  event.preventDefault();
  const anchor = macOwnerAnchor();
  macOwnerPopover.hidePopover();
  anchor?.focus({ preventScroll: true });
});

macOwnerPopover.addEventListener("input", () => {
  renderMacOwnerOptions();
  positionMacOwnerPopover();
});

macOwnerPopover.addEventListener("click", event => {
  const option = event.target.closest("[data-mac-owner-value], [data-mac-owner-choice]");
  if (!option || !macOwnerOpen) return;
  const { section, part } = macOwnerOpen;
  const filter = macOwnerFilters[section];
  if (part === "kind") {
    if (filter.kind !== option.dataset.macOwnerChoice) filter.value = "";
    filter.kind = option.dataset.macOwnerChoice;
  } else {
    filter.value = option.dataset.macOwnerValue;
    if (filter.value) filter.mine = false;
  }
  macOwnerPopover.hidePopover();
  refreshMacOwnerFilter(section);
  document.getElementById(`macOwnerTrigger-${section}-${part}`)?.focus({ preventScroll: true });
});

document.addEventListener("change", event => {
  const section = event.target.dataset.macOwnerMine;
  if (!section) return;
  const filter = macOwnerFilters[section];
  filter.mine = event.target.checked;
  if (filter.mine) filter.value = "";
  refreshMacOwnerFilter(section);
});

window.addEventListener("resize", positionMacOwnerPopover);
window.addEventListener("scroll", positionMacOwnerPopover, { passive: true });
