(function () {
  "use strict";

  const pricing = window.PRINT_SHOP_PRICING;
  const STORAGE_KEY = "print-shop-desk-v1";
  const MAX_FILE_SIZE = 30 * 1024 * 1024;
  const cloud = window.PRINT_SHOP_CLOUD || {};
  const cloudConfigured = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(cloud.supabaseUrl || "") &&
    typeof cloud.publishableKey === "string" && cloud.publishableKey.length > 10;
  const uploadOnlyMode = new URLSearchParams(window.location.search).get("upload") === "1";
  const keywordRules = [
    { label: "简历 / 合同 / 文档", words: ["简历", "合同", "文档", "作业", "试卷", "报告"], paperId: "a4-standard", inkId: "mono", suggestion: "常见选择：A4 普通纸、黑白打印" },
    { label: "证件 / 身份证", words: ["身份证", "证件", "准考证"], paperId: "a4-standard", inkId: "mono", suggestion: "常见选择：A4 普通纸、黑白打印（请按实际版式确认）" },
    { label: "照片 / 相片", words: ["照片", "相片", "证件照"], paperId: "a4-photo", inkId: "color", suggestion: "常见选择：相片纸、彩色打印" },
    { label: "海报 / 宣传", words: ["海报", "宣传单", "彩页", "菜单"], paperId: "a3-coated", inkId: "color", suggestion: "常见选择：A3 铜版纸、彩色打印" }
  ];

  const $ = (selector) => document.querySelector(selector);
  const form = $("#quote-form");
  let state;
  let activeDate = localDateKey(new Date());
  let activeFileDate = chinaDateKey(new Date());
  let selectedDate = activeDate;
  let noticeTimer;
  let uploadedFiles = [];
  let selectedFileIds = new Set();
  let cloudBackendReady = false;
  let autoMatchSummary = [];
  const automaticChoices = Object.create(null);
  const automaticChoiceBaselines = Object.create(null);

  function localDateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function chinaDateKey(date) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
  }

  function createDay() {
    return { orders: [], closeouts: [] };
  }

  function loadState() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) return { days: {} };
      const parsed = JSON.parse(saved);
      if (!parsed || typeof parsed !== "object" || !parsed.days || typeof parsed.days !== "object") {
        throw new Error("本地账单格式不正确");
      }
      Object.keys(parsed.days).forEach((date) => {
        const day = parsed.days[date];
        if (!day || !Array.isArray(day.orders)) throw new Error(`日期 ${date} 的订单数据无效`);
        if (!Array.isArray(day.closeouts)) day.closeouts = [];
      });
      return parsed;
    } catch (error) {
      showNotice(`无法读取本地账单：${error.message}。请勿清除浏览器数据，以免丢失记录。`, "error");
      throw error;
    }
  }

  function persistState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      showNotice(`保存失败：${error.message}。请检查设备存储空间和浏览器权限。`, "error");
      throw error;
    }
  }

  function initializePaperInventory() {
    if (!state.paperInventory || typeof state.paperInventory !== "object" || Array.isArray(state.paperInventory)) {
      state.paperInventory = {};
    }
    pricing.papers.forEach((paper) => {
      if (!Object.prototype.hasOwnProperty.call(state.paperInventory, paper.id)) {
        state.paperInventory[paper.id] = 200;
      } else if (!Number.isSafeInteger(state.paperInventory[paper.id]) || state.paperInventory[paper.id] < 0) {
        throw new Error(`纸张库存数据无效：${paper.name}`);
      }
    });
  }

  function renderPaperInventory() {
    const list = $("#paper-inventory-list");
    list.replaceChildren();
    const lowStock = [];
    pricing.papers.forEach((paper) => {
      const stock = state.paperInventory[paper.id];
      const row = document.createElement("div");
      row.className = "inventory-row";
      const name = document.createElement("span");
      name.textContent = paper.name;
      const amount = document.createElement("strong");
      amount.textContent = `${stock} 张`;
      if (stock < 50) {
        row.classList.add("inventory-low");
        lowStock.push(paper.name);
      }
      row.append(name, amount);
      list.append(row);
    });
    const warning = $("#paper-inventory-warning");
    warning.hidden = lowStock.length === 0;
    warning.textContent = lowStock.length
      ? `请及时补充以下纸张：${lowStock.join("、")}`
      : "";
  }

  function dayFor(date) {
    if (!state.days[date]) state.days[date] = createDay();
    return state.days[date];
  }

  function money(amount) {
    return new Intl.NumberFormat("zh-CN", { style: "currency", currency: pricing.currency }).format(amount);
  }

  function getFormValues() {
    const quantity = Number($("#quantity").value);
    const paper = pricing.papers.find((item) => item.id === $("#paper-type").value);
    const ink = pricing.inks.find((item) => item.id === $('input[name="ink"]:checked').value);
    const doubleSided = $('input[name="sides"]:checked').value === "double";
    const documents = uploadedFiles.filter((file) => selectedFileIds.has(file.id));
    const textPageCount = parsePageCount($("#print-description").value);
    const filePageCount = documents.reduce((total, file) => total + file.pages, 0);
    const pagesPerSet = textPageCount || filePageCount || 1;
    const supplies = pricing.supplies.map((item) => ({
      id: item.id,
      quantity: Number($(`#supply-${item.id}`).value)
    })).filter((item) => item.quantity > 0);

    return {
      description: $("#print-description").value.trim(),
      quantity,
      pagesPerSet,
      documents,
      paper,
      ink,
      doubleSided,
      supplies
    };
  }

  function parsePageCount(description) {
    const match = description.match(/(\d{1,4}|[零〇一二两三四五六七八九十百]+)\s*(?:页|面|张(?:纸)?)/);
    return match ? parseChineseNumber(match[1]) : 0;
  }

  function parseChineseNumber(value) {
    if (/^\d+$/.test(value)) return Number(value);
    const digits = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
    let total = 0;
    let current = 0;
    for (const character of value) {
      if (Object.prototype.hasOwnProperty.call(digits, character)) {
        current = digits[character];
      } else if (character === "十") {
        total += (current || 1) * 10;
        current = 0;
      } else if (character === "百") {
        total += (current || 1) * 100;
        current = 0;
      }
    }
    return total + current;
  }

  function readAutomaticChoice(key) {
    if (key === "quantity") return $("#quantity").value;
    if (key === "paper") return $("#paper-type").value;
    if (key === "ink") return $('input[name="ink"]:checked').value;
    return $('input[name="sides"]:checked').value;
  }

  function writeAutomaticChoice(key, value) {
    if (key === "quantity") $("#quantity").value = value;
    else if (key === "paper") $("#paper-type").value = value;
    else if (key === "ink") $(`input[name="ink"][value="${value}"]`).checked = true;
    else $(`input[name="sides"][value="${value}"]`).checked = true;
  }

  function setAutomaticChoice(key, value, label, updates) {
    const current = readAutomaticChoice(key);
    const previous = automaticChoices[key];
    if (previous !== undefined && current !== previous) automaticChoiceBaselines[key] = current;

    if (value === null) {
      if (previous !== undefined) {
        if (current === previous) writeAutomaticChoice(key, automaticChoiceBaselines[key]);
        delete automaticChoices[key];
        delete automaticChoiceBaselines[key];
      }
      return;
    }

    if (previous === undefined) automaticChoiceBaselines[key] = current;
    writeAutomaticChoice(key, value);
    automaticChoices[key] = value;
    updates.push(label);
  }

  function applyTextMatches() {
    const description = $("#print-description").value.trim();
    const updates = [];
    const numberPattern = "(\\d{1,3}|[零〇一二两三四五六七八九十百]+)";

    const quantityMatch = description.match(new RegExp(`${numberPattern}\\s*(?:份|本|套)`));
    let quantity = null;
    if (quantityMatch) {
      const parsedQuantity = parseChineseNumber(quantityMatch[1]);
      if (parsedQuantity >= 1 && parsedQuantity <= 100) quantity = String(parsedQuantity);
    }
    setAutomaticChoice("quantity", quantity, `份数 ${quantity}`, updates);

    const pages = parsePageCount(description);
    if (pages >= 1 && pages <= 1000) updates.push(`页数 ${pages}`);

    const colorTerms = [...description.matchAll(/彩色|彩印|全彩|黑白|单色|灰度/g)];
    let inkId = null;
    for (let index = colorTerms.length - 1; index >= 0; index -= 1) {
      const term = colorTerms[index];
      const prefix = description.slice(Math.max(0, term.index - 4), term.index);
      if (/(?:不需要|不要|不用|无需|别|不)\s*(?:打印)?$/.test(prefix)) continue;
      inkId = /^(?:黑白|单色|灰度)$/.test(term[0]) ? "mono" : "color";
      break;
    }
    setAutomaticChoice("ink", inkId, `${inkId === "mono" ? "黑白" : "彩色"}打印`, updates);

    let sides = null;
    if (/双面|正反面|两面打印/.test(description)) {
      sides = "double";
    } else if (/单面/.test(description)) {
      sides = "single";
    }
    setAutomaticChoice("sides", sides, sides === "double" ? "双面" : "单面", updates);

    const sizeMatch = description.match(/(A3|A4|A5|B4|B5)(?:纸|纸张)?/i);
    let paperId = "";
    if (sizeMatch) {
      const size = sizeMatch[1].toUpperCase();
      const standardPaperIds = { A3: "a3-standard", A4: "a4-standard", A5: "a5-standard", B4: "b4-standard", B5: "b5-standard" };
      const rule = matchedRule(description);
      const suggestedPaper = rule && pricing.papers.find((item) => item.id === rule.paperId);
      paperId = suggestedPaper && suggestedPaper.size === size ? suggestedPaper.id : standardPaperIds[size];
    } else {
      const rule = matchedRule(description);
      if (rule) paperId = rule.paperId;
    }
    const paper = pricing.papers.find((item) => item.id === paperId);
    setAutomaticChoice("paper", paper ? paper.id : null, paper ? paper.name : "", updates);

    autoMatchSummary = updates;
  }

  function calculate(values) {
    const documentPages = values.documents.length
      ? values.documents.map((file) => file.pages)
      : [values.pagesPerSet];
    const printedPagesPerSet = values.pagesPerSet;
    const sheetsPerSet = values.documents.length && !parsePageCount(values.description)
      ? documentPages.reduce((total, pages) => total + (values.doubleSided ? Math.ceil(pages / 2) : pages), 0)
      : values.doubleSided ? Math.ceil(printedPagesPerSet / 2) : printedPagesPerSet;
    const printedPages = values.quantity * printedPagesPerSet;
    const paperSheets = values.quantity * sheetsPerSet;
    const paperCost = paperSheets * values.paper.pricePerSheet;
    const printCost = printedPages * values.ink.pricePerSide;
    const supplyCost = values.supplies.reduce((total, selected) => {
      const supply = pricing.supplies.find((item) => item.id === selected.id);
      return total + selected.quantity * supply.pricePerUnit;
    }, 0);
    return {
      printedPages,
      paperSheets,
      printedPagesPerSet,
      paperCost,
      printCost,
      supplyCost,
      total: Math.round((paperCost + printCost + supplyCost + Number.EPSILON) * 100) / 100
    };
  }

  function buildSelectOptions(items, getLabel) {
    return items.map((item) => {
      const option = document.createElement("option");
      option.value = item.id;
      option.textContent = getLabel(item);
      return option;
    });
  }

  function getZipDirectory(buffer) {
    const view = new DataView(buffer);
    const minimumOffset = Math.max(0, view.byteLength - 65557);
    let endOffset = -1;
    for (let offset = view.byteLength - 22; offset >= minimumOffset; offset -= 1) {
      if (view.getUint32(offset, true) === 0x06054b50) {
        endOffset = offset;
        break;
      }
    }
    if (endOffset < 0) return [];
    const entryCount = view.getUint16(endOffset + 10, true);
    let offset = view.getUint32(endOffset + 16, true);
    const decoder = new TextDecoder();
    const entries = [];
    for (let index = 0; index < entryCount && offset + 46 <= view.byteLength; index += 1) {
      if (view.getUint32(offset, true) !== 0x02014b50) break;
      const method = view.getUint16(offset + 10, true);
      const compressedSize = view.getUint32(offset + 20, true);
      const nameLength = view.getUint16(offset + 28, true);
      const extraLength = view.getUint16(offset + 30, true);
      const commentLength = view.getUint16(offset + 32, true);
      const localOffset = view.getUint32(offset + 42, true);
      const name = decoder.decode(new Uint8Array(buffer, offset + 46, nameLength));
      entries.push({ name, method, compressedSize, localOffset });
      offset += 46 + nameLength + extraLength + commentLength;
    }
    return entries;
  }

  async function readZipEntryText(buffer, entry) {
    const view = new DataView(buffer);
    const offset = entry.localOffset;
    if (view.getUint32(offset, true) !== 0x04034b50) return "";
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const start = offset + 30 + nameLength + extraLength;
    const compressed = new Uint8Array(buffer, start, entry.compressedSize);
    if (entry.method === 0) return new TextDecoder().decode(compressed);
    if (entry.method !== 8 || !window.DecompressionStream) return "";
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Response(stream).text();
  }

  async function inspectFile(file) {
    const extension = file.name.split(".").pop().toLowerCase();
    if (file.type.startsWith("image/")) {
      return { pages: 1, pageNote: "图片按 1 页估算" };
    }
    if (extension === "pdf") {
      const source = new TextDecoder("latin1").decode(await file.arrayBuffer());
      const pageObjects = source.match(/\/Type\s*\/Page\b/g);
      const pageTreeCounts = [...source.matchAll(/\/Type\s*\/Pages\b[\s\S]{0,800}?\/Count\s+(\d+)/g)]
        .map((match) => Number(match[1]));
      const pages = Math.max(pageObjects ? pageObjects.length : 0, ...pageTreeCounts, 0);
      return pages
        ? { pages, pageNote: `PDF 自动识别 ${pages} 页` }
        : { pages: 1, pageNote: "PDF 页数未能自动识别，暂按 1 页估算；可在描述中说出页数" };
    }
    if (["docx", "xlsx", "pptx"].includes(extension)) {
      try {
        const buffer = await file.arrayBuffer();
        const entries = getZipDirectory(buffer);
        if (extension === "docx") {
          const properties = entries.find((entry) => entry.name === "docProps/app.xml");
          const xml = properties ? await readZipEntryText(buffer, properties) : "";
          const pages = Number(xml.match(/<Pages>(\d+)<\/Pages>/i)?.[1]) || 1;
          return {
            pages,
            pageNote: pages > 1 ? `Word 文档属性显示 ${pages} 页` : "Word 页数属性可能缺失，暂按 1 页估算"
          };
        }
        if (extension === "pptx") {
          const slides = entries.filter((entry) => /^ppt\/slides\/slide\d+\.xml$/i.test(entry.name)).length;
          return { pages: Math.max(slides, 1), pageNote: `按 ${Math.max(slides, 1)} 张幻灯片估算` };
        }
        const workbook = entries.find((entry) => entry.name === "xl/workbook.xml");
        const xml = workbook ? await readZipEntryText(buffer, workbook) : "";
        const sheets = (xml.match(/<sheet\b/g) || []).length;
        return { pages: Math.max(sheets, 1), pageNote: `按 ${Math.max(sheets, 1)} 个工作表估算，实际分页以打印预览为准` };
      } catch {
        return { pages: 1, pageNote: "文件页数未能读取，暂按 1 页估算；可在描述中说出页数" };
      }
    }
    return { pages: 1, pageNote: "旧版 Office 文件暂按 1 页估算；可在描述中说出页数" };
  }

  function cloudFunctionUrl() {
    return `${cloud.supabaseUrl}/functions/v1/${cloud.functionName || "print-shop-files"}`;
  }

  async function cloudJson(action, values = {}) {
    if (!cloudConfigured) throw new Error("云端文件服务尚未配置，请联系店主完成 Supabase 设置。");
    if (!cloudBackendReady) throw new Error("云端后端尚未部署，请先在 Supabase 部署文件服务。");
    const response = await fetch(cloudFunctionUrl(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": cloud.publishableKey,
        "Authorization": `Bearer ${cloud.publishableKey}`
      },
      body: JSON.stringify({ action, ...values })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `云端请求失败（${response.status}）`);
    return result;
  }

  function setInboxStatus(message, isError = false) {
    const status = $("#inbox-status");
    status.textContent = message;
    status.classList.toggle("inbox-error", isError);
  }

  async function handleFileSelection(event) {
    const files = [...event.target.files];
    event.target.value = "";
    if (!$("#upload-consent").checked) {
      showNotice("请先确认文件授权和上传说明。", "error");
      return;
    }
    let added = 0;
    if (!cloudConfigured || !cloudBackendReady) {
      showNotice("云端服务尚未完成部署，暂不能上传。请先完成 README.md 中的 Supabase 设置。", "error");
      return;
    }
    for (const file of files) {
      if (file.size > MAX_FILE_SIZE) {
        showNotice(`${file.name} 超过 30 MB，未上传。`, "error");
        continue;
      }
      let uploadStage = "准备文件";
      try {
        const estimate = await inspectFile(file);
        uploadStage = "获取云端上传凭证";
        const prepared = await cloudJson("prepare", {
          name: file.name,
          size: file.size,
          contentType: file.type || "application/octet-stream",
          pageCount: estimate.pages,
          pageNote: estimate.pageNote
        });
        const uploadUrl = `${cloud.supabaseUrl}/storage/v1/object/upload/sign/${cloud.bucket || "print-shop-inbox"}/${encodePath(prepared.path)}?token=${encodeURIComponent(prepared.token)}`;
        uploadStage = "传输文件到云端存储";
        const uploadBody = new FormData();
        uploadBody.append("cacheControl", "3600");
        uploadBody.append("", file);
        let confirmedResult = null;
        try {
          const uploadResponse = await fetch(uploadUrl, {
            method: "PUT",
            headers: {
              "apikey": cloud.publishableKey,
              "Authorization": `Bearer ${cloud.publishableKey}`,
              "x-upsert": "false"
            },
            body: uploadBody
          });
          if (!uploadResponse.ok) throw new Error(`云端文件上传失败（HTTP ${uploadResponse.status}），请检查网络后重试。`);
        } catch (error) {
          if (!(error instanceof TypeError)) throw error;
          uploadStage = "云端中转上传";
          try {
            await uploadThroughFunction(prepared, file);
          } catch (proxyError) {
            try {
              confirmedResult = await cloudJson("confirm", { path: prepared.path });
            } catch {
              throw new Error(`浏览器直传网络错误：${error.message}；云端中转失败：${proxyError.message}`);
            }
          }
        }
        uploadStage = "确认云端文件";
        const result = confirmedResult || await cloudJson("confirm", { path: prepared.path });
        const record = {
          id: result.file.path,
          path: result.file.path,
          dateKey: result.file.dateKey,
          name: result.file.name,
          size: result.file.size,
          type: result.file.contentType,
          pages: result.file.pages,
          pageNote: result.file.pageNote
        };
        uploadedFiles.push(record);
        selectedFileIds.add(record.id);
        added += 1;
      } catch (error) {
        showNotice(`上传 ${file.name} 失败（${uploadStage}）：${error.message}`, "error");
      }
    }
    renderUploadedFiles();
    renderEstimate();
    renderKeywordHint();
    if (added) showNotice(`已将 ${added} 个文件安全上传到云端收件箱。`, "success");
  }

  function renderUploadedFiles() {
    const container = $("#uploaded-files");
    container.replaceChildren();
    container.hidden = uploadedFiles.length === 0;
    if (!uploadedFiles.length) return;

    const heading = document.createElement("div");
    heading.className = "uploaded-files-heading";
    const title = document.createElement("strong");
    title.textContent = `已上传文件名（${uploadedFiles.length}）`;
    const selected = document.createElement("span");
    selected.textContent = `已选 ${selectedFileIds.size} 个`;
    heading.append(title, selected);
    container.append(heading);

    uploadedFiles.forEach((file) => {
      const row = document.createElement("div");
      row.className = "uploaded-file-row";
      const label = document.createElement("label");
      label.className = "uploaded-file-select";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = selectedFileIds.has(file.id);
      checkbox.dataset.fileId = file.id;
      const details = document.createElement("span");
      details.className = "uploaded-file-details";
      const name = document.createElement("strong");
      name.textContent = file.name;
      details.append(name);
      label.append(checkbox, details);

      const actions = document.createElement("span");
      actions.className = "uploaded-file-actions";
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "file-action file-remove";
      remove.dataset.action = "deselect";
      remove.dataset.fileId = file.id;
      remove.textContent = "取消选择";
      actions.append(remove);
      row.append(label, actions);
      container.append(row);
    });
  }

  function updatePageEstimate() {
    const description = $("#print-description").value;
    const values = getFormValues();
    const explicit = parsePageCount(description);
    const total = values.pagesPerSet;
    const label = explicit
      ? `按描述中的 ${explicit} 页估价${values.documents.length ? "（已覆盖文件页数）" : ""}`
      : values.documents.length
        ? `已选文件共 ${total} 页`
        : "未选文件，默认按 1 页估价；也可在内容里说“2页”。";
    $("#page-estimate").textContent = label;
  }

  function encodePath(path) {
    return path.split("/").map(encodeURIComponent).join("/");
  }

  async function uploadThroughFunction(prepared, file) {
    const body = new FormData();
    body.append("action", "upload");
    body.append("path", prepared.path);
    body.append("token", prepared.token);
    body.append("file", file, file.name);
    const response = await fetch(cloudFunctionUrl(), {
      method: "POST",
      headers: {
        "apikey": cloud.publishableKey,
        "Authorization": `Bearer ${cloud.publishableKey}`
      },
      body
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `云端中转失败（HTTP ${response.status}）`);
  }

  function updateCloudStatus() {
    const status = $("#cloud-status");
    const note = $("#file-privacy-note");
    if (cloudBackendReady) {
      status.textContent = "云端私有收件箱已启用";
      status.className = "cloud-status cloud-ready";
      note.textContent = "上传后可查看文件名；请输入店主 PIN 码查看今日文件列表。网页不提供文件预览或下载，旧文件按中国时区每天清理。";
    } else if (cloudConfigured) {
      status.textContent = "前端已配置，云端后端待部署";
      status.className = "cloud-status cloud-unconfigured";
      note.textContent = "公开配置已填写，但 Supabase 数据库、Edge Function 或 Cron 尚未部署；暂时不能上传或查看收件箱。";
    } else {
      status.textContent = "云端服务待配置";
      status.className = "cloud-status cloud-unconfigured";
      note.textContent = "云端服务尚未配置；完成 Supabase 设置后才能扫码上传到店内收件箱。当前不会保存或传输所选文件。";
    }
    updateUploadAvailability();
    $("#inbox-open").disabled = !cloudConfigured || !cloudBackendReady;
  }

  function updateUploadAvailability() {
    const unavailable = !cloudConfigured || !cloudBackendReady || !$("#upload-consent").checked;
    $("#choose-files").setAttribute("aria-disabled", String(unavailable));
    $("#file-picker").disabled = unavailable;
  }

  async function probeCloudBackend() {
    if (!cloudConfigured) return;
    try {
      const response = await fetch(cloudFunctionUrl(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": cloud.publishableKey,
          "Authorization": `Bearer ${cloud.publishableKey}`
        },
        body: JSON.stringify({ action: "noop" })
      });
      cloudBackendReady = response.status !== 404;
    } catch {
      cloudBackendReady = false;
    }
    updateCloudStatus();
  }

  function renderInbox(files) {
    const container = $("#inbox-files");
    container.replaceChildren();
    if (!files.length) {
      const empty = document.createElement("p");
      empty.className = "inbox-empty";
      empty.textContent = "今天还没有上传文件。";
      container.append(empty);
      return;
    }
    files.forEach((file) => {
      const row = document.createElement("div");
      row.className = "uploaded-file-row";
      const label = document.createElement("label");
      label.className = "uploaded-file-select";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.dataset.inboxFile = file.path;
      checkbox.dataset.fileName = file.file_name;
      checkbox.dataset.pages = String(file.page_count);
      checkbox.dataset.pageNote = file.page_note;
      checkbox.dataset.size = String(file.file_size);
      checkbox.checked = selectedFileIds.has(file.path);
      const details = document.createElement("span");
      details.className = "uploaded-file-details";
      const name = document.createElement("strong");
      name.textContent = file.file_name;
      details.append(name);
      label.append(checkbox, details);

      const actions = document.createElement("span");
      actions.className = "uploaded-file-actions";
      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.className = "file-action file-remove";
      deleteButton.dataset.inboxAction = "delete";
      deleteButton.dataset.path = file.path;
      deleteButton.textContent = "删除";
      actions.append(deleteButton);
      row.append(label, actions);
      container.append(row);
    });
  }

  async function refreshInbox(pin) {
    setInboxStatus("正在读取今日收件箱…");
    try {
      const result = await cloudJson("inbox", { pin, operation: "list" });
      renderInbox(result.files);
      setInboxStatus(`今日 ${result.files.length} 个文件 · 仅显示文件名，不提供预览或下载`);
    } catch (error) {
      setInboxStatus(error.message, true);
      throw error;
    }
  }

  function setupControls() {
    const quantitySelect = $("#quantity");
    for (let count = 1; count <= 100; count += 1) {
      const option = document.createElement("option");
      option.value = String(count);
      option.textContent = `${count} 份`;
      quantitySelect.append(option);
    }

    const paperSelect = $("#paper-type");
    paperSelect.append(...buildSelectOptions(pricing.papers, (item) => `${item.name} · ${money(item.pricePerSheet)}/张`));
    paperSelect.value = "a4-standard";
    $("#inventory-paper").append(...buildSelectOptions(pricing.papers, (item) => item.name));

    const inkOptions = $("#ink-options");
    pricing.inks.forEach((ink, index) => {
      const label = document.createElement("label");
      label.className = "segment";
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "ink";
      input.value = ink.id;
      input.checked = index === 0;
      const span = document.createElement("span");
      span.textContent = ink.name;
      label.append(input, span);
      inkOptions.append(label);
    });

    const supplyOptions = $("#supply-options");
    pricing.supplies.forEach((supply) => {
      const row = document.createElement("label");
      row.className = "supply-row";
      const details = document.createElement("span");
      details.className = "supply-details";
      const name = document.createElement("strong");
      name.textContent = supply.name;
      const rate = document.createElement("small");
      rate.textContent = `${money(supply.pricePerUnit)} / ${supply.unit}`;
      details.append(name, rate);

      const select = document.createElement("select");
      select.id = `supply-${supply.id}`;
      select.setAttribute("aria-label", `${supply.name}数量`);
      for (let count = 0; count <= 20; count += 1) {
        const option = document.createElement("option");
        option.value = String(count);
        option.textContent = count === 0 ? "不需要" : `${count} ${supply.unit}`;
        select.append(option);
      }
      row.append(details, select);
      supplyOptions.append(row);
    });
  }

  function matchedRule(description) {
    const normalized = description.toLowerCase();
    return keywordRules
      .flatMap((rule) => rule.words
        .filter((word) => normalized.includes(word))
        .map((word) => ({ rule, word })))
      .sort((left, right) => right.word.length - left.word.length)[0]?.rule || null;
  }

  function renderKeywordHint() {
    const hint = $("#keyword-hint");
    const description = $("#print-description").value.trim();
    hint.replaceChildren();
    const icon = document.createElement("span");
    icon.className = "hint-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = "✦";
    hint.append(icon);
    if (!description) {
      hint.classList.remove("hint-matched");
      hint.append(document.createTextNode("输入内容后，这里会显示关键词建议"));
      return;
    }

    const rule = matchedRule(description);
    const message = document.createElement("span");
    if (rule) {
      const currentValues = getFormValues();
      const recommendedValues = {
        ...currentValues,
        paper: autoMatchSummary.some((item) => item.includes("纸"))
          ? currentValues.paper
          : pricing.papers.find((item) => item.id === rule.paperId),
        ink: autoMatchSummary.some((item) => item.endsWith("打印"))
          ? currentValues.ink
          : pricing.inks.find((item) => item.id === rule.inkId),
        supplies: []
      };
      const recommendedEstimate = calculate(recommendedValues);
      const heading = document.createElement("strong");
      heading.textContent = `关键词提示：${rule.label}`;
      const suggestion = document.createElement("span");
      suggestion.textContent = `${rule.suggestion}。建议价约 ${money(recommendedEstimate.total)}（按当前数量、页数和单双面，不含耗材）。`;
      const note = document.createElement("span");
      note.textContent = autoMatchSummary.length
        ? `已按本地关键词规则自动识别并设置：${autoMatchSummary.join("、")}；未接入 DeepSeek/在线 AI，可在下方手动调整。`
        : "内容识别基于本地关键词规则，未接入 DeepSeek/在线 AI；可随时手动调整。";
      message.append(heading, document.createElement("br"), suggestion, document.createElement("br"), note);
      hint.classList.add("hint-matched");
    } else {
      const heading = document.createElement("strong");
      heading.textContent = autoMatchSummary.length ? `已识别：${autoMatchSummary.join("、")}` : "暂未匹配常见关键词";
      const note = document.createElement("span");
      note.textContent = "识别依据本地规则；未提及的选项保持原样，也可手动调整。";
      message.append(heading, document.createElement("br"), note);
      hint.classList.remove("hint-matched");
    }
    hint.append(message);
  }

  function renderEstimate() {
    const values = getFormValues();
    const result = calculate(values);
    $("#estimate-total").textContent = money(result.total);
    const breakdown = $("#estimate-breakdown");
    breakdown.replaceChildren();
    const rows = [
      [`纸张 ${values.paper.name}`, `${result.paperSheets} 张 × ${money(values.paper.pricePerSheet)}`, result.paperCost],
      [`${values.ink.name}打印 · ${values.doubleSided ? "双面" : "单面"}`, `${result.printedPages} 面 × ${money(values.ink.pricePerSide)}`, result.printCost]
    ];
    values.supplies.forEach((selected) => {
      const supply = pricing.supplies.find((item) => item.id === selected.id);
      rows.push([supply.name, `${selected.quantity} ${supply.unit} × ${money(supply.pricePerUnit)}`, selected.quantity * supply.pricePerUnit]);
    });
    rows.forEach(([label, detail, amount]) => {
      const row = document.createElement("div");
      row.className = "breakdown-row";
      const left = document.createElement("span");
      const labelText = document.createElement("strong");
      labelText.textContent = label;
      const detailText = document.createElement("small");
      detailText.textContent = detail;
      left.append(labelText, detailText);
      const price = document.createElement("strong");
      price.textContent = money(amount);
      row.append(left, price);
      breakdown.append(row);
    });
    $("#add-order").disabled = result.total <= 0;
    updatePageEstimate();
  }

  function dateLabel(date, includeWeekday) {
    const parsed = new Date(`${date}T12:00:00`);
    const options = { year: "numeric", month: "long", day: "numeric" };
    if (includeWeekday) options.weekday = "long";
    return new Intl.DateTimeFormat("zh-CN", options).format(parsed);
  }

  function updateTodayLabel() {
    $("#today-label").textContent = dateLabel(localDateKey(new Date()), true);
  }

  function refreshDatePicker() {
    const picker = $("#ledger-date");
    const dates = Object.keys(state.days).sort((a, b) => b.localeCompare(a));
    if (!dates.includes(selectedDate)) dates.unshift(selectedDate);
    const options = dates.map((date) => {
      const option = document.createElement("option");
      option.value = date;
      option.textContent = date === localDateKey(new Date()) ? `今天 · ${date}` : dateLabel(date, false);
      return option;
    });
    picker.replaceChildren(...options);
    picker.value = selectedDate;
  }

  function summarize(day) {
    return day.orders.reduce((summary, order) => {
      summary.sales += order.total;
      summary.orders += 1;
      summary.printedPages += order.printedPages;
      summary.paperSheets += order.paperSheets;
      summary.papers[order.paperName] = (summary.papers[order.paperName] || 0) + order.paperSheets;
      order.supplies.forEach((item) => {
        const supply = pricing.supplies.find((candidate) => candidate.id === item.id);
        const key = `${supply.name}（${supply.unit}）`;
        summary.supplies[key] = (summary.supplies[key] || 0) + item.quantity;
      });
      return summary;
    }, { sales: 0, orders: 0, printedPages: 0, paperSheets: 0, papers: {}, supplies: {} });
  }

  function renderLedger() {
    refreshDatePicker();
    const day = state.days[selectedDate] || createDay();
    const summary = summarize(day);
    $("#stat-sales").textContent = money(summary.sales);
    $("#stat-orders").textContent = String(summary.orders);
    $("#stat-pages").textContent = String(summary.printedPages);
    $("#order-count-label").textContent = `${summary.orders} 笔`;
    $("#order-list-title").textContent = selectedDate === localDateKey(new Date()) ? "订单明细" : `${dateLabel(selectedDate, false)} · 订单`;
    $("#empty-ledger").hidden = day.orders.length > 0;
    const list = $("#order-list");
    list.replaceChildren();
    [...day.orders].reverse().forEach((order) => {
      const item = document.createElement("li");
      item.className = "order-card";
      const top = document.createElement("div");
      top.className = "order-card-top";
      const title = document.createElement("strong");
      title.textContent = order.description || "未填写打印内容";
      const total = document.createElement("strong");
      total.className = "order-total";
      total.textContent = money(order.total);
      top.append(title, total);
      const details = document.createElement("p");
      const pagesPerSet = order.pagesPerSet || order.pagesPerCopy || 1;
      const documentNames = (order.documents || []).map((file) => file.name).join("、");
      details.textContent = `${order.quantity} 份 · 每份约 ${pagesPerSet} 页${documentNames ? ` · ${documentNames}` : ""} · ${order.paperName} · ${order.inkName} ${order.doubleSided ? "双面" : "单面"}`;
      const meta = document.createElement("div");
      meta.className = "order-meta";
      const time = document.createElement("span");
      time.textContent = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit" }).format(new Date(order.createdAt));
      const print = document.createElement("span");
      print.textContent = `${order.printedPages} 印刷面`;
      meta.append(time, print);
      if (order.supplies.length) {
        const tags = document.createElement("div");
        tags.className = "order-tags";
        order.supplies.forEach((selected) => {
          const supply = pricing.supplies.find((candidate) => candidate.id === selected.id);
          const tag = document.createElement("span");
          tag.textContent = `${supply.name} × ${selected.quantity}`;
          tags.append(tag);
        });
        item.append(top, details, meta, tags);
      } else {
        item.append(top, details, meta);
      }
      list.append(item);
    });
    renderCloseout(day, summary);
  }

  function renderCloseout(day, summary) {
    const supplies = $("#consumables-summary");
    supplies.replaceChildren();
    const entries = [
      ...Object.entries(summary.papers).map(([name, count]) => [`${name} 用纸`, `${count} 张`]),
      ...Object.entries(summary.supplies)
    ];
    if (!entries.length) {
      const empty = document.createElement("p");
      empty.className = "consumables-empty";
      empty.textContent = "暂无耗材用量，添加订单后自动汇总";
      supplies.append(empty);
    } else {
      entries.forEach(([label, count]) => {
        const row = document.createElement("div");
        row.className = "consumable-row";
        const name = document.createElement("span");
        name.textContent = label;
        const amount = document.createElement("strong");
        amount.textContent = String(count);
        row.append(name, amount);
        supplies.append(row);
      });
    }

    const latestCloseout = day.closeouts[day.closeouts.length - 1];
    const hasChanges = latestCloseout && day.orders.length !== latestCloseout.orders;
    const status = $("#closeout-status");
    if (latestCloseout && !hasChanges) {
      status.textContent = "已日结";
      status.className = "status-pill status-done";
      $("#last-closeout").textContent = `最近日结 ${new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit" }).format(new Date(latestCloseout.closedAt))}`;
    } else if (latestCloseout && hasChanges) {
      status.textContent = "有新订单";
      status.className = "status-pill status-pending";
      $("#last-closeout").textContent = "日结后已新增订单，请重新日结";
    } else {
      status.textContent = "待日结";
      status.className = "status-pill";
      $("#last-closeout").textContent = "日结记录会保存在此设备";
    }

    const isToday = selectedDate === localDateKey(new Date());
    $("#closeout-button").hidden = !isToday;
    $("#closeout-button").textContent = latestCloseout && !hasChanges ? "再次保存日结" : "完成今日日结";
    $("#closeout-button").disabled = !summary.orders;
  }

  function addOrder() {
    if (selectedDate !== localDateKey(new Date())) {
      showNotice("历史日期账单为只读，请切换到今天再添加订单。", "error");
      return;
    }
    const values = getFormValues();
    const result = calculate(values);
    if (result.total <= 0) return;
    const currentStock = state.paperInventory[values.paper.id];
    if (result.paperSheets > currentStock) {
      showNotice(`${values.paper.name}库存不足：剩余 ${currentStock} 张，本单需要 ${result.paperSheets} 张。`, "error");
      return;
    }
    const rule = matchedRule(values.description);
    const order = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: new Date().toISOString(),
      description: values.description || values.documents.map((file) => file.name).join("、"),
      quantity: values.quantity,
      pagesPerSet: values.pagesPerSet,
      documents: values.documents.map((file) => ({ id: file.id, name: file.name, pages: file.pages })),
      paperId: values.paper.id,
      paperName: values.paper.name,
      inkId: values.ink.id,
      inkName: values.ink.name,
      doubleSided: values.doubleSided,
      supplies: values.supplies,
      keywordHint: rule ? rule.label : "",
      printedPages: result.printedPages,
      paperSheets: result.paperSheets,
      total: result.total
    };
    const day = dayFor(selectedDate);
    day.orders.push(order);
    state.paperInventory[values.paper.id] = currentStock - result.paperSheets;
    persistState();
    selectedFileIds = new Set();
    renderUploadedFiles();
    renderLedger();
    renderPaperInventory();
    showNotice(`已将 ${money(order.total)} 加入今日账单。`, "success");
    if (currentStock >= 50 && state.paperInventory[values.paper.id] < 50) {
      showNotice(`请及时补充${values.paper.name}，当前剩余 ${state.paperInventory[values.paper.id]} 张。`, "error");
    }
    $("#print-description").value = "";
    $("#quantity").value = "1";
    $("#paper-type").value = "a4-standard";
    $('input[name="ink"][value="mono"]').checked = true;
    $('input[name="sides"][value="single"]').checked = true;
    pricing.supplies.forEach((supply) => { $(`#supply-${supply.id}`).value = "0"; });
    renderKeywordHint();
    renderEstimate();
  }

  function saveCloseout() {
    if (selectedDate !== localDateKey(new Date())) return;
    const day = dayFor(selectedDate);
    const summary = summarize(day);
    if (!summary.orders) return;
    day.closeouts.push({
      closedAt: new Date().toISOString(),
      orders: summary.orders,
      sales: summary.sales,
      printedPages: summary.printedPages,
      paperSheets: summary.paperSheets,
      supplies: summary.supplies,
      papers: summary.papers
    });
    persistState();
    renderLedger();
    showNotice("日结已保存到本设备，可在日期选择器中查看历史账单。", "success");
  }

  function showNotice(message, type) {
    const notice = $("#notice");
    notice.textContent = message;
    notice.className = `notice notice-${type || "info"}`;
    notice.hidden = false;
    window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => { notice.hidden = true; }, 5000);
  }

  function checkDateRollover() {
    const today = localDateKey(new Date());
    if (today !== activeDate) {
      activeDate = today;
      selectedDate = activeDate;
      dayFor(today);
      persistState();
      updateTodayLabel();
      renderLedger();
      showNotice("日期已更新，已切换到新的一天；之前的账单仍保留在历史记录中。", "info");
    }
    const todayForFiles = chinaDateKey(new Date());
    if (todayForFiles !== activeFileDate) {
      activeFileDate = todayForFiles;
      uploadedFiles = [];
      selectedFileIds.clear();
      renderUploadedFiles();
      $("#inbox-files").replaceChildren();
      setInboxStatus("已切换到中国时区新的一天。重新打开收件箱查看今日文件；过期文件由云端自动清理。");
      renderEstimate();
      renderKeywordHint();
    }
  }

  function initializeFileControls() {
    $("#upload-consent").addEventListener("change", updateUploadAvailability);
    $("#file-picker").addEventListener("change", handleFileSelection);
    $("#uploaded-files").addEventListener("change", (event) => {
      const checkbox = event.target.closest("input[data-file-id]");
      if (!checkbox) return;
      if (checkbox.checked) selectedFileIds.add(checkbox.dataset.fileId);
      else selectedFileIds.delete(checkbox.dataset.fileId);
      renderUploadedFiles();
      renderEstimate();
      renderKeywordHint();
    });
    $("#uploaded-files").addEventListener("click", async (event) => {
      const button = event.target.closest("button[data-action]");
      if (!button) return;
      const file = uploadedFiles.find((item) => item.id === button.dataset.fileId);
      if (!file) return;
      if (button.dataset.action === "deselect") {
        selectedFileIds.delete(file.id);
        renderUploadedFiles();
        renderEstimate();
        renderKeywordHint();
      }
    });
    $("#inbox-open").addEventListener("click", () => {
      const pin = $("#inbox-pin").value;
      if (!pin) {
        setInboxStatus("请输入店主 PIN 码查看已上传文件名。", true);
        return;
      }
      refreshInbox(pin).catch(() => {});
    });
    $("#inbox-files").addEventListener("click", async (event) => {
      const button = event.target.closest("button[data-inbox-action]");
      if (!button) return;
      const action = button.dataset.inboxAction;
      const path = button.dataset.path;
      const pin = $("#inbox-pin").value;
      if (!pin) {
        setInboxStatus("请输入店主 PIN 后再操作。", true);
        return;
      }
      try {
        if (action === "delete") {
          await cloudJson("inbox", { pin, operation: "delete", path });
          await refreshInbox(pin);
          uploadedFiles = uploadedFiles.filter((file) => file.id !== path);
          selectedFileIds.delete(path);
          renderUploadedFiles();
          renderEstimate();
        }
      } catch (error) {
        setInboxStatus(error.message, true);
      }
    });
    $("#inbox-files").addEventListener("change", (event) => {
      const checkbox = event.target.closest("input[data-inbox-file]");
      if (!checkbox) return;
      const fileId = checkbox.dataset.inboxFile;
      if (checkbox.checked && !uploadedFiles.some((file) => file.id === fileId)) {
        uploadedFiles.push({
          id: fileId,
          path: fileId,
          name: checkbox.dataset.fileName,
          pages: Number(checkbox.dataset.pages) || 1,
          pageNote: checkbox.dataset.pageNote,
          dateKey: chinaDateKey(new Date()),
          size: Number(checkbox.dataset.size) || 0
        });
      }
      if (checkbox.checked) selectedFileIds.add(fileId);
      else selectedFileIds.delete(checkbox.dataset.inboxFile);
      renderUploadedFiles();
      renderEstimate();
      renderKeywordHint();
    });
  }

  async function initialize() {
    if (uploadOnlyMode) {
      document.body.classList.add("upload-mode");
      document.title = "扫码上传文件 · 小店打印台";
      $("#upload-title").textContent = "选择要打印的文件";
      $("#upload-instructions").textContent = "扫码已打开上传页。先确认文件授权说明，再点按钮从手机选择文件。";
      $("#choose-files").firstChild.textContent = "从手机选择文件 ";
      $("#upload-mode-back").hidden = false;
    }
    setupControls();
    state = loadState();
    initializePaperInventory();
    dayFor(selectedDate);
    persistState();
    renderPaperInventory();
    updateTodayLabel();
    activeFileDate = chinaDateKey(new Date());
    updateCloudStatus();
    probeCloudBackend();
    setInboxStatus(cloudBackendReady ? "请输入店主 PIN 码查看已上传文件名；文件仅显示名称，不提供预览或下载。" : (cloudConfigured ? "云端后端待部署，暂不能查看收件箱。" : "云端服务尚未配置。"));
    renderKeywordHint();
    renderEstimate();
    renderLedger();
    initializeFileControls();
    if (uploadOnlyMode) $("#choose-files").focus({ preventScroll: true });

    form.addEventListener("input", (event) => {
      if (event.target.id === "print-description") applyTextMatches();
      renderEstimate();
      renderKeywordHint();
    });
    form.addEventListener("change", () => {
      renderEstimate();
      renderKeywordHint();
    });
    $("#add-order").addEventListener("click", addOrder);
    $("#inventory-restock").addEventListener("click", () => {
      const paperId = $("#inventory-paper").value;
      const quantity = Number($("#inventory-restock-quantity").value);
      const paper = pricing.papers.find((item) => item.id === paperId);
      if (!paper || !Number.isSafeInteger(quantity) || quantity <= 0) {
        showNotice("请输入有效的补充张数。", "error");
        return;
      }
      state.paperInventory[paperId] += quantity;
      persistState();
      renderPaperInventory();
      showNotice(`已补充${paper.name} ${quantity} 张。`, "success");
    });
    $("#print-order").addEventListener("click", () => {
      window.alert("打印成功，请到打印机前等待取件！");
    });
    $("#closeout-button").addEventListener("click", saveCloseout);
    $("#ledger-date").addEventListener("change", (event) => {
      selectedDate = event.target.value;
      renderLedger();
    });
    window.addEventListener("focus", checkDateRollover);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) checkDateRollover();
    });
    window.setInterval(checkDateRollover, 60000);
  }

  initialize().catch((error) => {
    showNotice(`原型初始化失败：${error.message}`, "error");
  });
})();
