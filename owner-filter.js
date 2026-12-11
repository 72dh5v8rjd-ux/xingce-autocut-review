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
  return `<div class="mac-owner-controls">
    <div class="mac-owner-picker">
      <select class="select" aria-label="筛选类型" data-mac-owner-kind="${section}">
        ${Object.entries(macOwnerLabels).map(([kind, name]) => `<option value="${kind}" ${filter.kind === kind ? "selected" : ""}>${name}</option>`).join("")}
      </select>
      <button type="button" class="button ghost mac-owner-trigger" id="macOwnerTrigger-${section}"
        data-mac-owner-trigger="${section}" aria-haspopup="dialog" aria-controls="macOwnerPopover"
        aria-expanded="${macOwnerOpen === section}">${escapeHtml(label)}
        <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m5 8 5 5 5-5"/></svg>
      </button>
    </div>
    <label class="mac-owner-mine"><input type="checkbox" data-mac-owner-mine="${section}" ${filter.mine ? "checked" : ""}>仅看我的</label>
  </div>`;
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
  const filter = macOwnerFilters[macOwnerOpen];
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

function positionMacOwnerPopover() {
  if (!macOwnerOpen || !macOwnerPopover.matches(":popover-open")) return;
  const trigger = document.getElementById("macOwnerTrigger-" + macOwnerOpen);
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
  if (macOwnerOpen === trigger.dataset.macOwnerTrigger) {
    macOwnerPopover.hidePopover();
    return;
  }
  macOwnerOpen = trigger.dataset.macOwnerTrigger;
  const label = macOwnerFilters[macOwnerOpen].kind === "team" ? "搜索团队" : "搜索成员";
  macOwnerPopover.innerHTML = `<input type="search" class="input" aria-label="${label}" placeholder="${label}" autocomplete="off">
    <div class="mac-owner-options"></div>`;
  renderMacOwnerOptions();
  macOwnerPopover.showPopover({ source: trigger });
  trigger.setAttribute("aria-expanded", "true");
  positionMacOwnerPopover();
  macOwnerPopover.querySelector("input").focus({ preventScroll: true });
});

macOwnerPopover.addEventListener("beforetoggle", event => {
  if (event.newState !== "closed" || !macOwnerOpen) return;
  document.getElementById("macOwnerTrigger-" + macOwnerOpen)?.setAttribute("aria-expanded", "false");
  macOwnerOpen = null;
});

macOwnerPopover.addEventListener("keydown", event => {
  if (event.key !== "Escape" || !macOwnerOpen) return;
  event.preventDefault();
  const section = macOwnerOpen;
  macOwnerPopover.hidePopover();
  document.getElementById("macOwnerTrigger-" + section)?.focus({ preventScroll: true });
});

macOwnerPopover.addEventListener("input", () => {
  renderMacOwnerOptions();
  positionMacOwnerPopover();
});

macOwnerPopover.addEventListener("click", event => {
  const option = event.target.closest("[data-mac-owner-value]");
  if (!option || !macOwnerOpen) return;
  const section = macOwnerOpen;
  const filter = macOwnerFilters[section];
  filter.value = option.dataset.macOwnerValue;
  if (filter.value) filter.mine = false;
  macOwnerPopover.hidePopover();
  refreshMacOwnerFilter(section);
  document.getElementById("macOwnerTrigger-" + section)?.focus({ preventScroll: true });
});

document.addEventListener("change", event => {
  const { macOwnerMine, macOwnerKind } = event.target.dataset;
  const section = macOwnerMine || macOwnerKind;
  if (!section) return;
  const filter = macOwnerFilters[section];
  if (macOwnerKind) {
    filter.kind = event.target.value;
    filter.value = "";
  } else {
    filter.mine = event.target.checked;
    if (filter.mine) filter.value = "";
  }
  refreshMacOwnerFilter(section);
});

window.addEventListener("resize", positionMacOwnerPopover);
window.addEventListener("scroll", positionMacOwnerPopover, { passive: true });
