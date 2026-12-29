const $ = s => document.querySelector(s),
	main = $("#main"),
	nav = $("#nav"),
	log = $("#log"),
	modal = $("#modal"),
	aside = $("aside");
const client = document.documentElement.dataset.client;
let remote,
	recovery,
	attempts = 0,
	reconnectTimer;
let invite = location.hash.slice(1),
	tokenKey = "pd-" + invite;
let state = {},
	edit = {},
	ws,
	retry = true,
	noticeTimer,
	guestName = sessionStorage.getItem("pd-name") || "",
	frame,
	ready = false,
	slow = false,
	loadTimer,
	reported = false,
	detailSeat,
	chatTab = "chat",
	lastLog,
	locked = false;
const roles = { zhu: "主公", zhong: "忠臣", fan: "反贼", nei: "内奸" };
const modes = { local: "牌搭子本地规则", hybrid: "混合 · 关键决策", deep: "更多操作交给模型", pure: "纯模型 · 全部决策" };
const strategies = { native: "无名杀原生 AI", configured: "自定义 AI" };
const voices = new Map();
function media(frame) {
	if (!frame?.board || localStorage.getItem("pd-voice") !== "on") {
		voices.clear();
		return;
	}
	for (const p of frame.board) {
		if (!p.hero) continue;
		if (!voices.has(p.hero)) {
			const audio = new Audio("/voice/" + encodeURIComponent(p.hero) + "?v=1");
			audio.volume = 0.45;
			voices.set(p.hero, { audio, dead: p.dead });
		}
		const entry = voices.get(p.hero);
		if (p.dead && !entry.dead && localStorage.getItem("pd-voice") === "on") entry.audio.play().catch(() => {});
		entry.dead = p.dead;
	}
}
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const b = (type, label, i = "", cls = "") => `<button type="button" data-c="${type}" data-i="${i}" class="${cls}">${esc(label)}</button>`;
const portrait = (id, seat) => (location.protocol === "https:" ? '<span class="portrait serial">' + (seat + 1) + "</span>" : id ? `<img class="portrait" loading="lazy" fetchpriority="low" alt="" src="/hero/${encodeURIComponent(id)}?v=1">` : "");
const options = (a, k) =>
	Object.entries(a)
		.map(([id, label]) => `<option value="${esc(id)}" ${id === k ? "selected" : ""}>${esc(label)}</option>`)
		.join("");
