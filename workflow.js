(function attachAutoCutWorkflow(root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.AutoCutWorkflow = api;
}(typeof globalThis !== "undefined" ? globalThis : this, function createAutoCutWorkflow() {
  function normalizeMaterialPath(value) {
    const source = String(value || "");
    if (source.startsWith("/") && !source.startsWith("//")) {
      const parts = [];
      for (const part of source.split("/")) {
        if (part === "..") parts.pop();
        else if (part && part !== ".") parts.push(part);
      }
      return "/" + parts.join("/").normalize("NFC");
    }
    const path = source.trim().replace(/\//g, "\\").toLowerCase();
    const prefix = path.match(/^(?:[a-z]:\\|\\\\[^\\]+\\[^\\]+\\?|\\)/)?.[0] || "";
    const parts = [];
    for (const part of path.slice(prefix.length).split(/\\+/)) {
      if (!part || part === ".") continue;
      if (part === ".." && parts.length && parts[parts.length - 1] !== "..") parts.pop();
      else if (part !== ".." || !prefix) parts.push(part);
    }
    return prefix.replace(/\\+$/, "") + (prefix && parts.length ? "\\" : "") + parts.join("\\");
  }

  function combinationKey(row, preset) {
    const segments = ["b_first", "ab_unique_tail_random"].includes(preset) ? ["a", "b"] : sourceKeys;
    return JSON.stringify(segments.map(segment => normalizeMaterialPath(row?.[`${segment}_path`])));
  }

  function analyzeDuplicates(rows, preset) {
    const firstByKey = new Map();
    const duplicates = [];
    const byIndex = new Map();
    (rows || []).forEach((row, index) => {
      const key = combinationKey(row, preset);
      if (firstByKey.has(key)) {
        const duplicate = { index, firstIndex: firstByKey.get(key) };
        duplicates.push(duplicate);
        byIndex.set(index, duplicate);
      } else firstByKey.set(key, index);
    });
    return { totalCount: (rows || []).length, uniqueCount: firstByKey.size, duplicateCount: duplicates.length, duplicates, byIndex };
  }

  function seededShuffle(items, seedText) {
    let seed = 2166136261;
    for (const character of String(seedText || "")) {
      seed ^= character.charCodeAt(0);
      seed = Math.imul(seed, 16777619);
    }
    const shuffled = [...items];
    for (let index = shuffled.length - 1; index > 0; index -= 1) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      const swapIndex = Math.abs(seed) % (index + 1);
      [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
    }
    return shuffled;
  }

  function seededRepeatingChoices(items, count, seedText) {
    if (!items.length || count <= 0) return Array(Math.max(0, count)).fill(null);
    const choices = Array.from({ length: count }, (_, index) => items[index % items.length]);
    return seededShuffle(choices, seedText);
  }

  function buildCombinations({ aItems, bItems, cItems, dItems, preset, seed, sourceItems, limit, fixedGroups, firstBatchCount }) {
    if (sourceItems) return buildSourceCombinations({sourceItems, preset, seed, limit, fixedGroups, firstBatchCount});
    if (preset === "custom_fixed" || preset === "full_coverage") return buildSourceCombinations({
      sourceItems: [aItems || [], bItems || [], cItems?.length ? cItems : [null], dItems?.length ? dItems : [null]],
      preset, seed, limit, fixedGroups, firstBatchCount,
    });
    const uniqueItems = items => {
      const seen = new Set();
      return (items || []).filter(item => {
        const path = item?.file_path || item?.path;
        if (!path) return true;
        const key = normalizeMaterialPath(path);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    };
    const a = uniqueItems(aItems);
    const b = uniqueItems(bItems);
    const c = cItems?.length ? uniqueItems(cItems) : [null];
    const d = dItems?.length ? uniqueItems(dItems) : [null];
    const combinations = [];

    if (preset === "b_first") {
      for (let aIndex = 0; aIndex < a.length; aIndex += 1) {
        const cChoices = seededRepeatingChoices(c, b.length, `${seed}|b-mode|a${aIndex}|c`);
        const dChoices = seededRepeatingChoices(d, b.length, `${seed}|b-mode|a${aIndex}|d`);
        b.forEach((bItem, index) => combinations.push({
          a: a[aIndex], b: bItem, c: cChoices[index], d: dChoices[index],
        }));
      }
      return combinations;
    }

    if (preset === "ab_unique_tail_random") {
      const pairs = [];
      for (const aItem of a) for (const bItem of b) pairs.push({ a: aItem, b: bItem });
      const cChoices = seededRepeatingChoices(c, pairs.length, `${seed}|ab-mode|c`);
      const dChoices = seededRepeatingChoices(d, pairs.length, `${seed}|ab-mode|d`);
      return pairs.map((pair, index) => ({ ...pair, c: cChoices[index], d: dChoices[index] }));
    }

    for (let aIndex = 0; aIndex < a.length; aIndex += 1) {
      const tail = [];
      for (const bItem of b) {
        for (const cItem of c) {
          for (const dItem of d) tail.push({ b: bItem, c: cItem, d: dItem });
        }
      }
      const orderedTail = preset === "a_first"
        ? seededShuffle(tail, `${seed}|a-mode|a${aIndex}`)
        : tail;
      for (const item of orderedTail) combinations.push({ a: a[aIndex], ...item });
    }
    return preset === "random" ? seededShuffle(combinations, `${seed}|random`) : combinations;
  }


  const sourceKeys = [..."abcdefghijklmnopqrstuvwxyz"];
  function fixedGroupIndices(fixedGroups, count) {
    const selected = new Set(Array.isArray(fixedGroups) ? fixedGroups : []);
    return Array.from({length: count}, (_, index) => index).filter(index => selected.has(index));
  }
  function sourcePools(sourceItems) {
    return sourceItems.map(items => {
      const seen = new Set();
      return (items || []).filter(item => {
        const path = item?.file_path || item?.path;
        if (!path) return true;
        const key = normalizeMaterialPath(path);
        if (seen.has(key)) return false;
        seen.add(key); return true;
      });
    });
  }
  function customFixedShape(pools, fixedGroups) {
    const fixed = fixedGroupIndices(fixedGroups, pools.length);
    const headGroup = fixed[0];
    const variable = pools.map((_, index) => index).filter(group => group !== headGroup);
    const heads = headGroup === undefined ? 1 : pools[headGroup].length;
    const tailCount = variable.reduce((count, group) => Math.min(Number.MAX_SAFE_INTEGER, count * pools[group].length), 1);
    const unfixed = pools.map((_, index) => index).filter(group => !fixed.includes(group));
    const maximum = unfixed.length ? Math.max(...unfixed.map(group => pools[group].length)) : 1;
    return {fixed, headGroup, variable, heads, tailCount, theoretical: Math.min(Number.MAX_SAFE_INTEGER, heads * maximum), capacity: Math.min(Number.MAX_SAFE_INTEGER, heads * tailCount)};
  }
  function combinationCapacity(sourceItems, preset, fixedGroups) {
    if (preset === "custom_fixed") return customFixedShape(sourcePools(sourceItems), fixedGroups).capacity;
    return combinationCount(sourceItems, preset);
  }
  function combinationCount(sourceItems, preset, fixedGroups) {
    const pools = sourcePools(sourceItems);
    if (preset === "custom_fixed") return customFixedShape(pools, fixedGroups).theoretical;
    const relevant = ["b_first", "ab_unique_tail_random"].includes(preset) ? pools.slice(0, 2) : pools;
    return relevant.reduce((count, pool) => Math.min(Number.MAX_SAFE_INTEGER, count * pool.length), 1);
  }
  function permutationIndex(index, count, seed) {
    if (count <= 1) return 0;
    let hash = 2166136261;
    for (const c of String(seed)) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619) >>> 0;
    const gcd = (a,b) => b ? gcd(b,a % b) : a;
    let step = (hash % Math.min(count, 2147483647)) || 1;
    while (gcd(step, count) !== 1) step += 1;
    return Number((BigInt(index) * BigInt(step) + BigInt(hash)) % BigInt(count));
  }
  // Rebalance existing edited rows without regenerating any material content.
  function balanceFixedRows(rows, {sourceItems, fixedGroups, count}) {
    const fixed = fixedGroupIndices(fixedGroups, sourceItems.length).slice(0, 1);
    const buckets = new Map();
    rows.forEach(row => {
      const key = JSON.stringify(fixed.map(group => normalizeMaterialPath(row[sourceKeys[group] + '_path'])));
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(row);
    });
    const order = new Map((sourceItems[fixed[0]] || []).map((item, index) => [normalizeMaterialPath(item?.file_path || item?.path), index]));
    const groups = [...buckets.values()].sort((a, b) => (order.get(normalizeMaterialPath(a[0][sourceKeys[fixed[0]] + '_path'])) ?? rows.length) - (order.get(normalizeMaterialPath(b[0][sourceKeys[fixed[0]] + '_path'])) ?? rows.length));
    const quotas = groups.map(() => 0);
    let remaining = Math.min(rows.length, Math.max(0, Math.floor(Number(count) || 0)));
    let available = groups.map((_, index) => index);
    while (remaining && available.length) {
      const next = [];
      for (const index of available) {
        if (remaining && quotas[index] < groups[index].length) { quotas[index] += 1; remaining -= 1; }
        if (quotas[index] < groups[index].length) next.push(index);
      }
      available = next;
    }
    const selected = groups.flatMap((group, index) => group.slice(0, quotas[index]));
    const selectedSet = new Set(selected);
    return [...selected, ...rows.filter(row => !selectedSet.has(row))];
  }
  function buildSourceCombinations({sourceItems, preset, seed, limit, fixedGroups, firstBatchCount}) {
    const pools = sourcePools(sourceItems);
    const total = combinationCapacity(pools, preset, fixedGroups);
    if (preset === "custom_fixed") {
      const shape = customFixedShape(pools, fixedGroups);
      const requested = limit == null ? shape.theoretical : Math.max(0, Math.floor(limit));
      if (requested > total) throw new Error(`当前所选素材最多有 ${total} 条不重复组合，无法生成 ${requested} 条，请减少数量或增加素材。`);
      if (requested > 100000) throw new Error("组合数量较多，请选择自定义目标数量（最多 100000 条）后继续。");
      const rows = [];
      // Balance only the first fixed group. Other fixed groups draw from their
      // complete selected pools; being fixed protects them during later repair.
      const headLimit = Math.min(shape.heads, requested);
      const headIndices = shape.heads > requested
        ? seededShuffle(Array.from({length: shape.heads}, (_, i) => i), seed + '|head-subset').slice(0, headLimit).sort((a,b) => a-b)
        : Array.from({length: headLimit}, (_, i) => i);
      const used = new Map(), chosen = new Map(), fallback = new Map();
      const variablePools = new Map(shape.variable.map(group => [group, seededShuffle(pools[group], seed + '|fixed-material|' + group)]));
      const coverageCycles = new Map();
      const first = Math.max(0, Math.min(requested, Math.floor(Number(firstBatchCount) || requested)));
      let nextHead = 0, ordinal = 0;
      for (const count of [first, requested - first]) {
        if (!count) continue;
        const quotas = new Map();
        let remaining = count;
        while (remaining) {
          const head = headIndices[nextHead];nextHead = (nextHead + 1) % headLimit;
          if ((used.get(head) || 0) + (quotas.get(head) || 0) < shape.tailCount) { quotas.set(head, (quotas.get(head) || 0) + 1); remaining -= 1; }
        }
        for (const head of headIndices) {
          for (let offset = 0; offset < (quotas.get(head) || 0); offset += 1) {
            const row = {};
            if (shape.headGroup !== undefined) row[sourceKeys[shape.headGroup]] = pools[shape.headGroup][head];
            let indices = shape.variable.map(group => {
              const length = pools[group].length, cycle = Math.floor(ordinal / length);
              if (!cycle) return ordinal % length;
              let cached = coverageCycles.get(group);
              if (cached?.cycle !== cycle) {
                cached = {cycle, order: seededShuffle(Array.from({length}, (_, i) => i), seed + '|coverage-cycle|' + group + '|' + cycle)};
                coverageCycles.set(group, cached);
              }
              return cached.order[ordinal % length];
            });
            const seen = chosen.get(head) || new Set();chosen.set(head, seen);
            // The first cycle covers every pool, even for unequal lengths. Once
            // a cycle repeats for this head, lazily visit unused Cartesian slots.
            if (seen.has(indices.join('|'))) {
              let position;
              do {
                const candidate = fallback.get(head) || 0;fallback.set(head, candidate + 1);
                position = permutationIndex(candidate, shape.tailCount, seed + '|fixed-batch|' + head);
                indices = Array(shape.variable.length);
                for (let index = shape.variable.length - 1; index >= 0; index -= 1) {
                  const group = shape.variable[index];indices[index] = position % pools[group].length;position = Math.floor(position / pools[group].length);
                }
              } while (seen.has(indices.join('|')));
            }
            seen.add(indices.join('|'));
            shape.variable.forEach((group, index) => { row[sourceKeys[group]] = variablePools.get(group)[indices[index]]; });
            ordinal += 1;
            rows.push(row);
          }
          used.set(head, (used.get(head) || 0) + (quotas.get(head) || 0));
        }
      }
      return rows;
    }
    const length = Math.min(total, limit == null ? total : Math.max(0, Math.floor(limit)));
    if (length > 100000) throw new Error("组合数量较多，请选择自定义目标数量（最多 100000 条）后继续。");
    if (preset === "full_coverage") {
      if (!pools.length || !length) return [];
      const pivot = pools.reduce((largest, pool, group) => pool.length > pools[largest].length ? group : largest, 0);
      const pivotSize = pools[pivot].length;
      return Array.from({length}, (_, index) => {
        // The first round visits every clip. Each later round shifts the other
        // groups by a different mixed-radix offset, retaining unique tuples.
        const step = index % pivotSize;
        let offset = Math.floor(index / pivotSize);
        return Object.fromEntries(pools.map((pool, group) => {
          if (group === pivot) return [sourceKeys[group], pool[step]];
          const item = pool[(step + offset % pool.length) % pool.length];
          offset = Math.floor(offset / pool.length);
          return [sourceKeys[group], item];
        }));
      });
    }
    const pairOnly = ["b_first", "ab_unique_tail_random"].includes(preset);
    const tailCount = pools.slice(1).reduce((n,pool) => Math.min(Number.MAX_SAFE_INTEGER,n * pool.length),1);
    return Array.from({length}, (_,index) => {
      let position = preset === "random" ? permutationIndex(index,total,seed + "|random") : index;
      const row = {};
      if (pairOnly) {
        row.a = pools[0][Math.floor(position / pools[1].length)];
        row.b = pools[1][position % pools[1].length];
        pools.slice(2).forEach((pool,i) => { row[sourceKeys[i+2]] = pool[permutationIndex(index,pool.length,seed + "|tail|" + i)]; });
      } else {
        if (preset === "a_first") {
          const aIndex = Math.floor(position / tailCount);
          position = aIndex * tailCount + permutationIndex(position % tailCount,tailCount,seed + "|a|" + aIndex);
        }
        for (let i=pools.length-1;i>=0;i-=1) {
          row[sourceKeys[i]] = pools[i][position % pools[i].length];
          position = Math.floor(position / pools[i].length);
        }
      }
      return row;
    });
  }

  // Search lazily: every retained row keeps its key reserved until its replacement
  // is found, including selected rows that may ultimately remain unresolved.
  async function repairOverlengthCombinations({
    rows, selectedIndices, sourceItems, preset, seed, fixedGroups, maxSeconds = 300,
    onProgress, yieldControl, isCancelled,
  }) {
    const originalRows = Array.isArray(rows) ? rows : [];
    const resultRows = originalRows.slice();
    const replacedIndices = [];
    const unresolved = [];
    const limit = Number.isFinite(Number(maxSeconds)) && Number(maxSeconds) > 0 ? Number(maxSeconds) : 300;
    const pairOnly = ["b_first", "ab_unique_tail_random"].includes(preset);
    const cancelledResult = () => ({ rows: originalRows, replacedIndices: [], unresolved: [], cancelled: true });
    const cancelled = () => typeof isCancelled === "function" && isCancelled();
    const pause = typeof yieldControl === "function" ? yieldControl : () => new Promise(resolve => setTimeout(resolve, 0));
    let work = 0;
    let lastYield = Date.now();
    // Real task yields (rather than only microtasks) allow clicks and cancellation.
    async function checkpoint(force = false) {
      if (cancelled()) return false;
      work += 1;
      if (force || (work % 128 === 0 && Date.now() - lastYield >= 12)) {
        await pause();
        lastYield = Date.now();
        if (cancelled()) return false;
      }
      return true;
    }
    if (!(await checkpoint(true))) return cancelledResult();
    const selected = [];
    const selectedSet = new Set();
    for (const index of selectedIndices || []) {
      if (Number.isInteger(index) && index >= 0 && index < originalRows.length && !selectedSet.has(index)) {
        selectedSet.add(index);
        selected.push(index);
      }
      if (!(await checkpoint())) return cancelledResult();
    }
    // Processing order is independent of the order in which checkboxes were clicked.
    selected.sort((a, b) => a - b);
    if (!selected.length) return { rows: resultRows, replacedIndices, unresolved, cancelled: false };
    const reservations = new Map();
    for (const row of originalRows) {
      const key = combinationKey(row, preset);
      reservations.set(key, (reservations.get(key) || 0) + 1);
      if (!(await checkpoint())) return cancelledResult();
    }
    const pools = [];
    const poolByPath = [];
    const inputPools = Array.isArray(sourceItems) ? sourceItems : [];
    const supported = inputPools.length >= 2 && inputPools.length <= sourceKeys.length;
    const fixed = new Set(preset === "custom_fixed" ? fixedGroupIndices(fixedGroups, inputPools.length) : []);
    // Stable seeded ties without shuffling or materializing a Cartesian product.
    const tieHash = value => {
      let hash = 2166136261;
      for (const c of String(value)) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619) >>> 0;
      return hash;
    };
    // Cooperative merge sort keeps preparation responsive for large material pools.
    async function orderPool(items) {
      let ordered = items;
      for (let width = 1; width < ordered.length; width *= 2) {
        const merged = new Array(ordered.length);
        for (let start = 0; start < ordered.length; start += width * 2) {
          const middle = Math.min(start + width, ordered.length);
          const end = Math.min(start + width * 2, ordered.length);
          let left = start;
          let right = middle;
          for (let out = start; out < end; out += 1) {
            const a = ordered[left];
            const b = ordered[right];
            const takeLeft = right >= end || (left < middle && (a.duration < b.duration || (a.duration === b.duration && a.tie <= b.tie)));
            merged[out] = takeLeft ? ordered[left++] : ordered[right++];
            if (!(await checkpoint())) return null;
          }
        }
        ordered = merged;
      }
      return ordered;
    }
    if (supported) {
      for (let group = 0; group < inputPools.length; group += 1) {
        const valid = [];
        const seen = new Set();
        const byPath = new Map();
        for (const item of inputPools[group] || []) {
          const path = item?.file_path || item?.path;
          const duration = Number(item?.duration);
          const key = normalizeMaterialPath(path);
          if (key && Number.isFinite(duration) && duration > 0 && !seen.has(key)) {
            seen.add(key);
            const candidate = { item, path, key, duration, tie: tieHash(`${seed}|repair|${group}|${key}`) };
            valid.push(candidate);
            byPath.set(key, candidate);
          }
          if (!(await checkpoint())) return cancelledResult();
        }
        const ordered = await orderPool(valid);
        if (!ordered) return cancelledResult();
        pools.push(ordered);
        poolByPath.push(byPath);
      }
    }
    const usage = pools.map(() => new Map());
    const usedTails = new Set();
    let processed = 0;
    for (const index of selected) {
      if (!(await checkpoint())) return cancelledResult();
      const row = originalRows[index];
      let total = 0;
      let known = !!row;
      for (const segment of sourceKeys) {
        // Empty optional groups do not contribute, but a populated group must
        // carry a confirmed positive duration.
        if (!row?.[`${segment}_path`] && !row?.[segment] && !row?.[`${segment}_name`]) continue;
        const duration = Number(row?.[`${segment}_duration`]);
        if (!Number.isFinite(duration) || duration <= 0) known = false;
        else total += duration;
      }
      let reason = "";
      if (!known) reason = "当前组合含未知或无效时长，无法确认是否超时，已保留原组合。";
      else if (total > limit) {
        if (!supported) reason = `仅支持 2–${sourceKeys.length} 组素材，已保留原组合。`;
        else if (pools.some((pool, group) => !pool.length && !fixed.has(group))) reason = "部分素材组没有时长已确认且大于 0 的可用素材，已保留原组合。";
        else if (sourceKeys.slice(pools.length).some(segment => row[`${segment}_path`] || row[segment] || row[`${segment}_name`])) {
          reason = "当前组合的素材组与所选素材组不一致，无法确认替换时长，已保留原组合。";
        } else {
          const originalKey = combinationKey(row, preset);
          const ownCount = reservations.get(originalKey) || 0;
          if (ownCount <= 1) reservations.delete(originalKey);
          else reservations.set(originalKey, ownCount - 1);
          const current = poolByPath.map((byPath, group) => byPath.get(normalizeMaterialPath(row[`${sourceKeys[group]}_path`])));
          // Custom fixed groups keep the row's exact content, even if the scan
          // has since renamed, refreshed or removed that material.
          for (const group of fixed) {
            const segment = sourceKeys[group];
            const path = row[`${segment}_path`];
            const duration = Number(row[`${segment}_duration`]);
            current[group] = path && Number.isFinite(duration) && duration > 0
              ? { path, key: normalizeMaterialPath(path), duration } : null;
          }
          const choices = new Array(pools.length);
          let found = null;
          let interrupted = false;
          // Keep the prefix promised by the chosen preset throughout repair.
          // Failure is local to this row: another prefix may still be feasible.
          // Pair presets may repair their own A+B by shortening the tail. In
          // full-tuple presets also recheck the exact tuple: source durations
          // can have been refreshed since the original row was generated.
          const phases = ["custom_fixed", "random", "full_coverage"].includes(preset) ? [0] : preset === "a_first" ? [1] : [2];
          for (const keep of phases) {
            if (found || interrupted) break;
            const retained = group => preset === "custom_fixed" ? fixed.has(group) : group < keep;
            if (current.some((item, group) => retained(group) && !item)) continue;
            const options = [];
            for (let group = 0; group < pools.length; group += 1) {
              // Row-specific order and usage balancing spread the allowed variables;
              // duration bounds still prove feasibility without building a product.
              const pool = retained(group) ? [current[group]] : seededShuffle(pools[group], `${seed}|repair-row|${index}|${group}`)
                .sort((a, b) => (usage[group].get(a.key) || 0) - (usage[group].get(b.key) || 0));
              options.push(pool);
              if (!(await checkpoint())) return cancelledResult();
            }
            const minimum = new Array(options.length + 1).fill(0);
            for (let group = options.length - 1; group >= 0; group -= 1) minimum[group] = minimum[group + 1] + (retained(group) ? current[group].duration : pools[group][0].duration);
            let preferUnusedTail = pools.length > 2;
            async function search(group, duration) {
              if (!(await checkpoint())) { interrupted = true; return false; }
              if (duration + minimum[group] > limit) return false;
              if (group === options.length) {
                if (preferUnusedTail && usedTails.has(JSON.stringify(choices.slice(2).map(value => value.key)))) return false;
                const candidate = { ...row };
                let lastChanged = "";
                for (let position = 0; position < choices.length; position += 1) {
                  if (preset === "custom_fixed" && fixed.has(position)) continue;
                  const segment = sourceKeys[position];
                  const value = choices[position];
                  const material = value.item;
                  candidate[segment] = material.label || material.name || material.file_name || value.path;
                  candidate[`${segment}_name`] = material.name || material.file_name || material.label || value.path;
                  candidate[`${segment}_path`] = value.path;
                  candidate[`${segment}_duration`] = value.duration;
                  if (normalizeMaterialPath(row[`${segment}_path`]) !== value.key || Number(row[`${segment}_duration`]) !== value.duration) lastChanged = segment;
                }
                if (reservations.has(combinationKey(candidate, preset))) return false;
                candidate.customized = true;
                candidate.last_modified_segment = lastChanged || row.last_modified_segment || sourceKeys[choices.length - 1];
                found = candidate;
                return true;
              }
              for (const value of options[group]) {
                if (!(await checkpoint())) { interrupted = true; return false; }
                const nextDuration = duration + value.duration;
                // Candidate order is randomized; a later candidate may be shorter.
                if (nextDuration + minimum[group + 1] > limit) continue;
                choices[group] = value;
                if (pairOnly && group === 1) {
                  const pairKey = combinationKey({ a_path: choices[0].path, b_path: value.path }, preset);
                  if (reservations.has(pairKey)) continue;
                }
                if (await search(group + 1, nextDuration)) return true;
                if (interrupted) return false;
              }
              return false;
            }
            await search(0, 0);
            // Diversity is a preference, never a new uniqueness constraint.
            // If every feasible tail has appeared, reuse is still allowed.
            if (!found && !interrupted && preferUnusedTail) {
              preferUnusedTail = false;
              await search(0, 0);
            }
          }
          if (interrupted || cancelled()) return cancelledResult();
          if (found) {
            pools.forEach((pool, group) => {
              const key = normalizeMaterialPath(found[`${sourceKeys[group]}_path`]);
              usage[group].set(key, (usage[group].get(key) || 0) + 1);
            });
            usedTails.add(JSON.stringify(sourceKeys.slice(2, pools.length).map(segment => normalizeMaterialPath(found[`${segment}_path`]))));
            resultRows[index] = found;
            replacedIndices.push(index);
            const key = combinationKey(found, preset);
            reservations.set(key, (reservations.get(key) || 0) + 1);
          } else {
            reservations.set(originalKey, (reservations.get(originalKey) || 0) + 1);
            reason = preset === "custom_fixed" && fixed.size
              ? `保留固定文件夹当前素材后，没有可确认不超过 ${limit} 秒且符合当前去重规则的替代组合，已保留原组合。`
              : `所选素材中没有可确认不超过 ${limit} 秒且符合当前去重规则的替代组合，已保留原组合。`;
          }
        }
      }
      if (reason) unresolved.push({ index, reason });
      processed += 1;
      if (typeof onProgress === "function") onProgress({ processed, total: selected.length, index, replaced: replacedIndices.length, unresolved: unresolved.length });
    }
    if (!(await checkpoint(true))) return cancelledResult();
    return { rows: resultRows, replacedIndices, unresolved, cancelled: false };
  }

  function computeNextStartSequence(plans, workflowPreferences = {}) {
    if (workflowPreferences.sequence_allocation === "batch") {
      return Math.max(1, Number(workflowPreferences.next_start_sequence) || 1);
    }
    let highest = Math.max(
      0,
      Number(workflowPreferences.highest_exported_sequence || 0),
      Number(workflowPreferences.next_start_sequence || 1) - 1,
    );
    for (const plan of plans || []) {
      const start = Number(plan?.start_sequence || 0);
      const reservedThrough = Number(plan?.reserved_through || 0);
      const committed = Math.max(Number(plan?.first_batch_count || 0), Number(plan?.stats?.generated || 0) + Number(plan?.stats?.active || 0));
      if (reservedThrough > 0) highest = Math.max(highest, reservedThrough);
      else if (start > 0 && committed > 0) highest = Math.max(highest, start + committed - 1);
    }
    return highest + 1;
  }

  function selectionState(totalCount, selectedCount) {
    const total = Math.max(0, Number(totalCount) || 0);
    const selected = Math.max(0, Math.min(total, Number(selectedCount) || 0));
    return {
      checked: total > 0 && selected === total,
      indeterminate: selected > 0 && selected < total,
    };
  }

  function adjustedCounts(targetCount, firstBatchCount, remainingVisibleRows) {
    const target = Math.max(1, Number(targetCount || 1) - 1);
    const firstBatch = Math.max(0, Math.min(
      target,
      Number(firstBatchCount || 0) - 1,
      Number(remainingVisibleRows || 0),
    ));
    return { targetCount: target, firstBatchCount: firstBatch };
  }

  function replacePreviewRow(rows, rowIndex, segment, replacement, locked, keySegments) {
    const row = rows?.[rowIndex];
    if (!row) throw new Error("Preview row not found");
    const segments = keySegments?.length ? keySegments : ["a", "b", "c", "d"];
    const keyFor = (item, changedPath = "") => segments
      .map((name) => normalizeMaterialPath(name === segment && changedPath ? changedPath : (item?.[`${name}_path`] || "")))
      .join("\u0001");
    const previous = {
      label: row[segment],
      name: row[`${segment}_name`],
      path: row[`${segment}_path`],
      duration: row[`${segment}_duration`],
    };
    const duplicateIndex = rows.findIndex((candidate, index) => (
      index !== rowIndex && keyFor(candidate) === keyFor(row, replacement.path)
    ));
    const apply = (target, value) => {
      target[segment] = value.label;
      target[`${segment}_name`] = value.name;
      target[`${segment}_path`] = value.path;
      target[`${segment}_duration`] = Number(value.duration || 0);
      target.customized = true;
      target.last_modified_segment = segment;
    };
    if (!locked && duplicateIndex >= 0) apply(rows[duplicateIndex], previous);
    apply(row, replacement);
    return { duplicateIndex, row };
  }

  return {
    balanceFixedRows,
    combinationCapacity,
    combinationCount,
    buildSourceCombinations,
    analyzeDuplicates,
    combinationKey,
    normalizeMaterialPath,
    adjustedCounts,
    buildCombinations,
    computeNextStartSequence,
    replacePreviewRow,
    repairOverlengthCombinations,
    seededRepeatingChoices,
    seededShuffle,
    selectionState,
  };
}));
