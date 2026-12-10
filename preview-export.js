(() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  function __accessProp(key) {
    return this[key];
  }
  var __toCommonJS = (from) => {
    var entry = (__moduleCache ??= new WeakMap).get(from), desc;
    if (entry)
      return entry;
    entry = __defProp({}, "__esModule", { value: true });
    if (from && typeof from === "object" || typeof from === "function") {
      for (var key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(entry, key))
          __defProp(entry, key, {
            get: __accessProp.bind(from, key),
            enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable
          });
    }
    __moduleCache.set(from, entry);
    return entry;
  };
  var __moduleCache;
  var __returnValue = (v) => v;
  function __exportSetter(name, newValue) {
    this[name] = __returnValue.bind(null, newValue);
  }
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, {
        get: all[name],
        enumerable: true,
        configurable: true,
        set: __exportSetter.bind(all, name)
      });
  };

  // preview-ui/preview-export.ts
  var exports_preview_export = {};
  __export(exports_preview_export, {
    capturePreview: () => capturePreview,
    previewFingerprint: () => previewFingerprint,
    wizardPreviewDateTime: () => wizardPreviewDateTime
  });
  function wizardPreviewDateTime(wizard, now = new Date) {
    if (!wizard.watermarks?.some((layer) => layer.enabled && layer.type === "datetime"))
      return;
    if (!wizard.preview_datetime_value) {
      const pad = (value) => String(value).padStart(2, "0");
      wizard.preview_datetime_value = now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate()) + " " + pad(now.getHours()) + ":" + pad(now.getMinutes()) + ":" + pad(now.getSeconds());
    }
    return wizard.preview_datetime_value;
  }
  function previewFingerprint(watermarks, resolution, assets, previewDateTime) {
    return JSON.stringify({ watermarks, resolution, assets, previewDateTime: watermarks.some((layer) => layer.enabled && layer.type === "datetime") ? previewDateTime : undefined });
  }
  function inlineStyles(source, target) {
    const style = getComputedStyle(source);
    for (const key of Array.from(style))
      target.style.setProperty(key, style.getPropertyValue(key));
    Array.from(source.children).forEach((child, i) => inlineStyles(child, target.children[i]));
  }
  async function readyMedia(element) {
    if (element instanceof HTMLImageElement) {
      await element.decode();
      if (!element.naturalWidth)
        throw Error("图片解码后没有有效尺寸");
      return;
    }
    if (element.readyState >= 1 && element.videoWidth)
      return;
    await new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        element.removeEventListener("loadedmetadata", ok);
        element.removeEventListener("error", fail);
      };
      const ok = () => {
        cleanup();
        element.videoWidth ? resolve() : reject(Error("视频没有有效画面尺寸"));
      };
      const fail = () => {
        cleanup();
        reject(Error("视频素材无法读取"));
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(Error("等待视频尺寸超时，请检查素材"));
      }, 15000);
      element.addEventListener("loadedmetadata", ok, { once: true });
      element.addEventListener("error", fail, { once: true });
    });
  }
  async function rasterLayer(element, canvas, index, outputWidth) {
    const box = element.getBoundingClientRect(), frame = canvas.getBoundingClientRect();
    const clone = element.cloneNode(true);
    inlineStyles(element, clone);
    clone.querySelectorAll(".canvas-resize-handle,.safe-guide").forEach((e) => e.remove());
    const padding = 16, left = Math.min(0, box.left - frame.left) - padding, top = Math.min(0, box.top - frame.top) - padding;
    const right = Math.max(frame.width, box.right - frame.left, box.left - frame.left + element.scrollWidth) + padding;
    const bottom = Math.max(frame.height, box.bottom - frame.top, box.top - frame.top + element.scrollHeight) + padding;
    if ((right - left) / frame.width > 10 || (bottom - top) / frame.height > 10)
      throw Error("文字范围超过预览画布十倍，请调整文字或字号");
    Object.assign(clone.style, { position: "absolute", left: `${box.left - frame.left - left}px`, top: `${box.top - frame.top - top}px`, right: "auto", bottom: "auto", transform: "none", margin: "0", boxSizing: "border-box", width: `${box.width}px`, height: `${box.height}px`, maxWidth: "none", maxHeight: "none", outline: "none", filter: "none", overflow: "visible" });
    const width = right - left, height = bottom - top, scale = Math.max(1, outputWidth / frame.width);
    const serialized = new XMLSerializer().serializeToString(clone);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(width * scale)}" height="${Math.ceil(height * scale)}" viewBox="0 0 ${width} ${height}"><foreignObject width="${width}" height="${height}"><div xmlns="http://www.w3.org/1999/xhtml" style="position:relative;width:${width}px;height:${height}px">${serialized}</div></foreignObject></svg>`;
    const img = new Image;
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    await img.decode();
    const painted = document.createElement("canvas");
    painted.width = Math.ceil(width * scale);
    painted.height = Math.ceil(height * scale);
    const ctx = painted.getContext("2d", { willReadFrequently: true });
    if (!ctx)
      throw Error("无法建立文字绘制画布");
    ctx.drawImage(img, 0, 0);
    const pixels = ctx.getImageData(0, 0, painted.width, painted.height).data;
    let { width: minX, height: minY } = painted, maxX = -1, maxY = -1;
    for (let y = 0;y < painted.height; y++)
      for (let x = 0;x < painted.width; x++)
        if (pixels[(y * painted.width + x) * 4 + 3]) {
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);
        }
    if (maxX < 0)
      return { index, kind: "empty" };
    const cropped = document.createElement("canvas");
    cropped.width = maxX - minX + 1;
    cropped.height = maxY - minY + 1;
    cropped.getContext("2d").drawImage(painted, minX, minY, cropped.width, cropped.height, 0, 0, cropped.width, cropped.height);
    return { index, kind: "raster", x: (left + minX / scale) / frame.width, y: (top + minY / scale) / frame.height, width: cropped.width / scale / frame.width, height: cropped.height / scale / frame.height, image: cropped.toDataURL("image/png") };
  }
  async function capturePreview(options) {
    await document.fonts.ready;
    const frame = options.canvas.getBoundingClientRect();
    if (!frame.width || !frame.height)
      throw Error("预览画布尺寸无效");
    const outputWidth = options.resolution === "720x1280" ? 720 : 1080;
    const outputHeight = options.resolution === "720x1280" ? 1280 : 1920;
    const host = options.canvas.cloneNode(false);
    host.removeAttribute("id");
    Object.assign(host.style, { position: "fixed", left: "-20000px", top: "0", width: `${frame.width}px`, height: `${frame.height}px`, aspectRatio: "auto", visibility: "visible", pointerEvents: "none", border: "none", padding: "0" });
    document.body.append(host);
    const layers = [];
    try {
      for (const [index, layer] of options.watermarks.entries()) {
        if (!layer.enabled)
          continue;
        host.innerHTML = options.renderLayer(layer, index, layer.segment_scope === "all" ? "a" : layer.segment_scope);
        const element = host.querySelector("[data-watermark-layer-index]");
        if (!element)
          throw Error("未找到对应的预览图层");
        element.classList.remove("is-active", "is-manipulating");
        element.querySelectorAll(".canvas-resize-handle,.safe-guide").forEach((e) => e.remove());
        try {
          if (["text", "datetime"].includes(layer.type))
            layers.push(await rasterLayer(element, host, index, outputWidth));
          else {
            const media = element.querySelector("img,video");
            if (!media)
              throw Error("请重新选择有效的图片或视频素材");
            await readyMedia(media);
            const box = media.getBoundingClientRect(), base = host.getBoundingClientRect(), fit = getComputedStyle(media).objectFit;
            if (!box.width || !box.height)
              throw Error("素材的预览尺寸无效");
            layers.push({ index, kind: "media", x: (box.left - base.left) / base.width, y: (box.top - base.top) / base.height, width: box.width / base.width, height: box.height / base.height, fit: fit === "cover" ? "cover" : fit === "fill" ? "stretch" : "contain" });
          }
        } catch (error) {
          throw Error(`图层 ${index + 1}（${layer.name || layer.type}）预览捕捉失败：${error instanceof Error ? error.message : String(error)}`);
        }
      }
      return { version: 1, canvas_width: outputWidth, canvas_height: outputHeight, layers };
    } finally {
      host.remove();
    }
  }
  if (typeof window !== "undefined")
    Object.assign(window, { previewExport: { capturePreview, previewFingerprint, wizardPreviewDateTime } });
})();
