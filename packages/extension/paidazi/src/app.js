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
			link.href = URL.createObjectURL(new Blob([JSON.stringify(d.value, null, 2)], { type: "application/json" }));
			link.download = "牌搭子-" + Date.now() + ".json";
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
	main.innerHTML = `<section class="welcome"><div class="eyebrow">好友邀请</div><h1>入座开杀</h1><p>输入昵称加入这桌军争八人局。</p><div class="row"><input maxlength="16" id="nick" placeholder="你的昵称" value="${esc(guestName)}">${b("join", "进入房间", "", "main")}</div><details class="recover"><summary>恢复座位</summary><p>换了浏览器或清除了记录？请向房主索取恢复码。</p><div class="row"><input id="recovery" maxlength="16" autocomplete="off" placeholder="一次性恢复码">${b("restore", "恢复座位")}</div></details><small>牌局与聊天由房主管理。启用模型时，公开牌局和聊天会发送至房主配置的服务。</small></section>`;
}

function loadBoard() {
	if (frame?.isConnected) return;
	frame = document.createElement("iframe");
	frame.id = "native-board";
	frame.title = "无名杀 · 军争身份场";
	frame.src = "/arena";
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
	observerSeat = 0;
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
	sendFrame({ type: "state", game: g, roster, seat, watch, view, buttons, voice: localStorage.getItem("pd-voice") === "on" });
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
			if (d.ticket === state.game?.ticket) act(d.index);
			break;
		case "command":
			if ([...nav.querySelectorAll("[data-c]")].some(b => b.dataset.c === d.cmd)) command(d.cmd);
			break;
		case "inspect": {
			const move = state.game?.moves?.[d.index];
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
let observerSeat = 0;
function showObserver(g) {
	const live = !g.report;
	const traces = g.traces || [];
	const meter = g.usage;
	const focus = observerSeat || (state.roster[g.acting - 1]?.bot ? g.acting : traces.map((list, i) => [i + 1, list.at(-1)?.at || 0]).sort((a, b) => b[1] - a[1])[0]?.[0]) || 1 + state.roster.findIndex(x => x.bot) || 1;
	const history = traces[focus - 1] || [];
	const u = meter?.seats?.[focus - 1];
	const key = JSON.stringify(["observe", focus, observerSeat, meter, history.length, history.at(-1)?.at, !!g.traces, live, g.board[focus - 1]?.name]);
	if (lastLog === key) return;
	lastLog = key;
	const previous = log.querySelector(".pd-observation");
	const scroll = previous?.dataset.seat === String(focus) ? log.scrollTop : 0;
	const cards = history
		.slice()
		.reverse()
		.map(t => {
			const estimates = Object.entries(t.guesses || {})
				.map(([n, row]) => {
					const [role, pct] = Object.entries(row).sort((a, b) => b[1] - a[1])[0];
					return "<span>" + esc(n) + "号 " + esc(roles[role]?.[0]) + " " + esc(pct) + "%</span>";
				})
				.join("");
			return `<article><small>${t.round ? "第 " + Number(t.round) + " 轮" : "选将"}　${esc(t.model || t.via)} · ${Number(t.ms)} ms</small>
			<h4>${esc(t.action)}</h4>${t.prompt ? "<small>" + esc(t.prompt) + "</small>" : ""}
			${t.reason ? "<p>" + esc(t.reason) + "</p>" : ""}
			${t.fallback ? "<p>转本地 · " + esc(t.fallback) + "</p>" : ""}
			${t.plan ? "<p>后续计划　" + esc(t.plan) + "</p>" : ""}
			${t.target ? "<p>集火 " + Number(t.target) + " 号</p>" : ""}
			${t.suspect ? "<p>怀疑 " + Number(t.suspect) + " 号是反贼</p>" : ""}
			${estimates ? '<details><summary>本地身份估计</summary><div class="pd-estimates">' + estimates + "</div></details>" : ""}
			${t.options ? "<details><summary>候选操作</summary>" + esc(t.options.join(" · ")) + "</details>" : ""}</article>`;
		})
		.join("");
	log.innerHTML = `<section class="pd-observation" data-seat="${focus}">
		<h3>AI 观察　<small>${live ? "本局" : "赛后"}</small></h3>
		<small>${meter ? usage(meter) : ""}</small>
		<div class="pd-seats">${state.roster.map((s, i) => b("observeSeat", i + 1 + "号", i + 1, i + 1 === focus ? "selected" : "")).join("")}</div>
		${live ? b("observeSeat", observerSeat ? "跟随行动" : "正在跟随", 0, "pd-follow") : ""}
		<strong>${esc(state.roster[focus - 1].name)}　${esc(g.board[focus - 1].short)}</strong>
		<p>${u ? u.calls + " 次调用 · " + u.tokens + " tokens" : ""}</p>
		${!g.traces ? "<p>" + (g.drafting && state.watch ? "选将结束后显示决策。" : "对局中只展示用量。结算后可按座位查看决策，避免泄露身份和手牌。") + "</p>" : cards || "<p>该座位暂无 AI 决策。</p>"}
		</section>`;
	log.scrollTop = scroll;
}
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
function render() {
	const { host, open, roster, playing, game: g, seat, watch, info } = state;
	document.body.classList.toggle("play", playing);
	aside.hidden = !playing || !g?.board || !!g.error;
	if (aside.hidden && (!open || g?.error || frame?.id === "native-board")) resetBoard();
	$("#talk").hidden = watch || !!g?.report;
	const self = roster[seat - 1];
	nav.innerHTML = (host && !playing ? b("settings", "模型与偏好") + b("pool", "将池 · " + edit.pool.length) + b("persona", "人格") : "") + (playing && !g.report && self ? b("auto", self.auto ? "接管座位" : "托管") : "") + (playing && host ? b("tune", "牌桌设置") + (watch && !g.report ? b("pause", g.paused ? "继续" : "暂停") + b("step", "单步") + b("view", "观战视角") : "") + b("again", "回房间") : "") + (host && open ? b("close", "关闭房间", "", "danger") : "");
	if (host && playing && info.publicURL) nav.insertAdjacentHTML("afterbegin", b("publicLink", "复制公网链接"));
	if (host && roster.some(s => s.canRecover) && (playing || info.network)) nav.insertAdjacentHTML("afterbegin", b("seats", "掉线座位"));
	if (!open) {
		main.innerHTML = `<section class="welcome"><div class="eyebrow">军争身份 · 八人一桌</div><h1>今晚，谁是忠臣？</h1><p>邀好友入座，空位由 AI 补齐。也可以旁观八个 AI 互相试探。</p><div class="row"><input id="nick" maxlength="16" value="${esc(localStorage.getItem("pd-host") || "房主")}" placeholder="你的昵称">${b("open", "创建房间", "", "main")}${b("observe", "AI 观战")}</div><p class="yes">${modelLabel()}　·　${edit.pool.length} 名武将</p><small>使用本机无名杀引擎，遵循 <a href="https://www.gnu.org/licenses/gpl-3.0.html" target="_blank" rel="noopener">GPLv3</a>。开局即表示知悉并接受该许可。原版仍可单独启动。</small></section>`;
		return;
	}
	if (!playing) {
		const lobby = `<div class="bar"><h2>${watch ? "演武观战" : "军争八人桌"}</h2><span class="muted">${roster.filter(s => s.connected).length} 位真人 · ${roster.filter(s => s.bot).length} 位 AI${host ? "　" + modelLabel() : ""}</span></div>
		<div class="grid">${roster.map((s, i) => `<article class="tile"><div class="row">${portrait(s.avatar, i)}<div><small>${i + 1} 号位 · ${s.bot ? "AI" : i === 0 ? "房主" : "好友"}</small><b>${esc(s.name)}</b><small class="${s.ready ? "yes" : ""}">${s.bot ? esc(s.persona) : s.connected ? (s.ready ? "已准备" : "未准备") : "未连接"}</small></div></div><footer>${host ? (s.bot ? b("edit", "配置", i) + (!watch && i ? b("vacant", "留空", i) : "") : i ? b("kick", s.connected ? "移出" : "补 AI", i) : "") : s.bot ? b("swap", "换到这里", i) : ""}</footer></article>`).join("")}</div>
		${
			host && !watch
				? `<section class="panel"><div class="bar"><b>邀请好友　${esc(state.version || "")}</b><div class="row">${!info.network ? b("network", "开启局域网") : b("offline", "关闭邀请")}${!info.publicURL ? b("tunnel", "开启公网邀请") : ""}</div></div><small>${info.network ? "在好友端粘贴完整邀请链接。请仅分享给信任的好友。" : "默认仅本机。开启邀请会在访客端口监听局域网，公网模式另启临时隧道。"}</small>${[info.publicURL, ...info.urls]
						.filter(Boolean)
						.map((url, i) => `<p class="row"><input readonly aria-label="邀请地址" value="${esc(url)}">${b("copy", url.startsWith("https") ? "复制公网链接" : url.includes("127.0.0.1") ? "复制本机链接" : "复制局域网链接", i)}</p>`)
						.join("")}<small>${esc(info.status)}</small></section>`
				: ""
		}
		${host && watch ? `<div class="panel row">指定大厅座位 <select id="pinSeat">${roster.map((s, i) => `<option value="${i + 1}">${i + 1} 号 · ${esc(s.name)}</option>`).join("")}</select><select id="pinRole">${options({ "": "随机身份", ...roles })}</select><select id="pinHero">${options({ "": "随机武将", ...poolOptions() })}</select></div>` : ""}
		<div class="bar panel"><span>${host ? "空位可补 AI。所有真人准备后开局。" : "你在 " + seat + " 号位，准备后等待房主开局。"}</span>${host ? b("start", watch ? "开始观战" : "开始游戏", "", "main") : b("ready", self.ready ? "取消准备" : "准备", "", "main")}</div>`;
		if (main.innerHTML !== lobby) main.innerHTML = lobby;
		return;
	}
	if (g.error) {
		main.innerHTML = `<div class="panel"><h2>引擎遇到问题</h2><p>${esc(typeof g.error === "string" ? g.error : "请等待房主处理")}</p></div>`;
		return;
	}
	if (!g.board) {
		main.innerHTML = `<section class="welcome"><h2>正在布置牌桌</h2><progress></progress><p>房主端已读取 ${g.loading} 个引擎文件</p></section>`;
		return;
	}
	nav.insertAdjacentHTML("afterbegin", b("voice", localStorage.getItem("pd-voice") === "on" ? "语音开" : "语音关"));
	$('[data-tab="observe"]').hidden = !host;
	if (host && g.usage) nav.insertAdjacentHTML("afterbegin", b("observer", "AI 观察"));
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
	return `模型 ${u.calls} 次 · ${u.input + u.output} tokens · 估算 ¥${u.cost.toFixed(3)} ${u.errors ? " · 失败 " + u.errors : ""} ${esc(u.reason)}`;
}
function modelLabel() {
	return edit.config.mode === "local" || (!state.info.hasKey && !edit.config.url.startsWith("http://")) ? "本地 AI" : esc(edit.config.model);
}
function poolOptions() {
	return Object.fromEntries(edit.pool.map(k => [k, edit.heroes[k]]));
}
function describe(e) {
	if (e.kind.startsWith("compare")) {
		const result = e.kind === "compareResult" ? "　" + (e.winner === 0 ? "平局" : e.winner === -1 ? "牌堆胜" : e.winner + " 号胜") : e.kind === "compareChange" ? "　换牌" : "";
		return "拼点　" + e.from + "号 " + e.left.label + " 对 " + (e.to ? e.to + "号" : "牌堆") + " " + e.right.label + result;
	}
	const a = state.roster[e.from - 1]?.name || "",
		t = e.to ? " → " + e.to + " 号" : "";
	return a + ({ draw: " 摸了 " + e.amount + " 张牌", give: " 交给 " + e.to + " 号 " + e.amount + " 张牌", chat: "　" + e.text, start: " 担任主公", phase: " 的回合", useCard: " 使用 " + e.text + t, respond: " 打出 " + e.text, harvest: " 亮出五谷丰登 " + (e.faces || []).map(c => c.label).join("、"), harvestPick: " 领取 " + e.text, link: " " + e.text, turnOver: " " + e.text, useSkill: " 发动 " + e.text + t, damage: " 造成 " + e.amount + " 点伤害" + t, recover: " 回复 " + e.amount + " 点体力" + t, dying: " 濒死", die: " 阵亡", discard: " 弃置 " + e.text, showCards: " 展示 " + e.text, judge: " 判定 " + e.text }[e.kind] || "");
}
function results(r) {
	return `<section class="result"><div class="bar"><h2>${esc(r.summary)}</h2>${state.host ? b("observer", "AI 观察") + b("export", "导出复盘") : ""}</div><table><tr>${["座位", "身份", "回合", "存活轮", "伤害", "受伤", "回复", "技能", "猜身份", "AI 用时", "将胜/场", "身份胜/场"].map(t => "<th>" + t + "</th>").join("")}</tr>${r.stats.map(s => `<tr>${[s.seat + " " + s.name, roles[s.role], s.turns, s.life, s.damage, s.taken, s.heal, s.skills, s.accuracy + "%", s.ms + "ms", ...[s.hero, s.role].map(k => r.totals[k].wins + "/" + r.totals[k].games)].map(t => "<td>" + esc(t) + "</td>").join("")}</tr>`).join("")}</table></section>`;
}
const field = (label, key, val, type = "text", extra = "") => `<label>${label}<input id="${key}" type="${type}" value="${esc(val)}" ${extra}></label>`;
const select = (label, key, items, val) => `<label>${label}<select id="${key}">${options(items, val)}</select></label>`;
const check = (label, key, val) => `<label><span><input id="${key}" type="checkbox" ${val ? "checked" : ""}> ${label}</span></label>`;
const numeric = { frequency: "聊天频率 0–100", think: "思考时间（毫秒）", speed: "倍速 0.25–25", timeout: "超时（毫秒）", concurrency: "最大并发", budget: "单局 Token 预算", money: "单局费用预算（元）", inputPrice: "输入单价（元 / 百万）", outputPrice: "输出单价（元 / 百万）" };
const val = k => $("#" + k)?.value;
function config(tune) {
	const c = edit.config;
	const people = state.roster.map((s, i) => (s.bot ? b("mute", (s.mute ? "取消静音 " : "静音 ") + s.name, i) : "")).join("");
	pop(`<h2>${tune ? "牌桌设置" : "模型与偏好"}</h2><p class="muted">${tune ? usage(state.game.usage || { calls: 0, input: 0, output: 0, cost: 0 }) : "默认本地运行。填写密钥并选混合决策后才调用云端。密钥仅存本机服务进程内存。价格按填写的单价估算。"}</p><div class="fields">
	${tune ? "" : field("接口 Base URL", "url", c.url) + field("默认模型", "model", c.model) + field("API Key" + (state.info.hasKey ? "（已配置，留空沿用）" : ""), "key", "", "password", 'autocomplete="new-password"') + select("决策模式", "mode", { local: "仅本地", hybrid: "混合 · 关键决策", deep: "更多操作交给模型" }, c.mode) + check("清除已有密钥", "clearKey", false) + check("跨局记忆", "cross", c.cross) + check("决策摘要附上全部候选操作", "debug", c.debug)}
	${Object.entries(numeric)
		.filter(([k]) => !tune || ["frequency", "speed"].includes(k))
		.map(([k, l]) => field(l, k, c[k], "number", 'step="any"'))
		.join("")}
	${check("静音全部 AI", "muted", c.muted)}</div><p class="row">${b(tune ? "applyTune" : "save", "应用设置", "", "main")}${b("forget", "清除跨局记忆")}</p>${tune ? '<div class="row">' + people + "</div>" : ""}`);
}
function showPerson(p = edit.people[0]) {
	pop(`<h2>玩家人格</h2>${select("选择模板", "template", Object.fromEntries(edit.people.map(x => [x.name, x.name])), p.name)}<div class="fields">${field("人格名称（改名即新增）", "personName", p.name)}${field("口头禅", "line", p.line)}${field("风险偏好 1–10", "risk", p.risk, "number")}${field("健谈程度 1–10", "talkLevel", p.talk, "number")}<label class="wide">性格与战术<textarea rows="4" id="bio">${esc(p.style)}</textarea></label></div>${b("savePerson", "保存人格", "", "main")}`);
	$("#template").onchange = () => showPerson(edit.people.find(q => q.name === val("template")));
}
function profile(i) {
	const s = state.roster[i];
	pop(`<h2>${i + 1} 号位</h2><div class="fields">${field("昵称", "botName", s.name)}${select("人格", "person", Object.fromEntries(edit.people.map(p => [p.name, p.name])), s.persona)}${field("独立模型（留空跟随默认）", "botModel", s.model)}${select("大厅头像", "avatar", edit.heroes, s.avatar)}</div>${b("saveBot", "保存座位", i, "main")}`);
	$("#person").onchange = () => {
		$("#botName").value = val("person");
	};
}
function pool() {
	pop(
		`<h2>将池预设</h2><div class="row"><select id="preset"><option value="">当前将池</option>${edit.presets.map((p, i) => `<option value="${i}">${esc(p.name)}</option>`).join("")}</select>${b("all", "全选")}${b("none", "清空")}</div><fieldset>${Object.entries(edit.heroes)
			.map(([k, n]) => `<label><input type="checkbox" name="hero" value="${k}" ${edit.pool.includes(k) ? "checked" : ""}>${esc(n)}</label>`)
			.join("")}</fieldset><div class="row"><input id="poolName" placeholder="预设名（可空）">${b("savePool", "应用将池", "", "main")}</div>`
	);
	$("#preset").onchange = () => setPool(edit.presets[val("preset")]?.ids || edit.pool);
}
function setPool(ids) {
	document.querySelectorAll('[name="hero"]').forEach(el => (el.checked = ids.includes(el.value)));
}
function act(index) {
	if (!state.game?.ticket || locked) return;
	if (main.dataset.ticket !== String(state.game.ticket)) return;
	locked = true;
	send("act", { index, ticket: state.game.ticket });
}
function command(type, i) {
	const d = state,
		g = d.game,
		s = d.roster?.[i],
		c = edit.config;
	switch (type) {
		case "voice":
			localStorage.setItem("pd-voice", localStorage.getItem("pd-voice") === "on" ? "off" : "on");
			render();
			break;
		case "observer":
			if (!d.host) return;
			modal.close();
			if (aside.classList.contains("fold")) toggleChat();
			$('[data-tab="observe"]').click();
			break;
		case "observeSeat":
			observerSeat = i;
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
			pop("<h2>掉线座位</h2><p>好友用原浏览器重新打开邀请即可回座。丢失凭证时，给对应座位生成一次性恢复码。</p>" + d.roster.map((s, j) => (s.canRecover ? '<div class="row">' + esc(j + 1 + "号 · " + s.name) + b("recoverSeat", "生成恢复码", j) + (g?.drafting && (g.waiting?.includes(j + 1) || g.acting === j + 1) ? b("standin", "交给 AI 选将", j) : "") + "</div>" : "")).join(""));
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
		case "observe":
			localStorage.setItem("pd-host", val("nick"));
			send("open", { watch: type === "observe", name: val("nick") });
			break;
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
			const data = { ...c, muted: $("#muted").checked };
			for (const k of Object.keys(numeric)) if ($("#" + k)) data[k] = Number(val(k));
			if (type === "save") {
				Object.assign(data, { model: val("model"), url: val("url"), mode: val("mode"), debug: $("#debug").checked, cross: $("#cross").checked });
				send("save", { config: data, key: val("key"), clearKey: $("#clearKey").checked });
				$("#key").value = "";
			} else send("tune", data);
			modal.close();
			break;
		}
		case "pool":
			pool();
			break;
		case "all":
			setPool(Object.keys(edit.heroes));
			break;
		case "none":
			setPool([]);
			break;
		case "savePool":
			send("pool", { ids: [...document.querySelectorAll('[name="hero"]:checked')].map(x => x.value), name: val("poolName") });
			modal.close();
			break;
		case "persona":
			showPerson();
			break;
		case "savePerson":
			send("persona", { value: { name: val("personName"), line: val("line"), risk: +val("risk"), talk: +val("talkLevel"), style: val("bio") } });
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
			pop(`<h2>${p.n} 号 · ${esc(p.name || s.name)}</h2><p>${esc(s.name)}　${s.bot ? esc(s.persona) : "真人"}</p><p>装备　${esc(p.equip.join("、") || "无")}</p><p>判定　${esc(p.judge.join("、") || "无")}</p><p>标记　${esc(p.marks.join("、") || "无")}</p>${p.skills.map(t => "<p>" + esc(t) + "</p>").join("")}${g.all ? "<p>手牌　" + esc(g.all[i].hand.map(x => x.label).join("、")) + "</p>" : ""}${!d.watch && d.seat !== p.n && !g.report ? '<div class="row">' + ["鲜花", "鸡蛋", "酒杯", "拖鞋"].map((label, j) => b("throw", j + 1 + " " + label, j)).join("") + "</div>" : ""}${d.host && s.bot ? b("mute", s.mute ? "取消静音" : "静音", i) : ""}`);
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
			if ((type === "again" && g?.report) || confirm({ again: "结束当前牌局并回到房间？", close: "关闭房间并让邀请失效？", offline: "断开所有访客并停止对外服务？", forget: "删除全部跨局记忆？", kick: "将此位置替换为 AI？" }[type])) send(type, { index: i });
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
	if (e.key === "Enter" && e.target.id === "nick") command(state.host ? "open" : "join");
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