const send = (type, props = {}) => {
	if (ws.readyState === 1) ws.send(JSON.stringify({ type, ...props }));
	else toast("连接中，请稍候");
};
const pop = html => {
	$("#body").innerHTML = html;
	if (!modal.open) modal.showModal();
};
function toast(text) {
	clearTimeout(noticeTimer);
	$("#notice").textContent = text;
	noticeTimer = setTimeout(() => ($("#notice").textContent = ""), 3800);
}
// 同一浏览器关闭标签后仍可回座。凭证仅用于当前邀请，不靠昵称认领。
function savedSeat() {
	const current = sessionStorage.getItem(tokenKey);
	if (current) return current;
	try {
		const seat = JSON.parse(localStorage.getItem(tokenKey));
		if (seat?.until > Date.now()) return seat.token;
		localStorage.removeItem(tokenKey);
	} catch {}
}
function saveSeat(token) {
	if (token) sessionStorage.setItem(tokenKey, token);
	else sessionStorage.removeItem(tokenKey);
	try {
		if (token) localStorage.setItem(tokenKey, JSON.stringify({ token, until: Date.now() + 24 * 3600000 }));
		else localStorage.removeItem(tokenKey);
	} catch {}
}
function leaveClient(text) {
	clearTimeout(reconnectTimer);
	retry = false;
	if (ws) {
		ws.onclose = null;
		ws.onmessage = null;
		ws.close();
	}
	sessionStorage.removeItem("pd-current");
	resetBoard();
	nav.innerHTML = "";
	aside.hidden = true;
	document.body.classList.remove("play");
	state = {};
	locked = false;
	guest();
	if (text) $("#connect-status").textContent = text;
}
function joinLocal(link, code = "") {
	let url;
	try {
		url = new URL(link.trim());
		if (!["https:", "http:"].includes(url.protocol) || url.pathname !== "/" || url.username || url.password || url.search || !/^#[a-zA-Z0-9_-]{32}$/.test(url.hash)) throw Error();
	} catch {
		return leaveClient("请粘贴完整的房间邀请，包括 # 后面的内容。");
	}
	invite = url.hash.slice(1);
	tokenKey = "pd-" + url.origin + "/" + invite;
	remote = url.href;
	recovery = code;
	retry = true;
	attempts = 0;
	localStorage.setItem("pd-link", remote);
	if (!savedSeat() && !guestName.trim() && !code) return leaveClient("请输入昵称再入座。");
	connect();
}
function connect() {
	clearTimeout(reconnectTimer);
	if (ws) {
		ws.onclose = null;
		ws.onmessage = null;
		ws.close();
	}
	const dest = new URL("/room", client ? remote : location.href);
	dest.protocol = dest.protocol === "https:" ? "wss:" : "ws:";
	if (client && $("#connect-status")) $("#connect-status").textContent = "正在连接房主…";
	ws = new WebSocket(dest);
	const socket = ws;
	let firstState = true;
	if (client)
		reconnectTimer = setTimeout(() => {
			if (socket === ws) socket.close();
		}, 16000);
	ws.onmessage = e => {
		const d = JSON.parse(e.data);
		if (client && (d.host || d.type === "export" || d.type === "seatCode")) return;
		if (d.type === "emotion" || d.type === "pile") {
			sendFrame(d);
			return;
		}
		if (d.type === "guest") {
			const token = savedSeat();
			if (client) {
				if (d.version !== client) return leaveClient("版本不一致。房主 " + d.version + "，本机 " + client + "。请关闭旧服务并安装与房主相同的联机包。");
				send("join", { invite, version: client, token: recovery ? undefined : token, name: guestName, code: recovery });
				return;
			}
			if (token) send("join", { invite, token });
			else guest();
		} else if (d.type === "joined") {
			saveSeat(d.token);
			if (client) {
				clearTimeout(reconnectTimer);
				attempts = 0;
				recovery = "";
				sessionStorage.setItem("pd-current", remote);
			}
		} else if (d.type === "seatCode") {
			pop("<h2>恢复 " + (d.index + 1) + ' 号位</h2><p>请只发给原座位好友。用当前邀请链接打开「恢复座位」，输入以下一次性恢复码，5 分钟内有效。</p><input aria-label="座位恢复码" readonly id="seatCode" value="' + esc(d.code) + '">');
			$("#seatCode").select();
		} else if (d.type === "state") {
			if (firstState) {
				// 断开瞬间的回复可能尚未到达房主。让原生循环重新打开房主仍在等待的询问。
				locked = false;
				sendFrame({ type: "reconnect" });
				firstState = false;
			}
			if (d.editor) edit = d.editor;
			if (d.game?.ticket !== state.game?.ticket) locked = false;
			state = d;
			media(d.game);
			render();
			main.dataset.ticket = String(d.game?.ticket || "");
		} else if (d.type === "note") {
			toast(d.text);
			if (client && d.joining) {
				if (!recovery && /座位已变更|对局进行中/.test(d.text)) saveSeat(null);
				leaveClient(d.text);
				if (/对局进行中|恢复码/.test(d.text)) $(".recover").open = true;
				return;
			}
			if (d.joining || (!state.open && !state.host)) {
				saveSeat(null);
				resetBoard();
				state = {};
				aside.hidden = true;
				nav.innerHTML = "";
				guest();
				if (d.joining && /对局进行中|恢复码/.test(d.text)) $(".recover").open = true;
			}
		} else if (d.type === "export") {
			const link = document.createElement("a");
			link.href = URL.createObjectURL(new Blob([d.html ? reviewPage(d.value) : JSON.stringify(d.value, null, 2)], { type: d.html ? "text/html;charset=utf-8" : "application/json" }));
			link.download = "牌搭子-" + Date.now() + (d.html ? "-AI复盘.html" : ".json");
			link.click();
			setTimeout(() => URL.revokeObjectURL(link.href), 1000);
		}
	};
	ws.onclose = e => {
		clearTimeout(reconnectTimer);
		locked = false;
		if (client && (e.code >= 4000 || ++attempts >= (state.open ? 5 : 2))) {
			if (e.code === 4003) saveSeat(null);
			return leaveClient(e.code === 4002 ? "座位已在另一个页面打开。" : "与房主断开，请检查服务或粘贴最新的邀请链接。");
		}
		if (e.code >= 4000) {
			retry = false;
			if (e.code !== 4002 && !state.host) saveSeat(null);
			resetBoard();
			main.innerHTML = '<section class="welcome">' + (e.code === 4002 ? "座位已在另一个页面打开。" : "本次连接已结束，请联系房主获取新邀请。") + "</section>";
			aside.hidden = true;
			nav.innerHTML = "";
			return;
		}
		if (retry) {
			toast("正在重新连接牌桌…");
			reconnectTimer = setTimeout(connect, 1300);
		}
	};
}
function guest() {
	if (client) {
		main.innerHTML = `<section class="welcome"><div class="eyebrow">本地好友端　·　${esc(client)}</div><h1>加入好友的牌桌</h1><p>粘贴房主发来的完整链接，牌桌资源从本机读取。</p><input id="link" aria-label="邀请链接" placeholder="https://…/#…" value="${esc(localStorage.getItem("pd-link") || "")}"><div class="row"><input id="nick" maxlength="16" placeholder="你的昵称" value="${esc(guestName)}">${b("join", "进入房间", "", "main")}</div><p id="connect-status" role="status"></p><details class="recover"><summary>恢复座位</summary><p>更换地址或设备后，请向房主索取一次性恢复码。</p><div class="row"><input id="recovery" maxlength="16" placeholder="一次性恢复码">${b("restore", "恢复座位")}</div></details><small>只连接信任的房主。启用模型时，公开牌局与聊天会发送给房主配置的服务。</small></section>`;
		return;
	}
	main.innerHTML = `<section class="welcome"><div class="eyebrow">好友邀请</div><h1>入座开杀</h1><p>输入昵称加入好友的牌桌。</p><div class="row"><input maxlength="16" id="nick" placeholder="你的昵称" value="${esc(guestName)}">${b("join", "进入房间", "", "main")}</div><details class="recover"><summary>恢复座位</summary><p>换了浏览器或清除了记录？请向房主索取恢复码。</p><div class="row"><input id="recovery" maxlength="16" autocomplete="off" placeholder="一次性恢复码">${b("restore", "恢复座位")}</div></details><small>牌局与聊天由房主管理。启用模型时，公开牌局和聊天会发送至房主配置的服务。</small></section>`;
}

function loadBoard() {
	if (frame?.isConnected) return;
	frame = document.createElement("iframe");
	frame.id = "native-board";
	frame.title = "无名杀 · " + state.format.name;
	frame.src = "/arena#" + state.roster.length;
	document.body.append(frame);
	clearTimeout(loadTimer);
	loadTimer = setTimeout(() => {
		if (ready) return;
		slow = true;
		if (state.game?.board) render();
	}, 8000);
}
function resetBoard() {
	document.body.classList.remove("native", "chat-open");
	if (!frame) return;
	clearTimeout(loadTimer);
	slow = false;
	frame.remove();
	frame = null;
	ready = false;
	reported = false;
	$("#text").value = "";
	lastLog = null;
	observerReset();
	chatTab = "chat";
	for (const tab of document.querySelectorAll("[data-tab]")) tab.setAttribute("aria-pressed", String(tab.dataset.tab === "chat"));
	log.replaceChildren();
	modal.close();
}
function sendFrame(d) {
	if (ready && frame?.isConnected) frame.contentWindow.postMessage(d, location.origin);
}
function arenaState() {
	if (!ready || !state.playing || !state.game?.board) return;
	const { game: g, roster, seat, watch, view } = state;
	const buttons = [...nav.querySelectorAll("button[data-c]")].map(n => [n.dataset.c, n.textContent]);
	sendFrame({ type: "state", game: g, roster, seat, watch, view, ai: state.ai, format: state.format, buttons, voice: localStorage.getItem("pd-voice") === "on" });
}
function toggleChat(focus = false) {
	const show = focus || aside.classList.contains("fold");
	aside.classList.toggle("fold", !show);
	document.body.classList.toggle("chat-open", show);
	if (show) log.scrollTop = log.scrollHeight;
	if (focus && chatTab === "observe" && !state.watch && !state.game?.report) $('[data-tab="chat"]').click();
	if (focus && !$("#talk").hidden) $("#text").focus();
	else frame?.focus();
}
window.addEventListener("message", e => {
	if (e.origin !== location.origin || !frame?.isConnected || e.source !== frame.contentWindow) return;
	const d = e.data;
	switch (d.type) {
		case "ready":
			ready = true;
			clearTimeout(loadTimer);
			arenaState();
			break;
		case "painted":
			if (!state.playing || !state.game?.board) return;
			frame.classList.add("ready");
			main.replaceChildren();

			if (document.activeElement !== $("#text")) frame.focus();
			break;
		case "act":
		case "result":
			if (d.ticket === state.game?.ticket) act(d.index);
			break;
		case "command":
			if ([...nav.querySelectorAll("[data-c]")].some(b => b.dataset.c === d.cmd)) command(d.cmd);
			break;
		case "inspect": {
			const move = (state.game?.preview || state.game?.moves)?.[d.index];
			if (move?.kind === "hero" && d.ticket === state.game.ticket)
				pop(
					"<h2>" +
						esc(move.label) +
						"</h2>" +
						move.info
							.split(" / ")
							.map(s => "<p>" + esc(s) + "</p>")
							.join("")
				);
			break;
		}
		case "pile":
			send("pile");
			break;
		case "detail":
			command("detail", d.i);
			break;
		case "emotion":
			send("emotion", { to: d.to, index: d.index });
			break;
		case "chat":
			toggleChat(d.focus);
			break;
		case "fold":
			if (!aside.classList.contains("fold")) toggleChat();
			break;
		case "slow":
			if (!ready) {
				slow = true;
				if (state.game?.board) render();
			}
			break;
		case "problem":
			ready = false;
			slow = true;
			frame.classList.remove("ready");
			if (state.game?.board) render();
			toast("本地牌桌加载失败，请重试或检查客户端版本");
			break;
	}
});
let observerSeat = 0,
	observerFilter = 0,
	observerRound = -1,
	observerLimit = 36;
const traceSource = t => (t.via === "模型" ? 0 : t.fallback ? 1 : 2);
const roundLabel = n => (n ? "第 " + Number(n) + " 轮" : "选将");
function observerReset() {
	observerSeat = 0;
	observerFilter = 0;
	observerRound = -1;
	observerLimit = 36;
}
function observerEntry(t, g) {
	const who = n => n + " 号 " + (g.board[n - 1]?.short || "");
	const source = traceSource(t);
	const estimates = Object.entries(t.guesses || {})
		.map(([n, row]) => {
			const [role, pct] = Object.entries(row).sort((a, b) => b[1] - a[1])[0] || [];
			return "<span>" + esc(n) + "号 " + esc(roles[role]?.[0]) + " " + esc(pct) + "%</span>";
		})
		.join("");
	const title = (t.card ? t.card + " → " : "") + (t.selected?.includes(t.index) ? "撤销 " : "") + t.action;
	const fallback = t.fallback === "预算保护，转本地" ? "预计超过本局预算，未发出请求" : t.fallback;
	const sourceName = source === 0 ? (t.model || "模型") + (t.bundled ? " · 随出牌指定" : t.ms ? " · " + Number(t.ms) + " ms" : "") : source === 1 ? "回退到本地" : "本地规则";
	const candidates = t.options
		?.map((label, i) => {
			const text = i + "　" + (t.selected?.includes(i) ? "撤销 " : "") + esc(label);
			return "<div>" + (t.index === i ? "<strong>✓ " + text + "</strong>" : text) + "</div>";
		})
		.join("");
	const comparison = (t.scores || []).map(([name, n]) => "<div><span>" + esc(name) + "</span><b>" + Number(n) + "</b></div>").join("");
	return `<article data-source="${source}" data-record="${t.seat}-${Number(t.at)}">
		<div class="pd-who"><strong>${esc(who(t.seat))}</strong><small>${roundLabel(t.round)}</small></div>
		<small class="pd-origin">${esc(sourceName)}</small>
		<h4>${esc(title)}</h4>
		${t.modelAction ? "<small>模型选择　" + esc(t.modelAction) + "</small>" : ""}
		${t.prompt && !["出牌阶段", "请选择武将"].includes(t.prompt) ? "<small>" + esc(t.prompt) + "</small>" : ""}
		${fallback ? '<p class="pd-blocked">' + esc(fallback) + "</p>" : ""}
		${t.issues?.length && !fallback ? '<p class="pd-blocked">已重试 · ' + esc(t.issues.join("、")) + "</p>" : ""}
		${t.reason ? "<p>" + esc(t.reason) + "</p>" : source === 0 ? "<small>模型未附战术说明</small>" : ""}
		${t.alternative ? "<p>备选　" + esc(t.alternative) + (t.tradeoff ? " · " + esc(t.tradeoff) : "") + "</p>" : ""}
		${t.say ? "<p>发言　" + esc(t.say) + "</p>" : ""}
		${t.plan ? "<p>计划　" + esc(t.plan) + "</p>" : ""}
		${t.target ? "<p>集火意向　" + esc(who(t.target)) + "</p>" : ""}
		${t.nextTarget ? "<p>预选目标　" + esc(who(t.nextTarget)) + "</p>" : ""}
		${t.suspect ? "<p>疑似反贼　" + esc(who(t.suspect)) + "</p>" : ""}
		${comparison ? '<div class="pd-scores">' + comparison + "</div>" : ""}
		${estimates ? '<details><summary>本地身份估计</summary><div class="pd-estimates">' + estimates + "</div></details>" : ""}
		${candidates ? "<details><summary>候选操作（" + t.options.length + "）</summary>" + candidates + "</details>" : ""}
	</article>`;
}
// 默认跨座位看模型结果。调用次数还包括聊天和失败请求，不能作为模型落子的次数。
function showObserver(g) {
	const live = !g.report;
	const traces = g.traces || [];
	const meter = g.usage;
	if (!live && observerSeat === -1) observerSeat = 0;
	const focus = observerSeat === -1 ? g.acting || 0 : observerSeat;
	const key = JSON.stringify(["observe", live, !!g.traces, observerSeat, focus, observerFilter, observerRound, observerLimit, meter, g.observation?.counts, traces.map(l => [l.length, l.at(-1)?.at]), g.drafting]);
	if (lastLog === key) return;
	lastLog = key;
	const scope = [focus, observerSeat, observerFilter, observerRound].join("/");
	const same = log.querySelector(".pd-observation")?.dataset.scope === scope;
	const scroll = same ? log.scrollTop : 0;
	const previouslyOpen = same ? new Set([...log.querySelectorAll("article details[open]")].map(x => x.closest("article").dataset.record + x.querySelector("summary").textContent)) : new Set();
	const all = traces.flatMap((list, i) => list.map(t => ({ ...t, seat: i + 1 }))).sort((x, y) => y.at - x.at);
	const scoped = all.filter(t => (!focus || t.seat === focus) && (observerRound < 0 || t.round === observerRound));
	const counts =
		live && g.observation
			? g.observation.counts.reduce((totals, row, i) => totals.map((v, j) => v + (!focus || focus === i + 1 ? row[j] : 0)), [0, 0, 0])
			: scoped.reduce(
					(sum, t) => {
						sum[traceSource(t)]++;
						return sum;
					},
					[0, 0, 0]
				);
	const shown = scoped.filter(t => traceSource(t) === observerFilter);
	const latest = all.find(t => traceSource(t) === 0);
	const used = meter?.input + meter?.output;
	const budget = edit.config?.budget;
	const unlimited = meter?.unlimited ?? edit.config?.unlimited;
	const mode = edit.config?.mode;

	const hitBudget = /预算/.test(meter?.reason || "") || all.some(t => /预算/.test(t.fallback));
	const header = `<div class="pd-who"><strong>AI 观察</strong><small>${live ? "本局" : "赛后"} · ${esc(modeLabel(edit.config))}</small></div>`;
	const meta = meter ? `<small>接口请求 ${meter.calls} 次（含聊天） · 失败 ${meter.errors} 次<br>${used.toLocaleString()}${!unlimited && budget != null ? " / " + Number(budget).toLocaleString() : ""} tokens · 约 ¥${meter.cost.toFixed(2)}${unlimited ? "<br>单局预算不限" : ""}${meter.spoken != null ? " · AI 发言 " + Number(meter.spoken) + " 条" : ""}</small>` : "";
	if (!g.traces) {
		log.innerHTML = '<section class="pd-observation">' + header + meta + "<p>" + (g.drafting && state.watch ? "选齐武将后显示决策。" : "真人参战，结算后开放决策记录和身份估计。") + "</p></section>";
		return;
	}
	const filters = ["模型", "回退", "常规本地"].map((label, i) => b("observeSource", label + " " + counts[i], i, observerFilter === i ? "selected" : "")).join("");
	const seats = Object.fromEntries(g.board.map((p, i) => [i + 1, i + 1 + " 号 " + (p.short || state.roster[i].name)]));
	const rounds = Object.fromEntries([...new Set(all.map(t => t.round))].map(n => [n, roundLabel(n)]));
	const seatPicker = '<select id="observe-seat" aria-label="按座位筛选">' + options({ 0: "全桌", ...seats, ...(live ? { "-1": "跟随行动" } : {}) }, String(observerSeat)) + "</select>";
	const roundPicker = live ? "" : '<select id="observe-round" aria-label="按轮次筛选"><option value="-1">全部轮次</option>' + options(rounds, String(observerRound)) + "</select>";
	const empty = observerFilter === 0 ? (mode === "local" ? "此局设为仅本地，未启用模型。" : state.info?.hasKey === false && !edit.config?.url?.startsWith("http://") && !latest ? "本机没有配置模型密钥。" : counts[1] ? "没有模型决策。点「回退」查看原因。" : "没有匹配的模型决策。") : "此范围没有相应记录。";
	const status = [latest ? "最近一次模型决策在" + roundLabel(latest.round) : "", hitBudget ? "已触发预算保护" : ""].filter(Boolean).join(" · ");
	const cards = shown
		.slice(0, observerLimit)
		.map(t => observerEntry(t, g))
		.join("");
	log.innerHTML = `<section class="pd-observation" data-scope="${scope}">
		${header}${meta}
		${status ? '<p class="pd-recap">' + esc(status) + "</p>" : ""}
		<div class="pd-filters">
			<div class="pd-sources">${filters}</div>
			<div class="pd-picks">${seatPicker}${roundPicker}</div>
		</div>
		${live ? "<small>" + (g.observation ? "累计次数 · 每座每类最近 8 条" : "当前仅有近期记录，结算后可看全部") + "</small>" : ""}
		${cards || '<p class="empty">' + esc(empty) + "</p>"}
		${shown.length > observerLimit ? b("observeMore", "再看较早的记录") : ""}
	</section>`;
	for (const el of log.querySelectorAll("article details")) if (previouslyOpen.has(el.closest("article").dataset.record + el.querySelector("summary").textContent)) el.open = true;
	log.scrollTop = scroll;
}
log.addEventListener("change", event => {
	if (event.target.id === "observe-seat") observerSeat = Number(event.target.value);
	else if (event.target.id === "observe-round") observerRound = Number(event.target.value);
	else return;
	observerLimit = 36;
	messages(state.game);
});
function messages(g) {
	$("#talk").hidden = state.watch || !!g.report || chatTab === "observe";
	if (chatTab === "observe" && state.host) {
		showObserver(g);
		return;
	}
	const chatting = chatTab === "chat";
	const items = chatting ? g.chats : g.log.filter(e => e.kind !== "chat");
	const key = chatTab + "-" + items.at(-1)?.seq + "-" + g.drafting;
	if (key === lastLog) return;
	const follow = !lastLog || log.scrollHeight - log.clientHeight - log.scrollTop < 40;
	lastLog = key;
	log.innerHTML =
		items
			.map(e => {
				if (!chatting) return "<p>" + esc(describe(e)) + "</p>";
				const speaker = state.roster[e.from - 1];
				return '<p class="chat' + (e.from === state.seat ? " self" : "") + '"><b>' + e.from + "号 · " + esc(speaker.name) + (g.board[e.from - 1]?.short ? " · " + esc(g.board[e.from - 1].short) : "") + "</b><span>" + esc(e.text) + "</span></p>";
			})
			.join("") || '<p class="empty">' + (chatting ? "还没有人发言" : "等待开局") + "</p>";
	if (follow) log.scrollTop = log.scrollHeight;
}
function showModelSettings(visible) {
	for (const button of nav.querySelectorAll('[data-c="settings"], [data-c="persona"]')) button.hidden = !visible;
}
function setupTable() {
	const formats = edit.formats;
	if (!formats?.[0]?.aiOptions) {
		main.innerHTML = '<section class="welcome"><h2>联机服务需要重启</h2><p>请先停止旧版牌搭子，再运行启动牌搭子.cmd。</p></section>';
		return;
	}
	const previous = $('input[name="format"]:checked');
	const nick = val("nick") ?? localStorage.getItem("pd-host") ?? "房主";
	const option = (f, ai = "") => {
		const checked = previous ? previous.value === f.id && previous.dataset.ai === ai : f.id === "identity" && ai === "native";
		const subtitle = strategies[ai] || f.size + " 人 · 真人";
		return `<label${ai ? ' class="with-ai"' : ""}><input type="radio" name="format" value="${f.id}" data-ai="${ai}" ${checked ? "checked" : ""}><span><strong>${esc(f.name)}</strong><small>${subtitle}</small></span></label>`;
	};
	const aiTables = formats.flatMap(f => f.aiOptions.filter(Boolean).map(ai => option(f, ai)));
	const humanTables = formats.filter(f => f.aiOptions.includes("")).map(f => option(f));
	main.innerHTML = `<section class="welcome tables"><div class="eyebrow">无名杀 · 好友联机</div><h1>创建牌桌</h1>
	<div class="formats" role="radiogroup" aria-label="选择模式">${aiTables.concat(humanTables).join("")}</div>
	<p id="rules" aria-live="polite"></p><div class="row"><input id="nick" aria-label="你的昵称" maxlength="16" value="${esc(nick)}" placeholder="你的昵称">${b("open", "创建房间", "", "main")}${b("observe", "AI 观战")}</div>
	<small>使用本机无名杀引擎，遵循 <a href="https://www.gnu.org/licenses/gpl-3.0.html" target="_blank" rel="noopener">GPLv3</a>。开局即表示知悉并接受该许可。</small></section>`;
	const update = () => {
		const selected = $('input[name="format"]:checked');
		const f = formats.find(item => item.id === selected.value);
		const ai = selected.dataset.ai;
		showModelSettings(ai === "configured");
		$('[data-c="observe"]').hidden = !ai;
		const policy = ai === "native" ? "空位由原生 AI 补齐，可直接开局或邀请好友。" : ai === "configured" ? modelLabel() : "需 " + f.size + " 位真人准备。";
		$("#rules").textContent = f.hint + " " + policy;
	};
	$(".tables").onchange = update;
	update();
}
function render() {
	const { host, open, roster, playing, game: g, seat, watch, info } = state;
	document.body.classList.toggle("play", playing);
	aside.hidden = !playing || !g?.board || !!g.error;
	if (aside.hidden && (!open || g?.error || frame?.id === "native-board")) resetBoard();
	$("#talk").hidden = watch || !!g?.report;
	const self = roster[seat - 1];
	const hasAI = !!state.ai;
	const custom = state.ai === "configured";
	const label = hasAI ? state.format.name + " · " + strategies[state.ai] : state.format?.name;
	document.title = "牌搭子 · " + (open ? label : "好友联机");
	$("header span").textContent = open ? label + "　/　" + roster.length + " 人" : "无名杀　/　联机";
	const controls = self?.auto ? b("auto", "接管座位") : b("auto", "普通托管") + (state.modelAuto ? b("modelAuto", state.modelAuto) : "");
	nav.innerHTML = (host && !playing ? b("settings", "模型与偏好") + b("pool", "将池 · " + edit.pool.length) + b("persona", "人格") : "") + (playing && hasAI && !g.report && self ? controls : "") + (playing && host ? (hasAI ? b("tune", "牌桌设置") : "") + (watch && !g.report ? b("pause", g.paused ? "继续" : "暂停") + b("step", "单步") + b("view", "观战视角") : "") + b("again", "回房间") : "") + (host && open ? b("close", "关闭房间", "", "danger") : "");
	if (host && playing && info.publicURL) nav.insertAdjacentHTML("afterbegin", b("publicLink", "复制公网链接"));
	if (host && roster.some(s => s.canRecover) && (playing || info.network)) nav.insertAdjacentHTML("afterbegin", b("seats", "掉线座位"));
	if (!open) {
		setupTable();
		return;
	}
	if (!playing) {
		showModelSettings(custom);
		const lobby = `<div class="bar"><h2>${watch ? "演武观战 · " : ""}${esc(label)}</h2><span class="muted">${roster.filter(s => s.connected).length} / ${roster.length} 位真人${hasAI ? " · " + roster.filter(s => s.bot).length + " 位 AI" + (host && custom ? "　" + esc(modelLabel()) : "") : " · 纯真人"}</span></div>
		<p class="muted">房主将池 · ${state.poolSize ?? edit.pool?.length ?? "—"} 将　${state.contest ? "比赛发将" : "普通发将"}　${esc(state.format.hint)}</p><div class="grid" data-size="${roster.length}">${roster.map((s, i) => `<article class="tile"><div class="row">${portrait(s.avatar, i)}<div><small>${i + 1} 号位 · ${state.format.id === "versus" ? (i === 0 || i === 3 ? "甲队 · " : "乙队 · ") : ""}${s.bot ? "AI" : i === 0 ? "房主" : "好友"}</small><b>${esc(s.name)}</b><small class="${s.ready ? "yes" : ""}">${s.bot ? (custom ? esc(s.persona) : "无名杀 AI") : s.vacant ? "待入座" : s.connected ? (s.ready ? "已准备" : "未准备") : "未连接"}</small></div></div><footer>${host ? (s.bot ? b("edit", "配置", i) + (!watch && i ? b("vacant", "留空", i) : "") : i && (hasAI || !s.vacant) ? b("kick", s.connected || !hasAI ? "移出" : "补 AI", i) : "") : s.bot || s.vacant ? b("swap", "换到这里", i) : ""}</footer></article>`).join("")}</div>
		${
			host && !watch
				? `<section class="panel"><div class="bar"><b>邀请好友　${esc(state.version || "")}</b><div class="row">${!info.network ? b("network", "开启局域网") : b("offline", "关闭邀请")}${!info.publicURL ? b("tunnel", "开启公网邀请") : ""}</div></div><small>${info.network ? "在好友端粘贴完整邀请链接。请仅分享给信任的好友。" : "默认仅本机。开启邀请会在访客端口监听局域网，公网模式另启临时隧道。"}</small>${[info.publicURL, ...info.urls]
						.filter(Boolean)
						.map((url, i) => `<p class="row"><input readonly aria-label="邀请地址" value="${esc(url)}">${b("copy", url.startsWith("https") ? "复制公网链接" : url.includes("127.0.0.1") ? "复制本机链接" : "复制局域网链接", i)}</p>`)
						.join("")}<small>${esc(info.status)}</small></section>`
				: ""
		}
		${state.draft ? draftSummary() : ""}
		${host && watch && state.format.id === "identity" ? `<div class="panel row">指定大厅座位 <select id="pinSeat">${roster.map((s, i) => `<option value="${i + 1}">${i + 1} 号 · ${esc(s.name)}</option>`).join("")}</select><select id="pinRole">${options({ "": "随机身份", ...roles })}</select><select id="pinHero">${options({ "": "随机武将", ...poolOptions() })}</select></div>` : ""}
		<div class="bar panel"><span>${host ? (hasAI ? "空位可补 AI。所有真人准备后开局。" : "真人准备 " + roster.filter(s => s.connected && s.ready).length + " / " + roster.length + "，满员后即可开局。") : "你在 " + seat + " 号位，准备后等待房主开局。"}</span>${host ? b("start", watch ? "开始观战" : "开始游戏", "", "main") : b("ready", self.ready ? "取消准备" : "准备", "", "main")}</div>`;
		if (main.innerHTML !== lobby) main.innerHTML = lobby;
		if (host) $('[data-c="start"]').disabled = roster.some(s => !s.bot && (!s.connected || !s.ready));
		return;
	}
	if (g.error) {
		resetBoard();
		main.innerHTML = `<div class="panel"><h2>引擎遇到问题</h2><p>${esc(typeof g.error === "string" ? g.error : "请等待房主处理")}</p></div>`;
		return;
	}
	if (!g.board) {
		main.innerHTML = `<section class="welcome"><h2>正在布置牌桌</h2><progress></progress><p>房主端已读取 ${g.loading} 个引擎文件</p></section>`;
		return;
	}
	nav.insertAdjacentHTML("afterbegin", b("voice", localStorage.getItem("pd-voice") === "on" ? "语音开" : "语音关"));
	$('[data-tab="observe"]').hidden = !host || !custom;
	if (host && g.usage) nav.insertAdjacentHTML("afterbegin", b("observer", "AI 观察"));
	if (host && g.blocked?.length) nav.insertAdjacentHTML("afterbegin", b("modelBlocked", "模型暂停 · 待处理 " + g.blocked.length, "", "main"));
	// 升级前已启动的服务会读取新版网页，保留尚未关闭的旧房间及其复盘入口。
	if (!Array.isArray(g.chats)) {
		aside.hidden = true;
		main.innerHTML = g.report ? results(g.report) : '<section class="panel"><p>此房间仍在旧服务中，重启服务后可使用原生界面。</p><p>' + esc(g.prompt || "等待操作") + '</p><div class="row">' + (g.moves || []).map((m, i) => b("act", m.label, i)).join("") + "</div></section>";
		return;
	}
	if (g.report) nav.insertAdjacentHTML("afterbegin", b("results", "复盘"));
	document.body.classList.add("native");
	document.body.classList.toggle("chat-open", !aside.classList.contains("fold"));
	loadBoard();
	if (!frame.classList.contains("ready")) main.innerHTML = '<section class="welcome"><h2>正在打开本地牌桌</h2>' + (slow ? "<p>请检查本地资源是否完整，当前座位已保留。</p>" + b("retryBoard", "重试载入") : "<progress></progress>") + "</section>";
	arenaState();
	messages(g);
	if (g.report && !reported) {
		reported = true;
		pop(results(g.report));
	}
}
function usage(u) {
	return `${u.unlimited ? "单局预算不限 · " : ""}模型 ${u.calls} 次 · ${u.input + u.output} tokens · 估算 ¥${u.cost.toFixed(3)} ${u.errors ? " · 失败 " + u.errors : ""} ${esc(u.reason)}`;
}
function modeLabel(c) {
	return c.mode === "pure" && c.fast ? "纯模型 · 提速" : modes[c.mode];
}
function modelLabel() {
	const c = edit.config;
	if (c.mode === "local") return "本地 AI";
	if (!state.info.hasKey && !c.url.startsWith("http://")) return c.mode === "pure" ? "纯模型 · 请先配置接口" : "本地 AI";
	return c.model + " · " + modeLabel(c) + (c.unlimited ? " · 单局预算不限" : "");
}
function poolOptions() {
	return Object.fromEntries(edit.pool.map(k => [k, edit.heroes[k]]));
}
function describe(e) {
	if (e.kind === "duelStart") return (e.by ? e.by + "号【" + e.text + "】　" : "") + e.from + "号与" + (e.targets.length ? e.targets.join("、") + "号" : "牌堆") + "拼点";
	if (e.kind.startsWith("compare")) {
		const result = e.kind === "compareResult" ? "　" + (e.winner === 0 ? "平局" : e.winner === -1 ? "牌堆胜" : e.winner + " 号胜") : e.kind === "compareChange" ? "　换牌" : "";
		return "拼点　" + e.from + "号 " + e.left.label + " 对 " + (e.to ? e.to + "号" : "牌堆") + " " + e.right.label + result;
	}
	const a = state.roster[e.from - 1]?.name || "",
		t = e.targets?.length ? " → " + e.targets.map((n, i) => n + "号" + (e.addedTargets?.[i] ? " 指向 " + e.addedTargets[i] + "号" : "")).join("、") : e.to ? " → " + e.to + " 号" : "";
	if (e.played?.name === "jiedao" && e.addedTargets?.[0]) return a + " 使用 " + e.text + "，令" + e.to + "号对" + e.addedTargets[0] + "号出杀";
	if (e.kind === "draw") return a + (e.text ? " " + e.text + "，" : " ") + "摸了 " + e.amount + " 张牌";
	if (e.kind === "useSkill" && e.awaken) return a + " 觉醒【" + e.text + "】";
	if (e.kind === "skillTarget") return a + "【" + e.text + "】" + t;
	if (e.kind === "judge" && typeof e.success === "boolean") return a + " 判定 " + e.text + (e.success ? " · 生效" : " · 失效");
	if (e.kind === "loseHp") return a + " 失去了 " + e.amount + " 点体力";
	if (e.kind === "die") return a + (e.to ? " 被 " + e.to + " 号击杀" : e.cause === "loseHp" ? " 因失去体力阵亡（无击杀者）" : " 阵亡");
	return a + ({ give: " 交给 " + e.to + " 号 " + e.amount + " 张牌", chat: "　" + e.text, start: e.text ? " · " + e.text : " 担任主公", bid: " " + e.text, skillChoice: " · " + e.text, phase: " 的回合", useCard: " 使用 " + e.text + t, respond: " 打出 " + e.text, harvest: " 亮出五谷丰登 " + (e.faces || []).map(c => c.label).join("、"), harvestPick: " 领取 " + e.text, link: " " + e.text, turnOver: " " + e.text, useSkill: " 发动 " + e.text + t, damage: " 造成 " + e.amount + " 点伤害" + t, recover: " 回复 " + e.amount + " 点体力" + t, dying: " 濒死", discard: " 弃置 " + e.text, showCards: " 展示 " + e.text, judge: " 判定 " + e.text }[e.kind] || "");
}
// 复盘网页只包含已结算的记录。用静态内容和原生折叠控件，离线阅读无需启动服务。
function reviewPage(data) {
	const { aiReview, report, usage: u, traces } = data;
	const board = aiReview.seats.map(s => ({ short: s.hero }));
	const who = n => (n ? n + " 号 " + (board[n - 1]?.short || "") : "全桌");
	const entries = traces.flatMap((list, i) => list.map(t => ({ ...t, seat: i + 1 }))).sort((a, b) => a.at - b.at);
	const decisions = entries.filter(t => t.via === "模型");
	const section = (title, items, render, open = false) => `<details ${open ? "open" : ""}><summary>${esc(title)} · ${items.length} 条</summary><section>${items.map(render).join("")}</section></details>`;
	const card = t => observerEntry(t, { board });
	const chat = t => {
		const trigger = data.events[(t.trigger?.at(-1) || 0) - 1];
		const context = trigger ? who(trigger.from) + " " + (trigger.text || trigger.kind) : t.action;
		return `<article><div class="pd-who"><strong>${esc(who(t.speaker))}</strong><small>${roundLabel(t.round)}</small></div>
		<small>${esc(t.source)}　${esc(context)}</small><h4>${esc(t.status || "未完成")}</h4>
		${t.text ? "<p>「" + esc(t.text) + "」</p>" : ""}
		${[t.selection, t.purpose, t.fallback]
			.filter(Boolean)
			.map(x => "<p>" + esc(x) + "</p>")
			.join("")}</article>`;
	};
	return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
	<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';base-uri 'none'">
	<title>牌搭子 · AI 复盘</title><style>
	body{margin:0;background:#191d19;color:#efe8d9;font:16px/1.6 "Microsoft YaHei",sans-serif}
	main{max-width:1120px;margin:auto;padding:24px 5vw 70px}h1,h4,summary{color:#f3d29a}h4{margin:8px 0;font-size:18px}
	summary{cursor:pointer}main>details>summary{padding:13px 0;border-top:1px solid #514833}
	section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:12px;margin-bottom:16px}
	article{border:1px solid #514c3e;border-radius:10px;background:#292923;padding:15px;overflow-wrap:anywhere}
	article[data-source="0"]{background:#24332c;border-color:#476553}
	.pd-who,.pd-scores div{display:flex;justify-content:space-between;gap:8px}
	small,.pd-estimates,.pd-scores{color:#cdbda2;font-size:13px}.pd-estimates span{display:inline-block;margin-right:12px}
	p{margin:8px 0 12px}strong{color:#aedbbe}</style></head><body><main>
	<h1>牌搭子 · AI 复盘</h1><p>${esc(report.summary)}　·　${Number(report.rounds)} 轮</p>
	<p>${u.calls} 次模型请求，含 ${u.chatCalls} 次单独的发言判断及回复请求。AI 共发言 ${u.spoken} 条。用量 ${u.input + u.output} tokens，估算 ¥${u.cost.toFixed(3)}。</p>
	<p>${esc(modeLabel(aiReview) || "")}　记录展示模型的简短战术说明、意向与实际选择。候选评分和身份概率来自本地规则，计划可能随牌局改变。</p>
	${section("模型决策", decisions, card, true)}
	${section("发言与沉默", aiReview.conversation, chat)}
	${section(
		"回退到本地",
		entries.filter(t => t.fallback),
		card
	)}
	<h2>按座位查全部决策</h2>
	${aiReview.seats
		.map((s, i) =>
			section(
				who(i + 1) + " · " + s.name + " · " + s.role,
				entries.filter(t => t.seat === i + 1),
				card
			)
		)
		.join("")}
	</main></body></html>`;
}
function results(r) {
	return `<section class="result"><div class="bar"><h2>${esc(r.summary)}</h2>${state.host ? b("export", "导出复盘 JSON") + (state.native ? "" : b("observer", "AI 观察") + b("aiReview", "导出 AI 复盘网页")) : ""}</div><table><tr>${["座位", "身份", "回合", "存活轮", "伤害", "受伤", "回复", "技能", ...(state.native ? [] : ["猜身份", "AI 用时"]), "将胜/场", "阵营胜/场"].map(t => "<th>" + t + "</th>").join("")}</tr>${r.stats.map(s => `<tr>${[s.seat + " " + s.name, (r.roles || roles)[s.role] + (s.won ? " · 胜" : ""), s.turns, s.life, s.damage, s.taken, s.heal, s.skills, ...(state.native ? [] : [s.accuracy + "%", s.ms + "ms"]), ...(s.groups || [s.hero, s.role]).map(k => r.totals[k].wins + "/" + r.totals[k].games)].map(t => "<td>" + esc(t) + "</td>").join("")}</tr>`).join("")}</table></section>`;
}
const field = (label, key, val, type = "text", extra = "") => `<label>${label}<input id="${key}" type="${type}" value="${esc(val)}" ${extra}></label>`;
const select = (label, key, items, val) => `<label>${label}<select id="${key}">${options(items, val)}</select></label>`;
const check = (label, key, val) => `<label><span><input id="${key}" type="checkbox" ${val ? "checked" : ""}> ${label}</span></label>`;
const numeric = { think: "思考时间（毫秒）", speed: "倍速 0.25–25", timeout: "超时（毫秒）", concurrency: "最大并发", budget: "单局 Token 预算", money: "单局费用预算（元）", inputPrice: "输入单价（元 / 百万）", outputPrice: "输出单价（元 / 百万）" };
const val = k => $("#" + k)?.value;
function config(tune) {
	const c = edit.config;
	if (tune && state.native) {
		pop(`<h2>无名杀原生 AI</h2><p class="muted">默认 1 倍，AI 每次用牌停留约 1 秒。调到 0.5 倍可看得更慢。所有原生 AI 牌桌共用此设置。</p><div class="fields">${field("操作倍速", "speed", c.nativeSpeed, "number", 'step="any" min="0.25" max="25"')}</div><p>${b("applyTune", "应用设置", "", "main")}</p>`);
		return;
	}
	const people = state.roster.map((s, i) => (s.bot ? b("mute", (s.mute ? "取消静音 " : "静音 ") + s.name, i) : "")).join("");
	pop(`<h2>${tune ? "牌桌设置" : "模型与偏好"}</h2><p class="muted">${tune ? usage(state.game.usage || { calls: 0, input: 0, output: 0, cost: 0 }) : "本机 HTTP 接口可留空密钥。云端密钥仅存服务进程内存。纯模型会逐步问模型，耗时和用量更高，失败时由房主重试或让本地代选一步。"}</p><div class="fields">
	${tune ? "" : field("接口 Base URL", "url", c.url) + field("默认模型", "model", c.model) + field("API Key" + (state.info.hasKey ? "（已配置，留空沿用）" : ""), "key", "", "password", 'autocomplete="new-password"') + select("决策模式", "mode", modes, c.mode) + check("清除已有密钥", "clearKey", false) + check("不限单局 Token 和费用（持续生效，按实际用量计费）", "unlimited", c.unlimited) + check("跨局记忆", "cross", c.cross) + check("记录全部候选操作（纯模型必开）", "debug", c.debug)}
	${tune ? "" : check("纯模型提速 · 精简上下文，随操作发言", "fast", c.fast)}
	${Object.entries(numeric)
		.filter(([k]) => !tune || k === "speed")
		.map(([k, l]) => field(l, k, c[k], "number", 'step="any"'))
		.join("")}
	${check("关闭全部 AI 发言", "muted", c.muted)}</div><p class="row">${b(tune ? "applyTune" : "save", "应用设置", "", "main")}${b("forget", "清除跨局记忆")}</p>${tune ? '<div class="row">' + people + "</div>" : ""}`);
	if (!tune) {
		const syncMode = () => {
			const pure = val("mode") === "pure";
			$("#fast").disabled = !pure;
			$("#debug").disabled = pure;
			$("#debug").checked = pure || c.debug;
		};
		$("#mode").onchange = syncMode;
		syncMode();
		const syncLimits = () => {
			for (const k of ["budget", "money"]) $("#" + k).disabled = $("#unlimited").checked;
		};
		$("#unlimited").onchange = syncLimits;
		syncLimits();
	}
}
function showPerson(p = edit.people[0]) {
	pop(`<h2>玩家人格</h2>${select("选择模板", "template", Object.fromEntries(edit.people.map(x => [x.name, x.name])), p.name)}<div class="fields">${field("人格名称（改名即新增）", "personName", p.name)}${field("风险偏好 1–10", "risk", p.risk, "number")}${field("健谈程度 1–10", "talkLevel", p.talk, "number")}<label class="wide">性格与战术<textarea rows="4" id="bio">${esc(p.style)}</textarea></label></div>${b("savePerson", "保存人格", "", "main")}`);
	$("#template").onchange = () => showPerson(edit.people.find(q => q.name === val("template")));
}
function profile(i) {
	const s = state.roster[i];
	const strategy = state.native ? "" : select("人格", "person", Object.fromEntries(edit.people.map(p => [p.name, p.name])), s.persona) + field("独立模型（留空跟随默认）", "botModel", s.model);
	pop(`<h2>${i + 1} 号位</h2><div class="fields">${field("昵称", "botName", s.name)}${strategy}${select("大厅头像", "avatar", edit.heroes, s.avatar)}</div>${b("saveBot", "保存座位", i, "main")}`);
	if (state.native) return;
	$("#person").onchange = () => {
		$("#botName").value = val("person");
	};
}
function draftSummary() {
	const { others, lord, counts } = state.draft;
	const individual = counts.flatMap((n, i) => (n == null ? [] : [esc(state.roster[i].name) + " " + n + " 选 1"]));
	return `<div class="panel bar"><div><b>非主公 ${others} 选 1</b>　主公${lord == null ? "按原规则" : " " + lord + " 选 1"}${individual.length ? "<br><small>单独设置　" + individual.join("、") + "</small>" : ""}</div>${state.host ? b("draft", "选将数量") : ""}</div>`;
}
function draftSettings() {
	const { roster, draft, poolSize } = state;
	const limit = `min="1" max="${Object.keys(edit.heroes).length}" step="1" inputmode="numeric"`;
	pop(`<form id="draftForm"><h2>选将数量</h2>
		<div class="fields">${field("非主公默认数量", "draftOthers", draft.others, "number", limit + " required")}${field("主公总数", "draftLord", draft.lord, "number", limit + ' placeholder="各势力常备主 + 3 名普通将"')}</div>
		<h3>按玩家单独设置</h3>
		<small>留空跟随上方规则。填入后即使当主公也用这个数量。单人设置随玩家换座，仅在本房间有效。</small>
		<div class="fields">${roster.map((s, i) => field(i + 1 + " 号 · " + esc(s.name), "draftSeat" + i, draft.counts[i], "number", limit + ' placeholder="跟随默认"')).join("")}</div>
		<p class="muted">当前将池 ${poolSize} 将。将池不足时，非主公轮流分配，实际数量可能减少。${state.watch ? "指定武将的玩家直接使用指定武将。" : ""}</p>
		<div class="bar"><button type="button" id="resetDraft">恢复默认</button><button type="submit" class="main">应用选将数量</button></div></form>`);
	$("#resetDraft").onclick = () => {
		$("#draftOthers").value = 5;
		$("#draftLord").value = "";
		roster.forEach((_, i) => ($("#draftSeat" + i).value = ""));
	};
	$("#draftForm").onsubmit = e => {
		e.preventDefault();
		const count = id => (val(id) === "" ? null : Number(val(id)));
		send("draft", { others: count("draftOthers"), lord: count("draftLord"), counts: roster.map((_, i) => count("draftSeat" + i)), names: roster.map(s => s.name) });
		modal.close();
	};
}
function pool() {
	if (!edit.byPack) return toast("请重启牌搭子服务以使用新版将池");
	const all = Object.keys(edit.heroes);
	const presets = [{ name: "当前将池", ids: edit.pool, contest: state.contest }, { name: "默认名单", ids: edit.reference }, { name: "比赛预设", ids: edit.reference, contest: true }, { name: "全部武将", ids: all }, ...edit.presets];
	let selected = new Set(edit.pool);
	pop(`<section class="pool-editor"><h2>房主将池</h2>
		<div class="row"><label>载入 <select id="preset">${presets.map(({ name, ids }, i) => `<option value="${i}">${esc(name)} · ${ids.length}</option>`).join("")}</select></label>
		<label>发将 <select id="poolRules">${options({ normal: "普通规则", contest: "比赛规则" }, state.contest ? "contest" : "normal")}</select></label></div>
		<p class="muted" id="poolHint"></p>
		<div class="row"><input type="search" id="poolQuery" placeholder="搜索武将名或编号" aria-label="搜索武将名或编号"><select id="poolPack" aria-label="筛选武将包">${options({ "": "全部武将包", ...edit.packs })}</select><label><input type="checkbox" id="poolPicked">只看已选</label></div>
		<div class="row"><strong class="yes" id="poolCount" aria-live="polite"></strong><button id="pickShown">选中筛选结果</button><button id="clearShown">取消筛选结果</button></div>
		<div id="poolList"></div>
		<div class="row"><input id="poolName" maxlength="16" placeholder="另存预设名（可空）" aria-label="预设名"><button id="savePool" class="main">应用将池</button></div></section>`);
	const list = $("#poolList");
	const hint = () => {
		$("#poolHint").textContent = val("poolRules") === "contest" ? "比赛规则启用仅主和指定同名替换。军八主公四常备加六普通，反七、忠八、内九。" : "只有勾选的武将会进入将池，各版本独立发放。好友使用房主的将池。";
	};
	let shown = [];
	const count = () => {
		$("#poolCount").textContent = "已启用 " + selected.size + " 将　当前显示 " + shown.length;
		$("#savePool").disabled = !selected.size;
		$("#pickShown").disabled = $("#clearShown").disabled = !shown.length;
	};
	const renderList = () => {
		const query = val("poolQuery").trim().toLowerCase();
		const pack = val("poolPack");
		const picked = $("#poolPicked").checked;
		shown = [];
		const groups = [];
		for (const [key, ids] of Object.entries(edit.byPack)) {
			if (pack && key !== pack) continue;
			const visible = ids.filter(id => (!picked || selected.has(id)) && (!query || (edit.heroes[id] + " " + id).toLowerCase().includes(query)));
			if (!visible.length) continue;
			shown.push(...visible);
			groups.push(`<h3>${esc(edit.packs[key])} · ${visible.length}</h3><div class="pool-heroes">${visible.map(id => `<label title="${esc(id)}"><input type="checkbox" name="hero" value="${esc(id)}" ${selected.has(id) ? "checked" : ""}>${esc(edit.heroes[id])}</label>`).join("")}</div>`);
		}
		list.innerHTML = groups.join("") || '<p class="muted">没有匹配的武将，请调整筛选条件。</p>';
		count();
	};
	const filter = () => {
		renderList();
		list.scrollTop = 0;
	};
	$("#poolQuery").oninput = $("#poolPack").onchange = $("#poolPicked").onchange = filter;
	$("#poolRules").onchange = hint;
	$("#preset").onchange = () => {
		const preset = presets[val("preset")];
		selected = new Set(preset.ids);
		$("#poolRules").value = preset.contest ? "contest" : "normal";
		hint();
		filter();
	};
	list.onchange = ({ target }) => {
		if (target.checked) selected.add(target.value);
		else selected.delete(target.value);
		if ($("#poolPicked").checked && !target.checked) renderList();
		else count();
	};
	$("#pickShown").onclick = () => {
		for (const id of shown) selected.add(id);
		renderList();
	};
	$("#clearShown").onclick = () => {
		for (const id of shown) selected.delete(id);
		renderList();
	};
	$("#savePool").onclick = () => {
		const name = val("poolName").trim();
		if (name && edit.presets.some(p => p.name === name) && !confirm("覆盖同名预设「" + name + "」？")) return;
		send("pool", { ids: [...selected], name, contest: val("poolRules") === "contest" });
		modal.close();
	};
	hint();
	renderList();
}
function act(index) {
	if (!state.game?.ticket || locked || ws.readyState !== WebSocket.OPEN) return;
	if (main.dataset.ticket !== String(state.game.ticket)) return;
	locked = true;
	send(state.version?.startsWith("pd2-") ? "act" : "result", { index, ticket: state.game.ticket });
}
function command(type, i) {
	const d = state,
		g = d.game,
		s = d.roster?.[i],
		c = edit.config;
	switch (type) {
		case "modelBlocked":
			if (!d.host || !g?.blocked?.length) return;
			pop("<h2>等待模型决策</h2><p>当前选择已保留。重试会重新请求模型，单步代选会在复盘中单独标记。</p>" + g.blocked.map(x => "<p>" + x.seat + " 号 · " + esc(x.reason) + '</p><div class="row">' + b("retryModel", "重试模型", x.id, "main") + b("localOnce", "仅此步用本地规则", x.id) + "</div>").join(""));
			break;
		case "retryModel":
		case "localOnce":
			send(type, { index: i });
			modal.close();
			break;
		case "voice":
			localStorage.setItem("pd-voice", localStorage.getItem("pd-voice") === "on" ? "off" : "on");
			render();
			break;
		case "aiReview":
			if (d.host && g?.report) send("export", { format: "html" });
			break;
		case "observer":
			if (!d.host) return;
			modal.close();
			if (aside.classList.contains("fold")) toggleChat();
			$('[data-tab="observe"]').click();
			break;
		case "observeSource":
			observerFilter = i;
			observerLimit = 36;
			messages(g);
			break;
		case "observeMore":
			observerLimit += 36;
			messages(g);
			break;
		case "talkPanel":
			toggleChat();
			break;
		case "retryBoard":
			clearTimeout(loadTimer);
			frame?.remove();
			ready = false;
			slow = false;
			render();
			break;
		case "restore":
			if (client) return joinLocal(val("link"), val("recovery").trim());
			send("join", { invite, code: val("recovery").trim() });
			break;
		case "seats":
			pop("<h2>掉线座位</h2><p>好友用原浏览器重新打开邀请即可回座。丢失凭证时，给对应座位生成一次性恢复码。</p>" + d.roster.map((s, j) => (s.canRecover ? '<div class="row">' + esc(j + 1 + "号 · " + s.name) + b("recoverSeat", "生成恢复码", j) + (state.ai && g?.drafting && (g.waiting?.includes(j + 1) || g.acting === j + 1) ? b("standin", "交给 AI 选将", j) : "") + "</div>" : "")).join(""));
			break;
		case "standin":
			send(type, { index: i });
			modal.close();
			break;
		case "join":
			guestName = val("nick");
			sessionStorage.setItem("pd-name", guestName);
			if (client) return joinLocal(val("link"));
			send("join", { invite, name: guestName });
			break;
		case "open":
		case "observe": {
			const selected = $('input[name="format"]:checked');
			localStorage.setItem("pd-host", val("nick"));
			send("open", { format: selected.value, ai: selected.dataset.ai, watch: type === "observe", name: val("nick") });
			break;
		}
		case "start":
			send(type, { seat: +val("pinSeat"), role: val("pinRole"), hero: val("pinHero") });
			break;
		case "publicLink": {
			if (!d.host || !d.info.publicURL) return;
			const url = d.info.publicURL;
			const manual = () => {
				pop('<h2>当前公网链接</h2><p>若邀请地址已变，请同时给原玩家发送座位恢复码。</p><input id="publicURL" aria-label="当前公网链接" readonly value="' + esc(url) + '">');
				$("#publicURL").select();
			};
			if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(() => toast("已复制当前公网链接"), manual);
			else manual();
			break;
		}
		case "copy": {
			const input = document.querySelectorAll(".panel input")[i];
			input.select();
			navigator.clipboard.writeText(input.value).then(
				() => toast("邀请链接已复制"),
				() => toast("已选中链接，请复制")
			);
			break;
		}
		case "settings":
		case "tune":
			config(type === "tune");
			break;
		case "save":
		case "applyTune": {
			const data = { ...c, muted: $("#muted")?.checked ?? c.muted };
			for (const k of Object.keys(numeric)) if ($("#" + k)) data[k] = Number(val(k));
			if (type === "save") {
				Object.assign(data, { model: val("model"), url: val("url"), mode: val("mode"), fast: $("#fast").checked, unlimited: $("#unlimited").checked, debug: $("#debug").checked, cross: $("#cross").checked });
				send("save", { config: data, key: val("key"), clearKey: $("#clearKey").checked });
				$("#key").value = "";
			} else send("tune", state.native ? { nativeSpeed: data.speed } : data);
			modal.close();
			break;
		}
		case "pool":
			pool();
			break;
		case "draft":
			if (d.host && d.draft && !d.playing) draftSettings();
			break;
		case "persona":
			showPerson();
			break;
		case "savePerson":
			send("persona", { value: { name: val("personName"), risk: +val("risk"), talk: +val("talkLevel"), style: val("bio") } });
			modal.close();
			break;
		case "edit":
			profile(i);
			break;
		case "saveBot":
			send("edit", { index: i, name: val("botName"), model: val("botModel"), avatar: val("avatar"), persona: val("person") });
			modal.close();
			break;
		case "mute":
			send(type, { index: i });
			modal.close();
			break;
		case "throw":
			send("emotion", { to: detailSeat, index: i });
			modal.close();
			break;
		case "results":
			pop(results(g.report));
			break;
		case "detail": {
			detailSeat = i + 1;
			const p = g.board[i];
			pop(`<h2>${p.n} 号 · ${esc(p.name || s.name)}</h2><p>${esc(s.name)}　${s.bot ? (d.native ? "无名杀 AI" : esc(s.persona)) : "真人"}　${esc(d.format.roles[p.role || (d.seat === p.n ? g.role : "")] || "")}</p><p>装备　${esc(p.equip.join("、") || "无")}</p><p>判定　${esc(p.judge.join("、") || "无")}</p><p>标记　${esc(p.marks.join("、") || "无")}</p>${p.skills.map(t => "<p>" + esc(t) + "</p>").join("")}${g.all ? "<p>手牌　" + esc(g.all[i].hand.map(x => x.label).join("、")) + "</p>" : ""}${!d.watch && d.seat !== p.n && !g.report ? '<div class="row">' + ["鲜花", "鸡蛋", "酒杯", "拖鞋"].map((label, j) => b("throw", j + 1 + " " + label, j)).join("") + "</div>" : ""}${d.host && s.bot && !d.native ? b("mute", s.mute ? "取消静音" : "静音", i) : ""}`);
			break;
		}
		case "view":
			pop('<h2>观战视角</h2><div class="row">' + b("focus", "全身份", 0) + d.roster.map((s, j) => b("focus", j + 1 + " 号 " + s.name, j + 1)).join("") + "</div>");
			break;
		case "focus":
			send("view", { n: i });
			modal.close();
			break;
		case "act":
			act(i);
			break;
		case "again":
		case "close":
		case "offline":
		case "forget":
		case "kick":
			if ((type === "again" && g?.report) || confirm({ again: "结束当前牌局并回到房间？", close: "关闭房间并让邀请失效？", offline: "断开所有访客并停止对外服务？", forget: "删除全部跨局记忆？", kick: state.ai ? "将此位置替换为 AI？" : "移出这位好友，重新开放座位？" }[type])) send(type, { index: i });
			break;
		default:
			send(type, { index: i });
	}
}
document.addEventListener("click", e => {
	const node = e.target.closest("button[data-c]");
	if (node) command(node.dataset.c, Number(node.dataset.i));
});
$("#cancel").onclick = () => modal.close();
$("#toggle").onclick = () => toggleChat();
for (const btn of document.querySelectorAll("[data-tab]"))
	btn.onclick = () => {
		chatTab = btn.dataset.tab;
		lastLog = null;
		for (const item of document.querySelectorAll("[data-tab]")) item.setAttribute("aria-pressed", String(item === btn));
		messages(state.game);
	};
if (innerWidth < 1051) aside.classList.add("fold");
$("#talk").onsubmit = e => {
	e.preventDefault();
	const text = val("text").trim();
	if (text) {
		send("chat", { text });
		if (chatTab !== "chat") $('[data-tab="chat"]').click();
	}
	$("#text").value = "";
	if (innerWidth < 1051) toggleChat();
	else frame?.focus();
};
document.addEventListener("keydown", e => {
	if (e.key === "Enter" && e.target.id === "recovery" && !e.isComposing) command("restore");
	if (e.key === "Enter" && e.target.id === "nick" && !e.isComposing) command(state.host ? "open" : "join");
	if (modal.open || e.isComposing || e.repeat || !state.game?.board || !frame?.isConnected) return;
	if (e.key === "Escape" && !aside.classList.contains("fold")) toggleChat();
	if (e.target.closest("input,select,textarea,[contenteditable]")) return;
	const digit = e.code?.match(/^(?:Numpad|Digit)([1-4])$/)?.[1] || e.key;
	if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && /^[1-4]$/.test(digit) && frame.matches(":hover")) {
		e.preventDefault();
		sendFrame({ type: "shortcut", index: Number(digit) - 1 });
		return;
	}
	if (e.target.closest("button")) return;
	if (e.key === "Enter") {
		e.preventDefault();
		toggleChat(true);
	}
});
if (location.protocol !== "https:") document.body.classList.add("local");
if (client) {
	guest();
	const last = sessionStorage.getItem("pd-current");
	if (last) joinLocal(last);
} else connect();
