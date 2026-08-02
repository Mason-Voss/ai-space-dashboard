(function () {
  "use strict";

  var POLL_MS = 5000;
  var REQUEST_TIMEOUT_MS = 4200;
  var MAX_HOME_PROJECTS = 9;
  var MAX_HOME_EVENTS = 3;
  var requestInFlight = false;
  var themeMode = "auto";
  var hasLoaded = false;
  var latestPayload = {};
  var latestProjects = [];
  var homeProjects = [];
  var latestEvents = [];
  var payloadReceivedAt = 0;
  var lastFocusedNode = null;
  var eventFilterPeriod = "today";
  var eventFilterProject = "";
  var selectedEventId = "";

  function verifiedProject(project) {
    return project && project.pulse_available === true;
  }

  function isManagedProject(project) {
    return !!project;
  }

  function verifiedProjectText(project, paths, fallback) {
    return verifiedProject(project) ? pick(project, paths, fallback) : "待核验";
  }

  function byId(id) {
    return document.getElementById(id);
  }

  function isObject(value) {
    return value !== null && typeof value === "object" && Object.prototype.toString.call(value) !== "[object Array]";
  }

  function isArray(value) {
    return Object.prototype.toString.call(value) === "[object Array]";
  }

  function clearNode(node) {
    while (node && node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function make(tag, className, text) {
    var node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (typeof text !== "undefined" && text !== null) {
      node.textContent = String(text);
    }
    return node;
  }

  function addClass(node, name) {
    if (!node || (" " + node.className + " ").indexOf(" " + name + " ") !== -1) {
      return;
    }
    node.className = node.className ? node.className + " " + name : name;
  }

  function removeClass(node, name) {
    if (!node) {
      return;
    }
    node.className = (" " + node.className + " ").replace(" " + name + " ", " ").replace(/^\s+|\s+$/g, "");
  }

  function readPath(object, path) {
    var parts = String(path).split(".");
    var current = object;
    var index;
    for (index = 0; index < parts.length; index += 1) {
      if (current === null || typeof current === "undefined" || (typeof current !== "object" && typeof current !== "function")) {
        return undefined;
      }
      current = current[parts[index]];
    }
    return current;
  }

  function pick(object, paths, fallback) {
    var index;
    var value;
    paths = isArray(paths) ? paths : [paths];
    for (index = 0; index < paths.length; index += 1) {
      value = readPath(object, paths[index]);
      if (value !== null && typeof value !== "undefined" && value !== "") {
        return value;
      }
    }
    return fallback;
  }

  function safeText(value, fallback) {
    if (value === null || typeof value === "undefined" || value === "") {
      return typeof fallback === "undefined" ? "--" : String(fallback);
    }
    return String(value);
  }

  function numberValue(value) {
    var parsed;
    if (typeof value === "number" && isFinite(value)) {
      return value;
    }
    if (typeof value === "string" && value.replace(/^\s+|\s+$/g, "") !== "") {
      parsed = Number(value.replace(/,/g, "").replace(/%$/, ""));
      return isFinite(parsed) ? parsed : null;
    }
    return null;
  }

  function countValue(value) {
    var numeric = numberValue(value);
    return numeric === null ? null : Math.max(0, Math.round(numeric));
  }

  function pad(value) {
    value = String(value);
    return value.length < 2 ? "0" + value : value;
  }

  function fullDateTime(date) {
    var weekdays = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
    return date.getFullYear() + "年" + (date.getMonth() + 1) + "月" + date.getDate() + "日 " +
      weekdays[date.getDay()] + " " + pad(date.getHours()) + ":" + pad(date.getMinutes()) + ":" + pad(date.getSeconds());
  }

  function parsedDate(value) {
    var date;
    if (value instanceof Date) {
      return isNaN(value.getTime()) ? null : value;
    }
    if (typeof value === "number") {
      date = new Date(value < 100000000000 ? value * 1000 : value);
      return isNaN(date.getTime()) ? null : date;
    }
    if (!value) {
      return null;
    }
    date = new Date(value);
    return isNaN(date.getTime()) ? null : date;
  }

  function shortDateTime(value) {
    var date = parsedDate(value);
    if (!date) {
      return "时间未知";
    }
    return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) + " " +
      pad(date.getHours()) + ":" + pad(date.getMinutes()) + ":" + pad(date.getSeconds());
  }

  function homeEventTime(value) {
    var date = parsedDate(value);
    return date ? pad(date.getHours()) + ":" + pad(date.getMinutes()) : "--:--";
  }

  function sameLocalDay(left, right) {
    return left && right && left.getFullYear() === right.getFullYear() && left.getMonth() === right.getMonth() && left.getDate() === right.getDate();
  }

  function relativeSeconds(seconds) {
    if (seconds === null || typeof seconds === "undefined" || !isFinite(seconds) || seconds < 0) {
      return "时间未知";
    }
    seconds = Math.floor(seconds);
    if (seconds < 5) {
      return "刚刚";
    }
    if (seconds < 60) {
      return seconds + "秒前";
    }
    if (seconds < 3600) {
      return Math.floor(seconds / 60) + "分钟前";
    }
    if (seconds < 86400) {
      return Math.floor(seconds / 3600) + "小时前";
    }
    return Math.floor(seconds / 86400) + "天前";
  }

  function relativeTime(value) {
    var date = parsedDate(value);
    if (!date) {
      return "时间未知";
    }
    return relativeSeconds(Math.max(0, (new Date().getTime() - date.getTime()) / 1000));
  }

  function decimal(value, digits) {
    var rounded;
    if (!isFinite(value)) {
      return "--";
    }
    rounded = Number(value.toFixed(digits));
    return String(rounded);
  }

  function formatPercent(value) {
    var numeric = numberValue(value);
    if (numeric === null) {
      return "--";
    }
    return decimal(numeric, numeric >= 10 ? 0 : 1) + "%";
  }

  function formatBytes(value) {
    var numeric = numberValue(value);
    var units = ["B", "KB", "MB", "GB", "TB", "PB"];
    var index = 0;
    var absolute;
    if (numeric === null) {
      return typeof value === "string" && value ? value : "--";
    }
    absolute = Math.abs(numeric);
    while (absolute >= 1024 && index < units.length - 1) {
      absolute /= 1024;
      numeric /= 1024;
      index += 1;
    }
    return decimal(numeric, index >= 3 ? 2 : (index >= 2 ? 1 : 0)) + units[index];
  }

  function formatStorageBytes(value) {
    var numeric = numberValue(value);
    var units = ["B", "KB", "MB", "GB", "TB", "PB"];
    var index = 0;
    var absolute;
    if (numeric === null) {
      return typeof value === "string" && value ? value : "--";
    }
    absolute = Math.abs(numeric);
    while (absolute >= 1000 && index < units.length - 1) {
      absolute /= 1000;
      numeric /= 1000;
      index += 1;
    }
    return decimal(numeric, index >= 3 ? 2 : (index >= 2 ? 1 : 0)) + units[index];
  }

  function formatSignedBytes(value) {
    var numeric = numberValue(value);
    if (numeric === null) {
      return "--";
    }
    return (numeric > 0 ? "+" : "") + formatBytes(numeric);
  }

  function formatSignedStorageBytes(value) {
    var numeric = numberValue(value);
    if (numeric === null) {
      return "--";
    }
    return (numeric > 0 ? "+" : "") + formatStorageBytes(numeric);
  }

  function formatRate(value) {
    var numeric = numberValue(value);
    return numeric === null ? "--" : formatBytes(numeric) + "/秒";
  }

  function formatStorageRate(value) {
    var numeric = numberValue(value);
    return numeric === null ? "--" : formatStorageBytes(numeric) + "/秒";
  }

  function formatDuration(value) {
    var seconds = numberValue(value);
    var days;
    var hours;
    var minutes;
    if (seconds === null || seconds < 0) {
      return typeof value === "string" && value ? value : "--";
    }
    seconds = Math.floor(seconds);
    days = Math.floor(seconds / 86400);
    hours = Math.floor((seconds % 86400) / 3600);
    minutes = Math.floor((seconds % 3600) / 60);
    if (days > 0) {
      return days + "天" + hours + "小时";
    }
    if (hours > 0) {
      return hours + "小时" + minutes + "分";
    }
    if (minutes > 0) {
      return minutes + "分钟";
    }
    return seconds + "秒";
  }

  function sanitizeHome(value) {
    var text = safeText(value, "");
    var replacements = [
      [/UUID\s*Match/gi, "设备身份正常"],
      [/Control\s*Plane/gi, "工作台"],
      [/Meta\s*Project/gi, "总览"],
      [/Registry/gi, "项目资料"],
      [/Revision/gi, "资料版本"],
      [/Snapshot/gi, "数据"],
      [/Heartbeat/gi, "任务响应"],
      [/Payload/gi, "数据内容"],
      [/Canonical/gi, "正式"],
      [/Route/gi, "仪表盘连接"],
      [/\bHash\b/gi, "资料指纹"],
      [/\bAPI\b/gi, "数据连接"],
      [/\bUUID\b/gi, "设备身份"],
      [/快照/g, "数据"],
      [/路由/g, "连接"],
      [/心跳/g, "任务响应"]
    ];
    var index;
    for (index = 0; index < replacements.length; index += 1) {
      text = text.replace(replacements[index][0], replacements[index][1]);
    }
    return text;
  }

  function normalizeLevel(value) {
    var text = String(value || "").toLowerCase();
    if (/high_risk|critical|danger|severe|red|严重|高风险|异常/.test(text)) {
      return "danger";
    }
    if (/pressure_high|needs_attention|attention|elevated|warning|warn|yellow|blocked|偏高|需关注|压力/.test(text)) {
      return "warning";
    }
    if (/busy_normal|busy|working|running|active|in_progress|blue|忙碌|进行中/.test(text)) {
      return "busy";
    }
    if (/healthy|normal|good|green|ok|passed|complete|completed|健康|正常|通过|完成/.test(text)) {
      return "good";
    }
    return "unknown";
  }

  function setLevel(node, level) {
    var levels = ["good", "busy", "warning", "danger", "unknown"];
    var index;
    if (!node) {
      return;
    }
    for (index = 0; index < levels.length; index += 1) {
      removeClass(node, "status-" + levels[index]);
    }
    addClass(node, "status-" + (level || "unknown"));
  }

  function healthLabelFor(raw) {
    var text = String(raw || "").toLowerCase();
    if (/busy_normal|busy/.test(text)) {
      return "忙碌但正常";
    }
    if (/pressure_high|elevated/.test(text)) {
      return "压力偏高";
    }
    if (/needs_attention|attention/.test(text)) {
      return "需要关注";
    }
    if (/high_risk|critical|red/.test(text)) {
      return "高风险";
    }
    if (/healthy|normal|green|good/.test(text)) {
      return "健康";
    }
    if (/unavailable|unknown|none/.test(text) || !text) {
      return "数据不可用";
    }
    return sanitizeHome(raw);
  }

  function projectStatus(project) {
    var raw = pick(project, ["status", "state", "overall_health", "dashboard_status"], "unknown");
    var text = String(raw || "").toLowerCase();
    if (project.blocked === true || /blocked|阻断/.test(text)) {
      return { label: "需要关注", level: "warning" };
    }
    if (/in_progress|running|working|active|doing|进行/.test(text)) {
      return { label: "进行中", level: "busy" };
    }
    if (/complete|completed|done|passed|完成|通过/.test(text)) {
      return { label: "已有成果", level: "good" };
    }
    if (/attention|warning|risk|yellow|需关注|风险/.test(text)) {
      return { label: "需要关注", level: "warning" };
    }
    if (/failed|error|red|失败|异常/.test(text)) {
      return { label: "存在风险", level: "danger" };
    }
    if (/waiting|paused|idle|pending|等待|暂停|空闲/.test(text)) {
      return { label: "等待中", level: "unknown" };
    }
    return { label: "状态待更新", level: normalizeLevel(raw) };
  }

  function projectDifficulty(project) {
    var score = 0;
    var status = String(pick(project, ["status", "state", "lifecycle"], "")).toLowerCase();
    var nextStep = pick(project, ["next_step", "next_action"], null);
    var currentWork = pick(project, ["current_work", "current_task"], null);
    var result = pick(project, ["latest_result", "last_result"], null);
    if (project.blocked === true || /blocked|阻断|failed|error|失败|异常/.test(status)) { score += 4; }
    if (project.pulse_available === false || /candidate|待登记|incubation/.test(String(pick(project, ["registration_state", "lifecycle", "stage"], "")).toLowerCase())) { score += 2; }
    if (!nextStep) { score += 2; }
    if (!currentWork || /暂无|等待/.test(String(currentWork))) { score += 1; }
    if (!result) { score += 1; }
    if (score <= 1) { return { key: "easy", label: "容易继续" }; }
    if (score <= 3) { return { key: "medium", label: "可以推进" }; }
    return { key: "hard", label: "推进较难" };
  }

  function projectPriority(project, index) {
    var difficulty = projectDifficulty(project);
    var score = difficulty.key === "easy" ? 30 : (difficulty.key === "medium" ? 15 : 0);
    if (pick(project, ["latest_result", "last_result"], null)) { score += 5; }
    if (pick(project, ["next_step", "next_action"], null)) { score += 4; }
    if (project.pulse_available === true) { score += 3; }
    if (countValue(project.active_task_count) > 0) { score += 2; }
    if (project.blocked === true) { score -= 8; }
    return { score: score, index: index };
  }

  function sortProjectsForHome(projects) {
    return projects.map(function (project, index) {
      return { project: project, order: projectPriority(project, index) };
    }).sort(function (left, right) {
      return right.order.score - left.order.score || left.order.index - right.order.index;
    }).map(function (entry) { return entry.project; });
  }

  function memoryPressureLabel(raw) {
    var text = String(raw || "").toLowerCase();
    if (/severe|critical|red|严重/.test(text)) {
      return "严重压力";
    }
    if (/elevated|high|warning|yellow|明显/.test(text)) {
      return "明显压力";
    }
    if (/mild|light|轻度/.test(text)) {
      return "轻度压力";
    }
    if (/normal|green|healthy|正常/.test(text)) {
      return "正常";
    }
    return raw ? sanitizeHome(raw) : "数据不可用";
  }

  function thermalLabel(raw, limited) {
    var text = String(raw || "").toLowerCase();
    if (limited === true || /critical|thrott|limit|限制/.test(text)) {
      return "系统正在限制性能";
    }
    if (/serious|high|pressure|压力/.test(text)) {
      return "热压力较高";
    }
    if (/fair|warm|偏热/.test(text)) {
      return "偏热";
    }
    if (/normal|nominal|green|正常/.test(text)) {
      return "正常";
    }
    return raw ? sanitizeHome(raw) : "数据不可用";
  }

  function spaceLabel(raw) {
    var text = String(raw || "").toLowerCase();
    if (/high_risk|critical|red|高风险/.test(text)) {
      return "高风险";
    }
    if (/pressure|high|orange|压力偏高/.test(text)) {
      return "压力偏高";
    }
    if (/attention|warning|yellow|tight|需关注|偏紧/.test(text)) {
      return "需关注";
    }
    if (/normal|green|healthy|正常/.test(text)) {
      return "正常";
    }
    return raw ? sanitizeHome(raw) : "状态待更新";
  }

  function eventSort(left, right) {
    var leftDate = parsedDate(pick(left, ["time", "at", "created_at"], null));
    var rightDate = parsedDate(pick(right, ["time", "at", "created_at"], null));
    return (rightDate ? rightDate.getTime() : 0) - (leftDate ? leftDate.getTime() : 0);
  }

  function eventIsCompletion(event) {
    var text = String(pick(event, ["event_type", "type"], ""));
    return /^(任务完成|成果生成|测试通过|completed|done)$/i.test(text);
  }

  function projectName(projectId, fallback) {
    var index;
    for (index = 0; index < latestProjects.length; index += 1) {
      if (String(latestProjects[index].project_id || "") === String(projectId || "")) {
        return safeText(latestProjects[index].display_name, projectId || fallback);
      }
    }
    return safeText(fallback || projectId, "AI Space");
  }

  function inferredActiveTasks() {
    var total = 0;
    var found = false;
    var index;
    var count;
    for (index = 0; index < latestProjects.length; index += 1) {
      count = countValue(latestProjects[index].active_task_count);
      if (count !== null) {
        total += count;
        found = true;
      }
    }
    return found ? total : 0;
  }

  function inferredTodayResults() {
    var now = new Date();
    var count = 0;
    var index;
    var date;
    for (index = 0; index < latestEvents.length; index += 1) {
      date = parsedDate(pick(latestEvents[index], ["time", "at", "created_at"], null));
      if (date && sameLocalDay(date, now) && eventIsCompletion(latestEvents[index])) {
        count += 1;
      }
    }
    return count;
  }

  function renderHeader() {
    var summary = isObject(latestPayload.summary) ? latestPayload.summary : {};
    var health = isObject(latestPayload.health) ? latestPayload.health : {};
    var rawLevel = pick(summary, ["machine_health_level"], pick(health, ["level", "status"], "unavailable"));
    var label = pick(summary, ["machine_health_label"], pick(health, ["label"], healthLabelFor(rawLevel)));
    var active = countValue(pick(summary, ["active_task_count", "running_task_count", "current_task_count"], null));
    var completed = countValue(pick(summary, ["today_completed_count", "today_result_count", "completed_today"], null));
    var attention = countValue(pick(summary, ["attention_count", "risk_count"], null));
    var level = normalizeLevel(rawLevel);
    var machineFresh;
    var riskText;
    if (!hasLoaded) {
      byId("topHealth").textContent = "AI Space：读取中";
      byId("headlineSummary").textContent = "正在读取任务、成果与风险";
      setLevel(byId("topHealth"), "unknown");
      return;
    }
    active = active === null ? inferredActiveTasks() : active;
    completed = completed === null ? inferredTodayResults() : completed;
    attention = attention === null ? (isArray(latestPayload.attention) ? latestPayload.attention.length : 0) : attention;
    machineFresh = freshnessDisplay("machine", 20);
    if (machineFresh.css === "fresh-danger") {
      label = "数据已停更";
      level = "unknown";
    }
    riskText = attention > 0 ? attention + "项需要关注" : "暂无严重风险";
    byId("topHealth").textContent = attention > 0 ? "AI Space：有" + attention + "项需要处理" : "AI Space：运行正常";
    setLevel(byId("topHealth"), attention > 0 ? "warning" : "good");
    byId("headlineSummary").textContent = active + "项任务正在运行 · 今天完成" + completed + "项成果 · " + riskText;
  }

  function freshnessRecord(kind) {
    var freshness = isObject(latestPayload.freshness) ? latestPayload.freshness : {};
    var record;
    var fallbackTime;
    if (kind === "machine") {
      record = pick(freshness, ["machine", "system"], null);
      fallbackTime = pick(latestPayload, ["machine.collected_at", "health.evaluated_at", "generated_at"], null);
    } else if (kind === "projects") {
      record = pick(freshness, ["projects", "project"], null);
      fallbackTime = pick(latestPayload, ["projects_updated_at", "generated_at"], null);
    } else {
      record = pick(freshness, ["results", "artifacts", "events"], null);
      fallbackTime = pick(latestPayload, ["events_updated_at", "generated_at"], null);
    }
    if (record === null || typeof record === "undefined") {
      return fallbackTime ? { collected_at: fallbackTime, state: "unknown" } : null;
    }
    if (typeof record === "number") {
      return { age_seconds: record, state: "unknown" };
    }
    if (typeof record === "string") {
      return parsedDate(record) ? { collected_at: record, state: "unknown" } : { label: record, state: "unknown" };
    }
    return isObject(record) ? record : null;
  }

  function freshnessDisplay(kind, threshold) {
    var record = freshnessRecord(kind);
    var age;
    var collected;
    var collectedAge;
    var state;
    var css = "fresh-ok";
    var label;
    var resultAge = kind === "events";
    if (!record) {
      return { text: "时间未知", css: "fresh-warn" };
    }
    age = numberValue(pick(record, ["age_seconds", "age", "seconds_ago"], null));
    collected = parsedDate(pick(record, ["collected_at", "updated_at", "generated_at"], null));
    collectedAge = collected ? Math.max(0, (new Date().getTime() - collected.getTime()) / 1000) : null;
    if (age !== null && payloadReceivedAt) {
      age += Math.max(0, (new Date().getTime() - payloadReceivedAt) / 1000);
    }
    if (collectedAge !== null && (age === null || collectedAge > age)) {
      age = collectedAge;
    }
    if (age === null) {
      age = collectedAge;
    }
    state = String(pick(record, ["state", "status"], "")).toLowerCase();
    if (resultAge && collected) {
      css = "fresh-ok";
    } else if (/unavailable|missing|stopped|error|red|不可用|停更/.test(state)) {
      css = "fresh-danger";
    } else if (/stale|warning|yellow|old|陈旧/.test(state)) {
      css = "fresh-warn";
    } else if (age !== null && age > threshold * 3) {
      css = "fresh-danger";
    } else if (age !== null && age > threshold) {
      css = "fresh-warn";
    }
    if (age !== null) {
      label = relativeSeconds(age);
      if (!resultAge && css === "fresh-danger" && age >= 60) {
        label = "已停更" + Math.floor(age / 60) + "分钟";
      } else if (!resultAge && css === "fresh-warn" && age >= 60) {
        label = "已停更" + Math.floor(age / 60) + "分钟";
      }
    } else {
      label = sanitizeHome(pick(record, ["label"], "时间未知"));
    }
    return { text: label, css: css };
  }

  function setFreshnessNode(id, prefix, value) {
    var node = byId(id);
    node.className = value.css;
    node.textContent = prefix + "：" + value.text;
  }

  function renderFreshness() {
    if (!hasLoaded) {
      setFreshnessNode("machineFreshness", "机器数据", { text: "读取中", css: "fresh-ok" });
      setFreshnessNode("projectFreshness", "项目动态", { text: "读取中", css: "fresh-ok" });
      setFreshnessNode("resultFreshness", "最近成果", { text: "读取中", css: "fresh-ok" });
      return;
    }
    setFreshnessNode("machineFreshness", "机器数据", freshnessDisplay("machine", 20));
    setFreshnessNode("projectFreshness", "项目动态", freshnessDisplay("projects", 60));
    setFreshnessNode("resultFreshness", "最近成果", freshnessDisplay("events", 120));
  }

  function createProjectCard(project, index, sourceList) {
    var card = make("button", "project-card");
    var head = make("div", "project-head");
    var name = make("span", "project-name", sanitizeHome(pick(project, ["display_name", "name", "project_id"], "未命名项目")));
    var status = projectStatus(project);
    var badge = make("span", "project-badge status-" + status.level, status.label);
    var current = sanitizeHome(verifiedProjectText(project, ["current_work", "current_task", "phase"], "待核验"));
    var result = sanitizeHome(verifiedProjectText(project, ["latest_result", "last_result"], "待核验"));
    var currentLine = make("div", "project-line");
    var resultLine = make("div", "project-line");
    card.type = "button";
    card.setAttribute("data-project-index", String(index));
    card.setAttribute("aria-label", "查看" + name.textContent + "详情");
    setLevel(card, status.level);
    head.appendChild(name);
    head.appendChild(badge);
    currentLine.appendChild(make("span", "", "正在做"));
    currentLine.appendChild(make("strong", "", current));
    card.appendChild(head);
    card.appendChild(currentLine);
    if (verifiedProject(project) && result !== "待核验") {
      resultLine.appendChild(make("span", "", "最近核验"));
      resultLine.appendChild(make("strong", "", result));
      card.appendChild(resultLine);
    }
    card.onclick = function () {
      var itemIndex = Number(this.getAttribute("data-project-index"));
      if (sourceList[itemIndex]) {
        lastFocusedNode = this;
        openProjectDetail(sourceList[itemIndex]);
      }
    };
    return card;
  }

  function renderProjects() {
    var grid = byId("projectGrid");
    var count = homeProjects.length;
    var limit = Math.min(count, MAX_HOME_PROJECTS);
    var index;
    clearNode(grid);
    if (!count) {
      grid.appendChild(make("div", "empty-state", hasLoaded ? "尚未收到项目脉搏，仪表盘不会猜测项目进度。" : "正在读取项目脉搏…"));
      byId("allProjectsButton").textContent = hasLoaded ? "全部项目（0）" : "全部项目";
      return;
    }
    for (index = 0; index < limit; index += 1) {
      grid.appendChild(createProjectCard(homeProjects[index], index, homeProjects));
    }
    var pendingCount = latestProjects.filter(function (project) {
      return isManagedProject(project) && project.ledger_state === "pending_verification";
    }).length;
    byId("allProjectsButton").textContent = "正式项目（" + count + "） · 待核验（" + pendingCount + "）";
  }

  function openAllProjects() {
    var body = byId("detailBody");
    var managedProjects = latestProjects.filter(isManagedProject);
    clearNode(body);
    setDetailHeading("项目总清单", "全部项目");
    var pendingProjects = managedProjects.filter(function (project) { return project.ledger_state === "pending_verification"; });
    var verifiedProjects = managedProjects.filter(function (project) { return project.ledger_state === "verified"; });
    detailLead(body, "正式项目 " + verifiedProjects.length + " 个 · 待核验 " + pendingProjects.length + " 个", "待核验项目来自目录或候选清单，尚未被当作正式项目状态展示。", "good");
    managedProjects.forEach(function (project, index) {
      var card = make("button", "all-project-row");
      card.type = "button";
      card.appendChild(make("strong", "", safeText(project.display_name, "未命名项目")));
      card.appendChild(make("span", "", project.ledger_state === "verified" ? "正式项目" : "待核验项目"));
      card.onclick = function () { lastFocusedNode = card; openProjectDetail(managedProjects[index]); };
      body.appendChild(card);
    });
    showDetail();
  }

  function renderMachine() {
    var summary = isObject(latestPayload.summary) ? latestPayload.summary : {};
    var health = isObject(latestPayload.health) ? latestPayload.health : {};
    var machine = isObject(latestPayload.machine) ? latestPayload.machine : {};
    var cpu = isObject(machine.cpu) ? machine.cpu : machine;
    var memory = isObject(machine.memory) ? machine.memory : {};
    var storage = isObject(latestPayload.storage) ? latestPayload.storage : {};
    var internal = isObject(storage.internal) ? storage.internal : {};
    var aiData = isObject(storage.ai_data) ? storage.ai_data : {};
    var rawLevel = pick(summary, ["machine_health_level"], pick(health, ["level", "status"], "unavailable"));
    var healthLabel = pick(summary, ["machine_health_label"], pick(health, ["label"], healthLabelFor(rawLevel)));
    var healthSummary = pick(health, ["summary", "message"], "等待可解释的机器健康判断");
    var uptime = pick(machine, ["boot.uptime_seconds", "boot.current_uptime_seconds", "uptime_seconds", "uptime"], null);
    var heavyTasks = countValue(pick(summary, ["heavy_task_count"], pick(machine, ["heavy_task_count"], null)));
    var cpuNow = pick(cpu, ["current_percent", "cpu_percent", "percent"], null);
    var cpuMinute = pick(cpu, ["average_1m_percent", "one_minute_average_percent", "average_1m"], null);
    var highLoad = pick(cpu, ["high_load_duration_seconds", "high_duration_seconds"], null);
    var pressureRaw = pick(memory, ["pressure_label", "pressure_state", "pressure"], null);
    var usedMemory = pick(memory, ["used_bytes", "used"], null);
    var totalMemory = pick(memory, ["physical_total_bytes", "total_bytes", "total"], null);
    var availableInternal = pick(internal, ["available_bytes", "free_bytes", "remaining_bytes", "available"], null);
    var internalState = pick(internal, ["space_label", "space_state", "status"], null);
    var mounted = pick(aiData, ["mounted", "is_mounted"], null);
    var aiAvailable = pick(aiData, ["available_bytes", "free_bytes", "remaining_bytes", "available"], null);
    var aiUsed = pick(aiData, ["used_bytes", "used"], null);
    var aiTotal = pick(aiData, ["total_bytes", "total"], null);
    var level = normalizeLevel(rawLevel);
    var memoryLevel = normalizeLevel(pressureRaw);
    var internalLevel = normalizeLevel(internalState);
    var machineFresh = freshnessDisplay("machine", 20);
    if (!hasLoaded) {
      return;
    }
    if (machineFresh.css === "fresh-danger") {
      healthLabel = "数据已停更";
      healthSummary = "机器数据没有继续更新，以下是最后一次采集结果。";
      level = "unknown";
    }
    byId("machineHealthLabel").textContent = level === "good" ? "运行正常" : sanitizeHome(healthLabel || healthLabelFor(rawLevel));
    byId("machineHealthSummary").textContent = level === "good" ? "未发现需要处理的持续高负荷" : sanitizeHome(healthSummary);
    byId("machineWorkSummary").textContent = "持续工作 " + formatDuration(uptime) + " · 重任务 " + (heavyTasks === null ? "--" : heavyTasks + " 个");
    setLevel(byId("machineOverview"), level);

    byId("cpuValue").textContent = formatPercent(cpuNow);
    byId("cpuNote").textContent = "近1分钟 " + formatPercent(cpuMinute) + (numberValue(highLoad) > 0 ? " · 高负载" + formatDuration(highLoad) : "");
    setLevel(byId("cpuCard"), normalizeLevel(pick(cpu, ["state", "status"], numberValue(cpuNow) >= 90 ? "warning" : "normal")));

    byId("memoryValue").textContent = memoryPressureLabel(pressureRaw);
    byId("memoryNote").textContent = "已用 " + formatBytes(usedMemory) + " / " + formatBytes(totalMemory);
    setLevel(byId("memoryCard"), memoryLevel);

    byId("internalValue").textContent = formatStorageBytes(availableInternal) + " 可用";
    byId("internalNote").textContent = spaceLabel(internalState);
    setLevel(byId("internalStorageCard"), internalLevel);

    if (mounted === false) {
      byId("aiDataValue").textContent = formatStorageBytes(aiAvailable) + " 可用";
      byId("aiDataNote").textContent = "外置盘未连接 · 空间数据待核验";
      setLevel(byId("aiDataCard"), "warning");
    } else if (mounted === true) {
      byId("aiDataValue").textContent = formatStorageBytes(aiAvailable) + " 可用";
      byId("aiDataNote").textContent = "数据盘";
      setLevel(byId("aiDataCard"), normalizeLevel(pick(aiData, ["state", "status"], "normal")));
    } else {
      byId("aiDataValue").textContent = "剩余待核验";
      byId("aiDataNote").textContent = "数据盘";
      setLevel(byId("aiDataCard"), "unknown");
    }
  }

  function renderAttention() {
    var attention = isArray(latestPayload.attention) ? latestPayload.attention : [];
    var decisions = [];
    var index;
    var item;
    for (index = 0; index < attention.length; index += 1) {
      if (attention[index] && attention[index].requires_decision !== false) {
        decisions.push(attention[index]);
      }
    }
    item = decisions[0];
    if (!hasLoaded) {
      return;
    }
    if (item) {
      byId("attentionTitle").textContent = sanitizeHome(pick(item, ["title", "name"], decisions.length + "项待决定"));
      byId("attentionSummary").textContent = sanitizeHome(pick(item, ["summary", "detail", "recommendation"], "打开查看完整说明"));
      setLevel(byId("attentionCard"), normalizeLevel(pick(item, ["level", "status"], "warning")));
    } else {
      byId("attentionTitle").textContent = "暂无需要处理的事项";
      byId("attentionSummary").textContent = attention.length ? "另有" + attention.length + "项状态值得留意" : "出现阻断或风险时会在这里提示";
      setLevel(byId("attentionCard"), attention.length ? "warning" : "good");
    }
  }

  function eventDisplayName(event) {
    return sanitizeHome(projectName(pick(event, ["project_id"], ""), pick(event, ["display_name", "project_name"], "AI Space")));
  }

  function eventTitle(event) {
    return sanitizeHome(pick(event, ["title", "message", "summary", "event_type"], "状态发生变化"));
  }

  function createHomeEvent(event) {
    var row = make("button", "event-item");
    row.type = "button";
    row.setAttribute("data-event-id", safeText(pick(event, ["event_id", "id"], ""), ""));
    row.setAttribute("aria-label", "查看事件：" + eventTitle(event));
    row.appendChild(make("span", "event-time", homeEventTime(pick(event, ["time", "at", "created_at"], null))));
    row.appendChild(make("span", "event-project", eventDisplayName(event)));
    row.appendChild(make("strong", "event-message", eventTitle(event)));
    row.onclick = function () {
      lastFocusedNode = this;
      selectedEventId = this.getAttribute("data-event-id") || "";
      openEventsDetail("all", "", selectedEventId);
    };
    return row;
  }

  function renderEvents() {
    var list = byId("eventsList");
    var events = latestEvents.filter(function (event) {
      var type = String(pick(event, ["event_type", "type", "status"], "")).toLowerCase();
      var title = String(pick(event, ["title", "message", "summary"], "")).toLowerCase();
      return !/检测到项目活动|活动|heartbeat|心跳|snapshot|快照/.test(type + " " + title);
    }).sort(eventSort);
    var index;
    clearNode(list);
    if (!events.length) {
      list.appendChild(make("div", "empty-state", hasLoaded ? "尚无可核验的新事件。" : "正在读取最近事件…"));
      return;
    }
    for (index = 0; index < Math.min(MAX_HOME_EVENTS, events.length); index += 1) {
      list.appendChild(createHomeEvent(events[index]));
    }
  }

  function renderPayload(payload) {
    if (!isObject(payload)) {
      throw new Error("invalid data");
    }
    latestPayload = payload;
    latestProjects = isArray(payload.projects) ? sortProjectsForHome(payload.projects) : [];
    homeProjects = latestProjects.filter(function (project) {
      return isManagedProject(project) && project.ledger_state === "verified";
    });
    latestEvents = isArray(payload.events) ? payload.events : [];
    payloadReceivedAt = new Date().getTime();
    hasLoaded = true;
    renderHeader();
    renderFreshness();
    renderProjects();
    renderMachine();
    renderAttention();
    renderEvents();
  }

  function detailLead(parent, title, copy, level) {
    var lead = make("div", "detail-lead status-" + (level || "unknown"));
    lead.appendChild(make("strong", "", safeText(title, "状态待更新")));
    lead.appendChild(make("span", "", safeText(copy, "暂无更多说明")));
    parent.appendChild(lead);
    return lead;
  }

  function detailSection(parent, title, value, wide, className) {
    var section = make("section", "detail-section" + (wide ? " detail-wide" : "") + (className ? " " + className : ""));
    section.appendChild(make("h3", "", title));
    section.appendChild(make("p", className === "path-value" ? "path-value" : "", safeText(value, "暂无记录")));
    parent.appendChild(section);
    return section;
  }

  function listSection(parent, title, items, wide) {
    var section = make("section", "detail-section" + (wide ? " detail-wide" : ""));
    var list = make("ul", "detail-list");
    var index;
    section.appendChild(make("h3", "", title));
    items = isArray(items) ? items : [];
    if (!items.length) {
      section.appendChild(make("p", "", "暂无记录"));
    } else {
      for (index = 0; index < items.length; index += 1) {
        list.appendChild(make("li", "", typeof items[index] === "string" ? items[index] : safeText(pick(items[index], ["title", "summary", "name"], JSON.stringify(items[index])), "--")));
      }
      section.appendChild(list);
    }
    parent.appendChild(section);
    return section;
  }

  function safeJson(value) {
    try {
      return JSON.stringify(value, null, 2);
    } catch (ignore) {
      return "技术信息暂时无法展开。";
    }
  }

  function technicalDetails(parent, value) {
    var details = make("details", "technical-details");
    details.appendChild(make("summary", "", "技术信息（只读）"));
    details.appendChild(make("pre", "", safeJson(value)));
    parent.appendChild(details);
  }

  function setDetailHeading(eyebrow, title) {
    byId("detailEyebrow").textContent = eyebrow;
    byId("detailTitle").textContent = title;
  }

  function showDetail() {
    var overlay = byId("detailOverlay");
    if (document.activeElement && document.activeElement !== document.body && document.activeElement !== document.documentElement) {
      lastFocusedNode = document.activeElement;
    }
    overlay.className = "detail-overlay";
    overlay.setAttribute("aria-hidden", "false");
    addClass(document.body, "detail-open");
    byId("detailBody").scrollTop = 0;
    byId("detailClose").focus();
  }

  function closeDetail() {
    var overlay = byId("detailOverlay");
    var returnNode = lastFocusedNode;
    overlay.className = "detail-overlay hidden";
    overlay.setAttribute("aria-hidden", "true");
    removeClass(document.body, "detail-open");
    clearNode(byId("detailBody"));
    if (returnNode && typeof returnNode.focus === "function") {
      returnNode.focus();
      window.setTimeout(function () {
        if (document.body.contains(returnNode)) {
          returnNode.focus();
        }
      }, 0);
    }
  }

  function measurableProgressText(progress) {
    var current;
    var total;
    var label;
    if (!isObject(progress)) {
      return progress ? safeText(progress, "暂无可计数进度") : "该项目不使用虚构百分比";
    }
    current = pick(progress, ["current", "completed", "value"], null);
    total = pick(progress, ["total", "target"], null);
    label = pick(progress, ["label", "name"], "可计数进度");
    if (current !== null && total !== null) {
      return label + "：" + current + "/" + total + safeText(pick(progress, ["unit"], ""), "");
    }
    return safeText(pick(progress, ["text", "label"], "暂无可计数进度"), "暂无可计数进度");
  }

  function projectArtifacts(project) {
    var paths = [];
    var latest = pick(project, ["latest_report", "artifact_path", "latest_artifact"], null);
    var items = pick(project, ["artifacts", "artifact_paths", "reports"], []);
    var index;
    if (latest) {
      paths.push(String(latest));
    }
    if (isArray(items)) {
      for (index = 0; index < items.length; index += 1) {
        if (typeof items[index] === "string") {
          if (paths.indexOf(items[index]) === -1) {
            paths.push(items[index]);
          }
        } else if (isObject(items[index])) {
          latest = pick(items[index], ["path", "artifact_path", "file"], null);
          if (latest && paths.indexOf(String(latest)) === -1) {
            paths.push(String(latest));
          }
        }
      }
    }
    return paths;
  }

  function openProjectDetail(project) {
    var body = byId("detailBody");
    var grid = make("div", "detail-grid");
    var status = projectStatus(project);
    var name = safeText(pick(project, ["display_name", "name", "project_id"], "项目详情"), "项目详情");
    var blocker = project.blocked === true ? pick(project, ["blocker"], "已标记阻断，等待补充说明") : pick(project, ["blocker"], "无明确阻断");
    var relatedEvents = [];
    var artifacts = projectArtifacts(project);
    var index;
    clearNode(body);
    setDetailHeading("项目工作台", name);
    detailLead(body, status.label, verifiedProject(project) ? pick(project, ["stage"], "当前阶段待更新") + " · 下方按“现在—成果—下一步”展开" : "项目已登记，但当前没有可核验的实时项目状态", status.level);
    detailSection(grid, "现在到哪一步", verifiedProjectText(project, ["stage"], "待核验"), false);
    detailSection(grid, "最近一次变化", verifiedProject(project) ? shortDateTime(pick(project, ["last_activity_at", "last_heartbeat_at"], null)) : "待核验", false);
    detailSection(grid, "正在做什么", verifiedProjectText(project, ["current_work", "current_task"], "待核验"), true);
    detailSection(grid, "已经得到什么", verifiedProjectText(project, ["latest_result", "last_result"], "待核验"), true);
    detailSection(grid, "接下来做什么", pick(project, ["next_step", "next_action"], "尚未登记下一步"), true);
    detailSection(grid, "需要我处理吗", blocker === "无明确阻断" ? "目前没有需要你处理的阻断" : blocker, false, blocker === "无明确阻断" ? "detail-positive" : "detail-attention");
    detailSection(grid, "进度依据", measurableProgressText(project.measurable_progress), false);
    body.appendChild(grid);
    if (isArray(project.milestones)) {
      listSection(body, "里程碑", project.milestones, true);
    }
    for (index = 0; index < latestEvents.length && relatedEvents.length < 10; index += 1) {
      if (String(latestEvents[index].project_id || "") === String(project.project_id || "")) {
        relatedEvents.push(latestEvents[index]);
      }
    }
    listSection(body, "最近变化", eventSummaryList(relatedEvents), true);
    listSection(body, "最近成果文件", artifacts.length ? artifacts : [], true);
    technicalDetails(body, project);
    showDetail();
  }

  function eventSummaryList(events) {
    var result = [];
    var sorted = isArray(events) ? events.slice(0).sort(eventSort) : [];
    var index;
    var type;
    for (index = 0; index < sorted.length; index += 1) {
      type = String(pick(sorted[index], ["event_type", "type", "status"], "")).toLowerCase();
      if (/检测到活动|活动|heartbeat|心跳|snapshot|快照/.test(type)) { continue; }
      result.push(shortDateTime(pick(sorted[index], ["time", "at"], null)) + " · " + safeText(pick(sorted[index], ["title", "summary", "event_type"], "状态变化"), "状态变化"));
    }
    return result;
  }

  function historyValues(series, paths) {
    var values = [];
    var index;
    var numeric;
    if (!isArray(series)) {
      return values;
    }
    for (index = 0; index < series.length; index += 1) {
      numeric = numberValue(typeof series[index] === "number" ? series[index] : pick(series[index], paths, null));
      if (numeric !== null) {
        values.push(numeric);
      }
    }
    return values;
  }

  function trendSeries(kind) {
    var history = isObject(latestPayload.history) ? latestPayload.history : {};
    var recent = isArray(history.recent) ? history.recent : [];
    var machine = isObject(latestPayload.machine) ? latestPayload.machine : {};
    var direct;
    if (kind === "cpu") {
      direct = pick(machine, ["cpu.trend_10m", "cpu.history"], null);
      return isArray(direct) ? historyValues(direct, ["value", "percent", "current_percent"]) : historyValues(recent, ["machine.cpu.current_percent", "cpu.current_percent", "cpu_percent"]);
    }
    if (kind === "memory") {
      direct = pick(machine, ["memory.trend_10m", "memory.history"], null);
      return isArray(direct) ? historyValues(direct, ["free_percent", "pressure_free_percent", "value", "percent"]) : historyValues(recent, ["machine.memory.pressure_free_percent", "memory.pressure_free_percent", "memory_free_percent"]);
    }
    if (kind === "write") {
      direct = pick(machine, ["disk_io.write_trend_10m", "disk_io.history"], null);
      return isArray(direct) ? historyValues(direct, ["write_bytes_per_second", "value"]) : historyValues(recent, ["machine.disk_io.write_bytes_per_second", "disk_io.write_bytes_per_second", "disk_write_bytes_per_second", "write_bytes_per_second"]);
    }
    return [];
  }

  function createTrend(title, values, formatter) {
    var wrap = make("section", "detail-trend");
    var max = 0;
    var min = 0;
    var index;
    var width = 360;
    var height = 72;
    var points = [];
    var svg;
    var polyline;
    var area;
    var range;
    wrap.appendChild(make("h3", "", title));
    if (!values.length) {
      wrap.appendChild(make("div", "trend-empty", "暂无趋势数据"));
      return wrap;
    }
    min = values[0];
    max = values[0];
    for (index = 1; index < values.length; index += 1) {
      min = Math.min(min, values[index]);
      max = Math.max(max, values[index]);
    }
    range = max - min || 1;
    for (index = 0; index < values.length; index += 1) {
      points.push((values.length === 1 ? width / 2 : index * width / (values.length - 1)) + "," + (height - 6 - ((values[index] - min) / range) * (height - 16)));
    }
    svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 " + width + " " + height);
    svg.setAttribute("aria-label", title);
    area = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
    area.setAttribute("class", "trend-area");
    area.setAttribute("points", "0," + height + " " + points.join(" ") + " " + width + "," + height);
    polyline = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    polyline.setAttribute("class", "trend-line");
    polyline.setAttribute("points", points.join(" "));
    svg.appendChild(area);
    svg.appendChild(polyline);
    wrap.appendChild(svg);
    wrap.appendChild(make("div", "trend-meta", "最低 " + formatter(min) + " · 最高 " + formatter(max) + " · 最新 " + formatter(values[values.length - 1])));
    return wrap;
  }

  function processSection(parent, processes) {
    var section = make("section", "detail-section");
    var index;
    var item;
    var row;
    section.appendChild(make("h3", "", "当前占用最高的进程"));
    processes = isArray(processes) ? processes.slice(0, 3) : [];
    if (!processes.length) {
      section.appendChild(make("p", "", "暂无进程数据"));
    }
    for (index = 0; index < processes.length; index += 1) {
      item = processes[index];
      row = make("div", "process-row");
      row.appendChild(make("span", "", pick(item, ["name", "process", "command", "label"], "未知进程")));
      row.appendChild(make("span", "", "CPU " + formatPercent(pick(item, ["cpu_percent", "percent", "cpu"], null))));
      section.appendChild(row);
    }
    parent.appendChild(section);
  }

  function memoryComponentsSection(parent, memory) {
    var section = make("section", "detail-section");
    var items = [
      ["活跃内存", "active_bytes"],
      ["压缩内存", "compressed_bytes"],
      ["系统固定内存", "wired_bytes"],
      ["文件缓存", "file_cache_bytes"],
      ["交换空间", "swap.used_bytes"]
    ];
    var index;
    var row;
    section.appendChild(make("h3", "", "内存构成"));
    for (index = 0; index < items.length; index += 1) {
      row = make("div", "memory-row");
      row.appendChild(make("span", "", items[index][0]));
      row.appendChild(make("span", "", formatBytes(readPath(memory, items[index][1]))));
      section.appendChild(row);
    }
    parent.appendChild(section);
  }

  function openMachineDetail() {
    var body = byId("detailBody");
    var health = isObject(latestPayload.health) ? latestPayload.health : {};
    var summary = isObject(latestPayload.summary) ? latestPayload.summary : {};
    var machine = isObject(latestPayload.machine) ? latestPayload.machine : {};
    var cpu = isObject(machine.cpu) ? machine.cpu : {};
    var memory = isObject(machine.memory) ? machine.memory : {};
    var thermal = isObject(machine.thermal) ? machine.thermal : {};
    var io = isObject(machine.disk_io) ? machine.disk_io : {};
    var internal = isObject(readPath(latestPayload, "storage.internal")) ? readPath(latestPayload, "storage.internal") : {};
    var rawLevel = pick(summary, ["machine_health_level"], pick(health, ["level"], "unavailable"));
    var grid = make("div", "detail-grid");
    var trends = make("div", "trend-grid");
    var cpuCurrent = pick(cpu, ["current_percent"], null);
    var pressure = pick(memory, ["pressure_label", "pressure_state"], null);
    var thermalText = thermalLabel(pick(thermal, ["label", "state"], null), thermal.performance_limited === true);
    var uptime = pick(machine, ["boot.uptime_seconds", "boot.current_uptime_seconds", "uptime_seconds"], null);
    clearNode(body);
    setDetailHeading("机器健康只读详情", "Mac mini 当前状态");
    detailLead(body, pick(health, ["label"], healthLabelFor(rawLevel)), pick(health, ["summary"], "等待综合健康判断"), normalizeLevel(rawLevel));
    detailSection(grid, "CPU", "当前 " + formatPercent(cpuCurrent) + " · 近1分钟 " + formatPercent(pick(cpu, ["average_1m_percent"], null)) + " · 近10分钟 " + formatPercent(pick(cpu, ["average_10m_percent"], null)), false);
    detailSection(grid, "持续高负载", formatDuration(pick(cpu, ["high_load_duration_seconds"], null)) + " · " + safeText(pick(cpu, ["logical_core_count"], "--"), "--") + " 个逻辑核心", false);
    detailSection(grid, "内存压力", memoryPressureLabel(pressure) + " · 已用 " + formatBytes(pick(memory, ["used_bytes"], null)) + " / " + formatBytes(pick(memory, ["physical_total_bytes"], null)), false);
    detailSection(grid, "交换空间变化", "当前 " + formatBytes(pick(memory, ["swap.used_bytes"], null)) + " · 近10分钟 " + formatSignedBytes(pick(memory, ["swap.change_10m_bytes"], null)), false);
    detailSection(grid, "热状态", thermalText + (thermal.performance_limited === true ? " · 已发生性能限制" : " · 未发现系统热限制"), false);
    detailSection(grid, "磁盘读写", "读取 " + formatStorageRate(pick(io, ["read_bytes_per_second"], null)) + " · 写入 " + formatStorageRate(pick(io, ["write_bytes_per_second"], null)) + " · 近10分钟平均写入 " + formatStorageRate(pick(io, ["average_write_10m_bytes_per_second"], null)), false);
    detailSection(grid, "内置盘空间", "总量 " + formatStorageBytes(pick(internal, ["total_bytes"], null)) + " · 已用 " + formatStorageBytes(pick(internal, ["used_bytes"], null)) + " · 剩余 " + formatStorageBytes(pick(internal, ["available_bytes"], null)) + " · " + spaceLabel(pick(internal, ["space_label", "space_state"], null)), false);
    detailSection(grid, "系统运行时长", formatDuration(uptime), false);
    detailSection(grid, "当前建议", pick(health, ["recommendation"], "暂无新增建议"), true);
    body.appendChild(grid);
    trends.appendChild(createTrend("CPU 最近变化", trendSeries("cpu"), formatPercent));
    trends.appendChild(createTrend("内存压力余量变化", trendSeries("memory"), formatPercent));
    trends.appendChild(createTrend("磁盘写入变化", trendSeries("write"), formatStorageRate));
    body.appendChild(trends);
    grid = make("div", "detail-grid");
    processSection(grid, pick(cpu, ["top_processes"], []));
    memoryComponentsSection(grid, memory);
    body.appendChild(grid);
    listSection(body, "判断依据", isArray(health.reasons) ? health.reasons : [], true);
    listSection(body, "最近异常记录", pick(health, ["recent_anomalies", "anomalies"], []), true);
    technicalDetails(body, { health: health, machine: machine, history: latestPayload.history, technical: latestPayload.technical });
    showDetail();
  }

  function openInternalDetail() {
    openMachineDetail();
  }

  function boolText(value, trueText, falseText) {
    if (value === true) {
      return trueText;
    }
    if (value === false) {
      return falseText;
    }
    return "尚无可靠数据";
  }

  function openAiDataDetail() {
    var body = byId("detailBody");
    var storage = isObject(latestPayload.storage) ? latestPayload.storage : {};
    var aiData = isObject(storage.ai_data) ? storage.ai_data : {};
    var mounted = pick(aiData, ["mounted", "is_mounted"], null);
    var stateLevel = mounted === false ? "warning" : normalizeLevel(pick(aiData, ["state", "status"], mounted === true ? "normal" : "unknown"));
    var grid = make("div", "detail-grid");
    clearNode(body);
    setDetailHeading("存储只读详情", "数据盘");
    detailLead(body, mounted === true ? "在线" : (mounted === false ? "未连接" : "状态未知"), mounted === false ? "Dashboard继续正常运行，数据盘不是启动依赖。" : "容量和写入变化来自真实存储采集。", stateLevel);
    detailSection(grid, "容量", "总量 " + formatStorageBytes(pick(aiData, ["total_bytes"], null)) + " · 已用 " + formatStorageBytes(pick(aiData, ["used_bytes"], null)) + " · 剩余 " + formatStorageBytes(pick(aiData, ["available_bytes"], null)), true);
    detailSection(grid, "今日变化", formatSignedStorageBytes(pick(aiData, ["today_change_bytes"], null)), false);
    detailSection(grid, "最近写入", shortDateTime(pick(aiData, ["last_write_at", "latest_change_at"], null)), false);
    detailSection(grid, "挂载状态", mounted === true ? "已连接" : (mounted === false ? "未连接" : "未知"), false);
    detailSection(grid, "卷名称", pick(aiData, ["volume_name", "name", "label"], "尚未提供"), false);
    detailSection(grid, "最近一次在线", shortDateTime(pick(aiData, ["last_online_at"], null)), false);
    detailSection(grid, "加密状态", boolText(aiData.encrypted, "已加密", "未检测到加密"), false);
    detailSection(grid, "身份检查", boolText(aiData.identity_matches, "身份正常", "身份异常"), false);
    detailSection(grid, "最近迁移", pick(aiData, ["latest_migration", "last_migration", "migration_summary"], "暂无迁移记录"), true);
    detailSection(grid, "持续大量写入", boolText(pick(aiData, ["sustained_heavy_write", "high_write_active"], null), "正在持续大量写入", "未发现持续大量写入"), false);
    detailSection(grid, "打开句柄", safeText(pick(aiData, ["open_handle_count", "open_handles"], null), "尚无可靠数据"), false);
    detailSection(grid, "运行依赖", storage.runtime_dependency_on_ai_data === false || aiData.runtime_dependency === false ? "离线不影响仪表盘运行" : "尚未确认", true);
    body.appendChild(grid);
    technicalDetails(body, { storage: storage, freshness: readPath(latestPayload, "freshness.storage"), technical: latestPayload.technical });
    showDetail();
  }

  function startOfLocalDay(date) {
    var copy = new Date(date.getTime());
    copy.setHours(0, 0, 0, 0);
    return copy;
  }

  function eventMatchesPeriod(event, period) {
    var date = parsedDate(pick(event, ["time", "at", "created_at"], null));
    var now = new Date();
    var today = startOfLocalDay(now);
    var tomorrow = new Date(today.getTime() + 86400000);
    var yesterday = new Date(today.getTime() - 86400000);
    var day = today.getDay();
    var mondayOffset = day === 0 ? 6 : day - 1;
    var weekStart = new Date(today.getTime() - mondayOffset * 86400000);
    if (period === "all") {
      return true;
    }
    if (!date) {
      return false;
    }
    if (period === "today") {
      return date >= today && date < tomorrow;
    }
    if (period === "yesterday") {
      return date >= yesterday && date < today;
    }
    if (period === "week") {
      return date >= weekStart && date < tomorrow;
    }
    return true;
  }

  function eventProjectOptions() {
    var seen = {};
    var options = [];
    var index;
    var id;
    var name;
    for (index = 0; index < latestEvents.length; index += 1) {
      id = safeText(latestEvents[index].project_id, "");
      if (id && !seen[id]) {
        name = eventDisplayName(latestEvents[index]);
        seen[id] = true;
        options.push({ id: id, name: name });
      }
    }
    options.sort(function (left, right) {
      return left.name < right.name ? -1 : (left.name > right.name ? 1 : 0);
    });
    return options;
  }

  function eventFilterBar(parent) {
    var bar = make("div", "event-filters");
    var buttons = make("div", "event-filter-buttons");
    var periods = [
      ["all", "全部"],
      ["today", "今天"],
      ["yesterday", "昨天"],
      ["week", "本周"]
    ];
    var select = make("select", "event-project-filter");
    var options = eventProjectOptions();
    var index;
    var button;
    var option;
    for (index = 0; index < periods.length; index += 1) {
      button = make("button", periods[index][0] === eventFilterPeriod ? "active" : "", periods[index][1]);
      button.type = "button";
      button.setAttribute("data-period", periods[index][0]);
      button.onclick = function () {
        eventFilterPeriod = this.getAttribute("data-period") || "today";
        selectedEventId = "";
        buildEventsDetail();
      };
      buttons.appendChild(button);
    }
    option = make("option", "", "所有项目");
    option.value = "";
    select.appendChild(option);
    for (index = 0; index < options.length; index += 1) {
      option = make("option", "", options[index].name);
      option.value = options[index].id;
      if (options[index].id === eventFilterProject) {
        option.selected = true;
      }
      select.appendChild(option);
    }
    select.setAttribute("aria-label", "按项目筛选事件");
    select.onchange = function () {
      eventFilterProject = this.value || "";
      selectedEventId = "";
      buildEventsDetail();
    };
    bar.appendChild(buttons);
    bar.appendChild(select);
    parent.appendChild(bar);
  }

  function eventDetailCard(event) {
    var card = make("article", "detail-event");
    var head = make("div", "detail-event-head");
    var summary = pick(event, ["summary", "message"], "");
    var result = pick(event, ["result"], "");
    var artifact = pick(event, ["artifact_path"], "");
    var commit = pick(event, ["commit"], "");
    var meta = [];
    if (safeText(pick(event, ["event_id", "id"], ""), "") === selectedEventId) {
      card.style.borderColor = "var(--blue)";
      card.style.borderWidth = "2px";
    }
    head.appendChild(make("span", "", shortDateTime(pick(event, ["time", "at", "created_at"], null))));
    head.appendChild(make("span", "", eventDisplayName(event)));
    head.appendChild(make("strong", "", eventTitle(event)));
    card.appendChild(head);
    if (summary && String(summary) !== String(pick(event, ["title"], ""))) {
      card.appendChild(make("p", "", summary));
    }
    if (result) {
      card.appendChild(make("p", "event-result", "结果：" + result));
    }
    if (artifact) {
      card.appendChild(make("p", "event-meta path-value", "成果文件：" + artifact));
    }
    if (commit) {
      meta.push("Git commit：" + commit);
    }
    if (event.event_type) {
      meta.push("事件类型：" + event.event_type);
    }
    if (event.source) {
      meta.push("信息来源：" + event.source);
    }
    if (event.confidence !== null && typeof event.confidence !== "undefined" && event.confidence !== "") {
      meta.push("可信度：" + event.confidence);
    }
    if (meta.length) {
      card.appendChild(make("p", "event-meta", meta.join(" · ")));
    }
    return card;
  }

  function buildEventsDetail() {
    var body = byId("detailBody");
    var events = latestEvents.slice(0).sort(eventSort);
    var filtered = [];
    var index;
    clearNode(body);
    setDetailHeading("统一事件流 · 只读", "完整事件");
    eventFilterBar(body);
    for (index = 0; index < events.length; index += 1) {
      if (eventMatchesPeriod(events[index], eventFilterPeriod) && (!eventFilterProject || String(events[index].project_id || "") === eventFilterProject)) {
        filtered.push(events[index]);
      }
    }
    if (!filtered.length) {
      body.appendChild(make("div", "detail-empty", "这个筛选范围内暂时没有事件。"));
    } else {
      for (index = 0; index < filtered.length; index += 1) {
        body.appendChild(eventDetailCard(filtered[index]));
      }
    }
    technicalDetails(body, { filters: { period: eventFilterPeriod, project_id: eventFilterProject }, technical: latestPayload.technical });
  }

  function openEventsDetail(period, projectId, eventId) {
    eventFilterPeriod = period || "today";
    eventFilterProject = projectId || "";
    selectedEventId = eventId || "";
    buildEventsDetail();
    showDetail();
  }

  function openAttentionDetail() {
    var body = byId("detailBody");
    var attention = isArray(latestPayload.attention) ? latestPayload.attention : [];
    attention = attention.filter(function (item) { return item && item.requires_decision === true; });
    var index;
    var item;
    var card;
    clearNode(body);
    setDetailHeading("人工接手提醒 · 只读", "需要我处理");
    detailLead(body, attention.length ? attention.length + "项需要你处理" : "暂无需要处理的事项", attention.length ? "这里只显示仪表盘能够可靠识别的阻断、身份核验或明确选择，不会自动控制第三方软件。" : "出现真实阻断、身份核验或明确选择时会显示在这里。", attention.length ? "warning" : "good");
    for (index = 0; index < attention.length; index += 1) {
      item = attention[index];
      card = make("section", "detail-section");
      card.appendChild(make("h3", "", projectName(item.project_id, item.project_id || "AI Space")));
      card.appendChild(make("p", "", safeText(pick(item, ["title"], "需要关注"), "需要关注")));
      card.appendChild(make("small", "", safeText(pick(item, ["summary"], "暂无更多说明"), "暂无更多说明")));
      body.appendChild(card);
    }
    technicalDetails(body, { attention: attention, technical: latestPayload.technical });
    showDetail();
  }

  function showConnectionProblem() {
    byId("connectionRibbon").className = "connection-ribbon";
  }

  function hideConnectionProblem() {
    byId("connectionRibbon").className = "connection-ribbon hidden";
  }

  function fetchStatus() {
    var request;
    if (requestInFlight) {
      return;
    }
    requestInFlight = true;
    request = new XMLHttpRequest();
    request.open("GET", "data/status.json?t=" + new Date().getTime(), true);
    request.timeout = REQUEST_TIMEOUT_MS;
    request.onreadystatechange = function () {
      if (request.readyState !== 4) {
        return;
      }
      requestInFlight = false;
      if (request.status >= 200 && request.status < 300) {
        try {
          renderPayload(JSON.parse(request.responseText));
          hideConnectionProblem();
          return;
        } catch (ignore) {
          showConnectionProblem();
          return;
        }
      }
      showConnectionProblem();
    };
    request.onerror = function () {
      requestInFlight = false;
      showConnectionProblem();
    };
    request.ontimeout = function () {
      requestInFlight = false;
      showConnectionProblem();
    };
    request.send(null);
  }

  function actualTheme(mode) {
    var hour;
    if (mode !== "auto") {
      return mode;
    }
    hour = new Date().getHours();
    return hour >= 7 && hour < 19 ? "day" : "night";
  }

  function applyTheme(mode) {
    var buttons = document.querySelectorAll(".theme-switch button");
    var index;
    themeMode = mode === "day" || mode === "night" ? mode : "auto";
    removeClass(document.body, "theme-day");
    removeClass(document.body, "theme-night");
    addClass(document.body, "theme-" + actualTheme(themeMode));
    for (index = 0; index < buttons.length; index += 1) {
      buttons[index].className = buttons[index].getAttribute("data-theme") === themeMode ? "active" : "";
    }
    try {
      window.localStorage.setItem("ai-space-theme", themeMode);
    } catch (ignore) {
      return;
    }
  }

  function bindThemes() {
    var buttons = document.querySelectorAll(".theme-switch button");
    var saved = "auto";
    var index;
    try {
      saved = window.localStorage.getItem("ai-space-theme") || "auto";
    } catch (ignore) {
      saved = "auto";
    }
    for (index = 0; index < buttons.length; index += 1) {
      buttons[index].onclick = function () {
        applyTheme(this.getAttribute("data-theme"));
      };
    }
    applyTheme(saved);
  }

  function trapDetailFocus(event) {
    var overlay = byId("detailOverlay");
    var focusable;
    var first;
    var last;
    if ((" " + overlay.className + " ").indexOf(" hidden ") !== -1) {
      return;
    }
    if (event.keyCode === 27) {
      event.preventDefault();
      closeDetail();
      return;
    }
    if (event.keyCode !== 9) {
      return;
    }
    focusable = overlay.querySelectorAll("button, select, summary, [tabindex]");
    if (!focusable.length) {
      return;
    }
    first = focusable[0];
    last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function bindStaticActions() {
    byId("topHealth").onclick = function () { lastFocusedNode = this; openMachineDetail(); };
    byId("machineOverview").onclick = function () { lastFocusedNode = this; openMachineDetail(); };
    byId("internalStorageCard").onclick = function () { lastFocusedNode = this; openInternalDetail(); };
    byId("aiDataCard").onclick = function () { lastFocusedNode = this; openAiDataDetail(); };
    byId("attentionCard").onclick = function () { lastFocusedNode = this; openAttentionDetail(); };
    byId("allProjectsButton").onclick = function () { lastFocusedNode = this; openAllProjects(); };
    byId("allEventsButton").onclick = function () {
      lastFocusedNode = this;
      openEventsDetail("today", "", "");
    };
    byId("detailClose").onclick = closeDetail;
    byId("detailOverlay").onclick = function (event) {
      if (event.target === this) {
        closeDetail();
      }
    };
    document.addEventListener("keydown", trapDetailFocus, false);
  }

  function tick() {
    byId("clock").textContent = pad(new Date().getHours()) + ":" + pad(new Date().getMinutes());
    renderFreshness();
    if (themeMode === "auto") {
      removeClass(document.body, "theme-day");
      removeClass(document.body, "theme-night");
      addClass(document.body, "theme-" + actualTheme(themeMode));
    }
  }

  function renderInitial() {
    renderHeader();
    renderFreshness();
    renderProjects();
    renderEvents();
  }

  function start() {
    bindThemes();
    bindStaticActions();
    tick();
    renderInitial();
    fetchStatus();
    window.setInterval(tick, 1000);
    window.setInterval(fetchStatus, POLL_MS);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, false);
  } else {
    start();
  }
}());
