(function () {
  "use strict";

  const pricing = window.PRINT_SHOP_PRICING;
  const STORAGE_KEY = "print-shop-desk-v1";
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
  let selectedDate = activeDate;
  let noticeTimer;

  function localDateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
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

  function dayFor(date) {
    if (!state.days[date]) state.days[date] = createDay();
    return state.days[date];
  }

  function money(amount) {
    return new Intl.NumberFormat("zh-CN", { style: "currency", currency: pricing.currency }).format(amount);
  }

  function getFormValues() {
    const quantity = Number($("#quantity").value);
    const pagesPerCopy = Number($("#pages-per-copy").value);
    const paper = pricing.papers.find((item) => item.id === $("#paper-type").value);
    const ink = pricing.inks.find((item) => item.id === $('input[name="ink"]:checked').value);
    const doubleSided = $('input[name="sides"]:checked').value === "double";
    const supplies = pricing.supplies.map((item) => ({
      id: item.id,
      quantity: Number($(`#supply-${item.id}`).value)
    })).filter((item) => item.quantity > 0);

    return {
      description: $("#print-description").value.trim(),
      quantity,
      pagesPerCopy,
      paper,
      ink,
      doubleSided,
      supplies
    };
  }

  function calculate(values) {
    const printedPages = values.quantity * values.pagesPerCopy;
    const paperSheets = values.quantity * (values.doubleSided ? Math.ceil(values.pagesPerCopy / 2) : values.pagesPerCopy);
    const paperCost = paperSheets * values.paper.pricePerSheet;
    const printCost = printedPages * values.ink.pricePerSide;
    const supplyCost = values.supplies.reduce((total, selected) => {
      const supply = pricing.supplies.find((item) => item.id === selected.id);
      return total + selected.quantity * supply.pricePerUnit;
    }, 0);
    return {
      printedPages,
      paperSheets,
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

  function setupControls() {
    const quantitySelect = $("#quantity");
    for (let count = 1; count <= 100; count += 1) {
      const option = document.createElement("option");
      option.value = String(count);
      option.textContent = `${count} ${count === 1 ? "份 / 张" : "份 / 张"}`;
      quantitySelect.append(option);
    }

    const paperSelect = $("#paper-type");
    paperSelect.append(...buildSelectOptions(pricing.papers, (item) => `${item.name} · ${money(item.pricePerSheet)}/张`));
    paperSelect.value = "a4-standard";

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
    return keywordRules.find((rule) => rule.words.some((word) => normalized.includes(word))) || null;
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
      const recommendedValues = {
        ...getFormValues(),
        paper: pricing.papers.find((item) => item.id === rule.paperId),
        ink: pricing.inks.find((item) => item.id === rule.inkId),
        supplies: []
      };
      const recommendedEstimate = calculate(recommendedValues);
      const heading = document.createElement("strong");
      heading.textContent = `关键词提示：${rule.label}`;
      const suggestion = document.createElement("span");
      suggestion.textContent = `${rule.suggestion}。建议价约 ${money(recommendedEstimate.total)}（按当前数量、页数和单双面，不含耗材）。`;
      const note = document.createElement("span");
      note.textContent = "此估价仅供参考，不会自动修改手动选项；下方报价按实际选择计算。";
      message.append(heading, document.createElement("br"), suggestion, document.createElement("br"), note);
      hint.classList.add("hint-matched");
    } else {
      const heading = document.createElement("strong");
      heading.textContent = "暂未匹配常见关键词";
      const note = document.createElement("span");
      note.textContent = "请按顾客需求手动选择纸张和打印方式；下方价格按当前选项估算。";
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
      details.textContent = `${order.quantity} 份 · 每份 ${order.pagesPerCopy} 页 · ${order.paperName} · ${order.inkName} ${order.doubleSided ? "双面" : "单面"}`;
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
    const rule = matchedRule(values.description);
    const order = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: new Date().toISOString(),
      description: values.description,
      quantity: values.quantity,
      pagesPerCopy: values.pagesPerCopy,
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
    persistState();
    renderLedger();
    showNotice(`已将 ${money(order.total)} 加入今日账单。`, "success");
    $("#print-description").value = "";
    $("#quantity").value = "1";
    $("#pages-per-copy").value = "1";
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
  }

  function initialize() {
    setupControls();
    state = loadState();
    dayFor(selectedDate);
    persistState();
    updateTodayLabel();
    renderKeywordHint();
    renderEstimate();
    renderLedger();

    form.addEventListener("input", () => {
      renderEstimate();
      renderKeywordHint();
    });
    form.addEventListener("change", () => {
      renderEstimate();
      renderKeywordHint();
    });
    $("#add-order").addEventListener("click", addOrder);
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

  initialize();
})();
