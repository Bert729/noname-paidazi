import { gzipSync } from "node:zlib";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { networkInterfaces } from "node:os";
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { WebSocketServer } from "ws";
import { Match } from "./match.js";
import { personas } from "./mind.js";
import { formats, root, dist, heroes, reference, lordOnly, checkPool, browserPath } from "./engine.js";
import { catalog, portraitFile } from "./roster.js";
import { matchesPreviousPool, poolVersion } from "../../../../apps/core/noname/init/poolUpdate.js";
import { settings, defaults } from "./models.js";
import { version } from "./protocol.js";
import { serveArena } from "./arena-assets.js";

const port = Number(process.env.PAIDAZI_PORT || 8094),
	guestPort = port + 1;
const directory = join(root, "output/paidazi"),
	file = join(directory, port === 8090 ? "local.json" : "local-" + port + ".json");
mkdirSync(directory, { recursive: true });
const saved = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
const id = () => randomBytes(24).toString("base64url");
const send = (ws, data) => {
	if (ws.readyState === 1 && ws.bufferedAmount < 2e6) ws.send(JSON.stringify(data));
};
const str = (x, len = 16) =>
	String(x ?? "")
		.replace(/[\p{Cc}<>]/gu, "")
		.trim()
		.slice(0, len);
const lan = () =>
	Object.values(networkInterfaces())
		.flat()
		.filter(x => x.family === "IPv4" && !x.internal && /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(x.address))
		.map(x => "http://" + x.address + ":" + guestPort);
const sockets = new Set(),
	roles = ["zhu", "zhong", "fan", "nei"];
// 凌统替换仅针对旧版存档，用户现在可以同时选择两个版本。
function migratePool(ids) {
	return [...new Set(ids.map(id => (!saved.taoPackSeen && id === "ol_lingtong" ? "xin_lingtong" : id)))].filter(id => Object.hasOwn(heroes, id));
}
function currentPool() {
	if (!saved.pool) return reference.slice();
	const ids = migratePool([...saved.pool, ...(saved.taoPackSeen ? [] : reference.filter(id => id.startsWith("tao_")))]);
	return matchesPreviousPool(ids, reference, saved.poolVersion ?? 1) ? reference.slice() : ids;
}
const maxDraft = Object.keys(heroes).length;
const validCount = n => Number.isInteger(n) && n >= 1 && n <= maxDraft;
const room = {
	config: settings(saved.config || defaults),
	key: process.env.DEEPSEEK_API_KEY || "",
	memory: saved.memory || {},
	totals: saved.totals || {},
	presets: (saved.presets || []).map(p => ({ ...p, ids: migratePool(p.ids) })),
	profiles: saved.profiles || [],
	people: (saved.people || personas).map(({ name, style, risk, talk }) => ({ name, style, risk, talk })),
	pool: currentPool(),
	contest: saved.contest === true,
	draft: { others: validCount(saved.draft?.others) ? saved.draft.others : 5, lord: validCount(saved.draft?.lord) ? saved.draft.lord : null },
	roster: [],
	format: formats.identity,
	ai: "native",
	get native() {
		return this.ai !== "configured";
	},
	watch: false,
	invite: "",
	lan: false,
	publicURL: "",
	status: "",
	match: null,
	emotion(from, to, index) {
		for (const s of sockets) {
			// 拥堵时丢弃短暂动画，给出牌和重连状态留出带宽。
			if ((s.host || s.slot) && s.bufferedAmount < 65536) send(s, { type: "emotion", from, to, index });
		}
	},
	save() {
		const { config, memory, totals, presets, people, pool, contest, draft, profiles } = this;
		writeFileSync(file + ".tmp", JSON.stringify({ config, memory, totals, presets, people, pool, contest, draft, profiles, taoPackSeen: true, poolVersion }), { mode: 0o600 });
		renameSync(file + ".tmp", file);
	},
	update() {
		for (const ws of sockets) {
			if (!ws.host && !ws.slot) continue;
			const index = ws.host ? (this.watch ? -1 : 0) : this.roster.indexOf(ws.slot);
			const seat = this.match ? this.match.seat(index) : index + 1;
			if (!ws.host && index < 1) continue;
			const roster = (this.match?.roster || this.roster).map(({ name, bot, ready, connected, auto, mute, persona, avatar, model, token }) => ({ name, bot, ready, connected, auto, mute, avatar, vacant: !bot && !connected && !token && name === "等待好友", canRecover: ws.host && !!token && !connected && !bot, persona: persona.name, model: ws.host ? model : undefined }));
			const state = { type: "state", version, format: this.format, ai: this.ai, native: this.native, contest: this.contest, poolSize: this.pool.length, host: ws.host, open: !!this.invite, roster, seat, watch: this.watch, playing: !!this.match, game: this.match?.view(seat, ws.host, ws.view), view: ws.view || 0 };
			if (seat && this.roster[index] && !this.native && this.config.mode !== "local") {
				state.modelAuto = /qwen|千问/i.test(this.roster[index].model || this.config.model) ? "千问托管" : "模型托管";
				if (roster[seat - 1].auto === "model") roster[seat - 1].autoLabel = state.modelAuto;
			}
			if (this.invite && !this.match && this.format.id === "identity" && !this.contest) {
				state.draft = { ...this.draft, counts: this.roster.map(s => s.draftCount ?? null) };
			}
			if (ws.host) {
				state.info = { hasKey: !!this.key, browser: !!browserPath, urls: this.invite && this.lan ? [...lan(), "http://127.0.0.1:" + guestPort].map(url => url + "/#" + this.invite) : [], publicURL: this.publicURL ? this.publicURL + "/#" + this.invite : "", network: this.lan, status: this.status };
				if (ws.revision !== revision) {
					state.editor = { formats: Object.values(formats), config: this.config, people: this.people, heroes, packs: catalog.packs, byPack: catalog.byPack, reference, pool: this.pool, presets: this.presets };
					ws.revision = revision;
				}
			}
			send(ws, state);
		}
	},
};
let revision = 1,
	guestServer,
	cloud,
	rotation = 0,
	tablePeople = [];
if (room.config.url !== defaults.url) room.key = "";
function bot(i) {
	const profile = room.profiles[i];
	const persona = room.people.find(p => p.name === profile?.persona) || room.people.find(p => p.name === tablePeople[i]) || room.people[i % room.people.length];
	return { name: profile?.name || persona.name, persona, avatar: profile?.avatar || reference[[0, 12, 23, 29, 43, 52, 70, 88][i]], bot: true, auto: false, ready: true, connected: false, model: profile?.model || "", mute: false };
}
function stopNetwork() {
	if (cloud) {
		cloud.kill();
		cloud = null;
	}
	room.lan = false;
	room.publicURL = "";
	room.status = "";
	for (const socket of sockets) if (!socket.host) socket.close(4001, "closed");
	guestServer?.close();
	guestServer?.closeAllConnections();
	guestServer = null;
}
function close() {
	room.match?.stop();
	room.match = null;
	room.invite = "";
	room.roster = [];
	room.watch = false;
	stopNetwork();
}
function vacant(i) {
	return { ...bot(i), name: "等待好友", avatar: "", bot: false, ready: false };
}
function emptySlot(i) {
	return room.ai ? bot(i) : vacant(i);
}
function open(data) {
	const format = Object.hasOwn(formats, data.format) ? formats[data.format] : formats.identity;
	room.format = format;
	room.ai = format.aiOptions.includes(data.ai) ? data.ai : format.aiOptions[0];
	close();
	room.invite = id();
	room.watch = !!room.ai && !!data.watch;
	tablePeople = [];
	if (process.env.PAIDAZI_LIVELY_CHAT === "1" && format.id === "identity" && room.ai === "configured") {
		// 同桌重开不换人。新建房间时轮换默认人格，房主指定的席位始终保留。
		const fixed = room.profiles.slice(0, format.size).map(p => p?.persona);
		const pool = room.people.filter(p => !fixed.includes(p.name));
		let next = rotation;
		for (let i = room.watch ? 0 : 1; i < format.size && pool.length; i++) {
			if (!fixed[i]) tablePeople[i] = pool[next++ % pool.length].name;
		}
		rotation = next;
	}
	room.roster = Array.from({ length: format.size }, (_, i) => (i ? emptySlot(i) : bot(i)));
	if (!room.watch) Object.assign(room.roster[0], { name: str(data.name) || "房主", bot: false, connected: true, ready: true });
}
async function network() {
	if (guestServer) return;
	if (room.watch || !room.invite) throw Error("请先创建真人房间");
	guestServer = serve(false);
	const current = guestServer;
	await new Promise((resolve, reject) => {
		current.once("error", reject);
		current.listen(guestPort, process.env.PAIDAZI_LOOPBACK ? "127.0.0.1" : "0.0.0.0", resolve);
	}).catch(() => {
		guestServer = null;
		throw Error("邀请端口被占用");
	});
	if (current === guestServer) room.lan = true;
}
async function tunnel() {
	await network();
	if (cloud || !room.lan) return;
	const local = join(root, "output/tools/cloudflared.exe");
	const bin = process.env.PAIDAZI_CLOUDFLARED || (existsSync(local) ? local : "cloudflared");
	// 备用中继仅由本机进程显式启用，不读取用户的 SSH 配置或密钥。
	const alternate = process.env.PAIDAZI_TUNNEL === "localhost.run";
	const child = alternate ? spawn("ssh.exe", ["-F", "none", "-T", "-o", "HostKeyAlgorithms=ssh-ed25519", "-o", "StrictHostKeyChecking=yes", "-o", "UserKnownHostsFile=output/paidazi/localhost-run.known_hosts", "-o", "GlobalKnownHostsFile=none", "-o", "BatchMode=yes", "-o", "PubkeyAuthentication=no", "-o", "IdentityAgent=none", "-o", "ExitOnForwardFailure=yes", "-o", "ServerAliveInterval=30", "-o", "ConnectTimeout=15", "-R", "80:127.0.0.1:" + guestPort, "nokey@localhost.run"], { cwd: root, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] }) : spawn(bin, ["tunnel", "--no-autoupdate", "--url", "http://127.0.0.1:" + guestPort], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
	const address = alternate ? /https:\/\/[a-z0-9-]+(?:\.app)?\.lhr\.life(?=\s|$)/i : /https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/i;
	let tail = "";
	cloud = child;
	room.status = "等待公网地址";
	const read = b => {
		if (cloud !== child) return;
		const output = tail + b.toString();
		tail = output.slice(-128);
		const url = output.match(address)?.[0];
		if (url) {
			room.publicURL = url;
			room.status = alternate ? "临时隧道已启动 · localhost.run" : "临时隧道已启动";
			room.update();
		}
	};
	child.stderr.on("data", read);
	child.stdout.on("data", read);
	const stopped = () => {
		if (cloud === child) {
			cloud = null;
			room.publicURL = "";
			room.status = alternate ? "备用隧道已退出，请检查网络和主机指纹" : "隧道未启动或已退出，请检查 cloudflared 和网络";
			room.update();
		}
	};
	child.once("error", stopped);
	child.once("exit", stopped);
}
function joinSeat(ws, data) {
	if (data.version !== version) throw Error("版本不一致，请同步房主最新的好友端");
	if (!room.lan || !room.invite || data.invite !== room.invite || ws.slot) throw Error("邀请已失效，请向房主索取最新链接");
	let slot = room.roster.find(s => s.token && s.token === data.token);
	if (data.code) {
		slot = room.roster.find(s => s.recovery && s.recovery.expires > Date.now() && s.recovery.code === data.code && s.token && !s.connected && !s.bot);
		if (!slot) throw Error("恢复码无效、已用过或已过期，请向房主重新索取");
		slot.token = id();
	}
	if (!slot) {
		if (room.match) throw Error("对局进行中。请用入座时的浏览器打开原邀请，或请房主发送座位恢复码。");
		if (data.token) throw Error("座位已变更，请重新输入昵称入座");
		slot = room.roster.find((s, i) => i > 0 && !s.bot && !s.token) || room.roster.find((s, i) => i > 0 && s.bot);
		if (!slot) throw Error("座位已满");
		const name = str(data.name);
		if (!name || room.roster.some(s => s.name === name)) throw Error("昵称为空或重复");
		Object.assign(slot, { name, token: id(), ready: false, bot: false });
	}
	if (slot.socket) {
		slot.socket.slot = null;
		slot.socket.close(4002, "rejoined");
	}
	delete slot.recovery;
	ws.slot = slot;
	slot.socket = ws;
	slot.connected = true;
	slot.auto = false;
	room.match?.syncControls();
	send(ws, { type: "joined", token: slot.token });
}
function configure(d) {
	const c = settings(d.config || room.config);
	if (c.url !== room.config.url) room.key = "";
	if (d.clearKey) room.key = "";
	else if (typeof d.key === "string" && d.key.trim()) room.key = d.key.trim().slice(0, 1024);
	Object.assign(room.config, c);
	revision++;
	room.save();
}
function start(d) {
	if (!room.invite || room.match || room.roster.some(s => !s.bot && (!s.connected || !s.ready))) throw Error("请等待所有真人入座并准备");
	if (!room.native && room.config.mode === "pure" && !room.key && !room.config.url.startsWith("http://")) throw Error("纯模型模式需要先配置模型密钥或本机接口");
	if (!browserPath) throw Error("未找到 Chrome 或 Edge，可设置 PAIDAZI_BROWSER");
	const ordinary = checkPool(room.pool, room.format, room.contest);
	let lock;
	if (room.watch && room.format.id === "identity") {
		lock = { seat: Math.max(1, Math.min(8, Math.trunc(+d.seat) || 1)), hero: room.pool.includes(d.hero) ? d.hero : "", role: roles.includes(d.role) ? d.role : "" };
		if (room.contest && lordOnly.includes(lock.hero)) lock.role = "zhu";
		if (room.contest && lock.hero && !lordOnly.includes(lock.hero) && ordinary === 7) {
			if (lock.role === "zhu") throw Error("指定该主公还需要多一名常规武将");
			if (!lock.role) lock.role = roles[1 + Math.floor(Math.random() * 3)];
		}
	}
	const match = new Match(room, { pool: room.pool, contest: room.contest, lock, format: room.format, native: room.native });
	room.match = match;
	match.start();
}
async function handle(ws, d) {
	if (!d || typeof d !== "object") return;
	if (!ws.host && d.type === "join") {
		if (ws.slot) return;
		joinSeat(ws, d);
		room.update();
		return;
	}
	const i = ws.host ? (room.watch ? -1 : 0) : room.roster.indexOf(ws.slot);
	if (!ws.host && (i <= 0 || ws.slot?.socket !== ws)) return;
	const seat = room.roster[i],
		match = room.match;
	const n = match ? match.seat(i) : i + 1;
	// 只有指向大厅成员的命令需要逆映射，操作编号、表情编号和观战视角保持原值。
	if (match && ws.host && ["recoverSeat", "standin", "mute", "kick"].includes(d.type)) {
		if (!Number.isInteger(d.index) || d.index < 0 || d.index >= room.roster.length) return;
		d = { ...d, index: match.lobby(d.index + 1) };
	}
	if (ws.host && d.type === "recoverSeat") {
		const s = room.roster[d.index];
		if (!Number.isInteger(d.index) || d.index <= 0 || !s?.token || s.connected || s.bot) throw Error("只能为掉线的好友生成恢复码");
		s.recovery = { code: randomBytes(12).toString("base64url"), expires: Date.now() + 5 * 60000 };
		send(ws, { type: "seatCode", index: match ? match.seat(d.index) - 1 : d.index, code: s.recovery.code });
		return;
	}
	if (ws.host && room.ai && d.type === "standin") {
		const s = room.roster[d.index];
		if (!Number.isInteger(d.index) || d.index <= 0 || !s?.token || s.connected || s.bot || !match?.drafting || !match.tickets.has(match.seat(d.index))) throw Error("好友已重连或已完成选将");
		s.auto = "native";
		match.takeover(match.seat(d.index));
		room.update();
		return;
	}
	if (d.type === "emotion") {
		if (i >= 0) match?.emotions.receive(n, d.to, d.index);
		return;
	}
	if (d.type === "pile" && match?.frame) {
		send(ws, { type: "pile", left: match.frame.left, cards: match.frame.discards || [] });
		return;
	}
	if (d.type === "result") {
		if (i >= 0) match?.action(n, d.ticket, d.index);
		return;
	}
	if (d.type === "chat") {
		if (i >= 0 && Date.now() - (ws.said || 0) > 450) {
			ws.said = Date.now();
			match?.chat(n, str(d.text, 100));
		}
		return;
	}
	if ((d.type === "auto" || d.type === "modelAuto") && match && !match.report && seat && !seat.bot && room.ai) {
		if (d.type === "modelAuto" && (room.native || room.config.mode === "local")) return;
		seat.auto = seat.auto ? false : d.type === "modelAuto" ? "model" : "native";
		match.takeover(n);
	} else if (d.type === "ready" && !match && seat) seat.ready = !seat.ready;
	else if (d.type === "swap" && !match && i > 0 && Number.isInteger(d.index) && d.index > 0 && (room.roster[d.index]?.bot || (room.roster[d.index] && !room.roster[d.index].token))) {
		[room.roster[i], room.roster[d.index]] = [room.roster[d.index], seat];
		seat.ready = false;
	} else if (!ws.host) return;
	else if (d.type === "retryModel" || d.type === "localOnce") match?.blocked.get(d.index)?.finish(d.type);
	else if (d.type === "close") close();
	else if (d.type === "open" && !room.invite) open(d);
	else if (d.type === "network") await network();
	else if (d.type === "tunnel") await tunnel();
	else if (d.type === "offline") {
		if (match && !room.ai) throw Error("请先返回房间再关闭邀请");
		stopNetwork();
		room.invite = id();
		for (const [j, s] of room.roster.entries())
			if (j > 0 && !s.bot) {
				room.roster[j] = emptySlot(j);
				match?.takeover(match.seat(j));
			}
	} else if (d.type === "save" && !match) configure(d);
	else if (d.type === "forget") {
		room.memory = {};
		for (const m of match?.minds || []) m.past = [];
		room.save();
		send(ws, { type: "note", text: "已清除跨局记忆" });
	} else if (d.type === "persona" && !match) {
		const p = d.value || {},
			name = str(p.name);
		if (!name) throw Error("请填写人格名称");
		const value = { name, style: str(p.style, 250), risk: Math.max(1, Math.min(+p.risk || 5, 10)), talk: Math.max(1, Math.min(+p.talk || 5, 10)) };
		const idx = room.people.findIndex(q => q.name === name);
		if (idx < 0) room.people.push(value);
		else room.people[idx] = value;
		for (const s of room.roster) if (s.persona.name === name) s.persona = value;
		revision++;
		room.save();
	} else if (d.type === "draft" && !match && room.invite && room.format.id === "identity" && !room.contest) {
		const { others, lord, counts } = d;
		if (!validCount(others) || (lord !== null && !validCount(lord)) || !Array.isArray(counts) || counts.length !== room.roster.length || counts.some(n => n !== null && !validCount(n))) throw Error("选将数量必须是 1 至 " + maxDraft + " 的整数");
		if (!Array.isArray(d.names) || room.roster.some((s, i) => s.name !== d.names[i])) throw Error("座位已变动，请重新设置选将数量");
		room.draft = { others, lord };
		// 单人设置随大厅玩家换座，换房时不转给其他玩家。
		for (const [i, s] of room.roster.entries()) s.draftCount = counts[i];
		room.save();
	} else if (d.type === "pool" && !match) {
		const selected = new Set(Array.isArray(d.ids) ? d.ids : []);
		const ids = Object.keys(heroes).filter(k => selected.has(k));
		if (!ids.length) throw Error("请至少选一名武将");
		room.pool = ids;
		room.contest = d.contest === true;
		if (str(d.name)) room.presets = [{ name: str(d.name), ids, contest: room.contest }, ...room.presets.filter(p => p.name !== str(d.name))].slice(0, 20);
		revision++;
		room.save();
	} else if (d.type === "start") start(d);
	else if (d.type === "again" && match) {
		match.stop();
		room.match = null;
		for (const [j, s] of room.roster.entries()) {
			s.auto = false;
			s.ready = s.bot || j === 0;
		}
	} else if (d.type === "export" && match?.report) send(ws, { type: "export", html: d.format === "html", value: match.export() });
	else if (d.type === "view" && room.watch) ws.view = Number.isInteger(d.n) && room.roster[d.n - 1] ? d.n : 0;
	else if (d.type === "pause" && room.watch && match) {
		match.paused = !match.paused;
		match.syncControls();
	} else if (d.type === "step" && room.watch && match) {
		match.paused = true;
		match.step = 1;
		match.syncControls(true);
	} else if (d.type === "tune") {
		const c = settings(room.native ? { ...room.config, nativeSpeed: d.nativeSpeed } : { ...room.config, speed: d.speed, muted: d.muted });
		Object.assign(room.config, c);
		match?.syncControls();
		revision++;
		room.save();
	} else if (Number.isInteger(d.index) && room.roster[d.index]) {
		const j = d.index,
			s = room.roster[j];
		if (d.type === "mute") s.mute = !s.mute;
		if (d.type === "kick" && j > 0) {
			if (match && !room.ai) return;
			s.socket?.close(4003, "removed");
			s.socket = null;
			delete s.token;
			if (match) {
				s.bot = true;
				s.connected = false;
				match.takeover(match.seat(j));
			} else room.roster[j] = emptySlot(j);
		}
		if (!match && d.type === "vacant" && j > 0 && s.bot && !room.watch) Object.assign(s, { name: "等待好友", bot: false, ready: false });
		if (!match && s.bot && d.type === "edit") {
			if (str(d.name) && room.roster.some(x => x !== s && x.name === str(d.name))) throw Error("这个昵称已经有人使用");
			if (!room.native) {
				s.persona = room.people.find(p => p.name === d.persona) || s.persona;
				s.model = str(d.model, 100);
			}
			s.name = str(d.name) || s.persona.name;
			if (Object.hasOwn(heroes, d.avatar)) s.avatar = d.avatar;
			room.profiles[j] = { name: s.name, persona: s.persona.name, model: s.model, avatar: s.avatar };
			room.save();
		}
	}
	room.update();
}
function serve(host, localClient = false) {
	const localPort = localClient ? 8096 : port;
	const validHost = name => ["127.0.0.1:" + localPort, "localhost:" + localPort].includes(name);
	const app = createServer(async (req, res) => {
		let path = req.url.split("?")[0];
		res.setHeader("Content-Security-Policy", "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" + (localClient ? "; connect-src 'self' ws: wss:" : ""));
		res.setHeader("X-Content-Type-Options", "nosniff");
		res.setHeader("Referrer-Policy", "no-referrer");
		try {
			if (localClient && (req.method !== "GET" || !validHost(req.headers.host))) throw Error();
			if (host && !localClient && validHost(req.headers.host) && path === "/_paidazi") {
				if (req.method === "GET") {
					res.end("paidazi-local");
					return;
				}
				if (req.method === "POST" && req.headers["x-paidazi-stop"] === "1" && !req.headers.origin && !req.headers["sec-fetch-site"]) {
					res.once("finish", shutdown);
					res.end("OK");
					return;
				}
			}
			if (req.method !== "GET" || (host && !validHost(req.headers.host))) throw Error();
			if (!host) {
				if (path !== "/") throw Error();
				res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
				res.end('<!doctype html><meta charset="UTF-8"><title>牌搭子 · 好友邀请</title><h2>请使用本地好友端进入牌局</h2><p>打开无名杀，选择「联机 → 加入房间」。粘贴此页地址栏里的完整链接，输入昵称即可入座。使用旧版好友端的玩家仍可直接粘贴链接。</p><p><a href="http://127.0.0.1:8096/" rel="noreferrer">已启动，打开本地好友端</a></p>');
				return;
			}
			if (localClient && path === "/version") {
				res.end(version);
				return;
			}
			if (/^\/(hero|voice|image\/character)\//.test(path)) path = decodeURIComponent(path);
			if ((localClient || room.invite) && (await serveArena(path, req, res))) return;
			if (path === "/favicon.ico") {
				res.writeHead(204);
				res.end();
				return;
			}
			let data, mime;
			if (["/", "/app.js", "/style.css"].includes(path)) {
				data = await readFile(new URL(path === "/" ? "index.html" : path.slice(1), import.meta.url));
				if (path === "/" && port === 8094) {
					let html = data.toString("utf8").replace('<nav id="nav">', '<a href="http://localhost:8089/index.html#modes=1" referrerpolicy="no-referrer">返回无名杀</a><nav id="nav">');
					if (localClient) html = html.replace("<html ", '<html data-client="' + version + '" ');
					data = Buffer.from(html);
				}
				mime = path === "/" ? "text/html" : path.endsWith("css") ? "text/css" : "text/javascript";
			} else if (path.startsWith("/voice/") && Object.hasOwn(heroes, path.slice(7))) {
				const key = path.slice(7);
				if (!localClient && !room.match?.frame?.board.some(p => p.hero === key)) throw Error();
				const voice = join(dist, "audio/die/" + key + ".mp3");
				if (!existsSync(voice)) {
					res.writeHead(204);
					res.end();
					return;
				}
				data = await readFile(voice);
				mime = "audio/mpeg";
			} else if (path === "/table.jpg") {
				data = await readFile(join(dist, "image/background/zhulin_bg.jpg"));
				mime = "image/jpeg";
			} else if (path.startsWith("/hero/") && Object.hasOwn(heroes, path.slice(6))) {
				const file = portraitFile(path.slice(6));
				data = await readFile(join(dist, "image/character", file));
				mime = file.endsWith(".svg") ? "image/svg+xml" : "image/jpeg";
			} else throw Error();
			if (mime.startsWith("text/") && /\bgzip\b/.test(req.headers["accept-encoding"] || "")) {
				data = gzipSync(data);
				res.setHeader("Vary", "Accept-Encoding");
				res.setHeader("Content-Encoding", "gzip");
			}
			res.writeHead(200, { "Content-Type": mime, "Cache-Control": mime.startsWith("image/") || mime.startsWith("audio/") ? "public, max-age=86400" : "no-cache", "Content-Length": data.length });
			res.end(data);
		} catch {
			res.writeHead(404);
			res.end();
		}
	});
	// 加入页只提供本地静态资源。没有房主管理接口和 WebSocket 升级入口。
	if (localClient) return app;
	// 全选后的武将编号超过 32 KiB，只有房主能发送将池。
	const wss = new WebSocketServer({ noServer: true, maxPayload: host ? 131072 : 32768, perMessageDeflate: true });
	app.on("upgrade", (req, socket, head) => {
		const origin = req.headers.origin;
		if (req.url !== "/room" || (host ? !validHost(req.headers.host) || origin !== "http://" + req.headers.host : !room.lan || !origin || origin !== "http://127.0.0.1:8096")) return socket.destroy();
		wss.handleUpgrade(req, socket, head, ws => {
			ws.host = host;
			ws.live = true;
			sockets.add(ws);
			if (host) {
				if (!room.watch && room.roster[0]) room.roster[0].connected = true;
				room.update();
			} else {
				send(ws, { type: "guest", version });
				const timer = setTimeout(() => {
					if (!ws.slot) ws.close();
				}, 90000);
				ws.once("close", () => clearTimeout(timer));
			}
			ws.on("pong", () => {
				ws.live = true;
			});
			ws.on("error", () => ws.terminate());
			ws.on("message", async buf => {
				ws.live = true;
				try {
					await handle(ws, JSON.parse(buf.toString()));
				} catch (e) {
					const joining = !ws.host && !ws.slot;
					const publicMessage = joining && /^(版本不一致|邀请已失效|对局进行中|座位已变更|恢复码无效|座位已满|昵称为空)/.test(e.message);
					send(ws, { type: "note", joining, text: ws.host || publicMessage ? e.message : "操作未完成，请检查连接或房间状态" });
				}
			});
			ws.on("close", () => {
				sockets.delete(ws);
				const s = ws.host && !room.watch && ![...sockets].some(w => w.host) ? room.roster[0] : ws.slot;
				if (!s || s.bot || (!ws.host && s.socket !== ws)) return;
				s.connected = false;
				delete s.socket;
				const slot = room.roster.indexOf(s);
				setTimeout(() => {
					if (!s.connected && room.roster[slot] === s && room.ai && !room.match?.drafting) room.match?.takeover(room.match.seat(slot));
				}, 3000);
				room.update();
			});
		});
	});
	return app;
}
setInterval(() => {
	for (const ws of sockets) {
		if (!ws.live) ws.terminate();
		else {
			ws.live = false;
			ws.ping();
		}
	}
}, 15000).unref();
export const server = serve(true);
let localClient;
if (port === 8094) {
	localClient = serve(true, true);
	localClient.on("error", async err => {
		if (
			err.code === "EADDRINUSE" &&
			(await fetch("http://127.0.0.1:8096/version", { signal: AbortSignal.timeout(1200), redirect: "error" })
				.then(r => r.text())
				.catch(() => "")) === version
		)
			return;
		console.error("加入房间所需的 8096 端口被占用，请关闭旧好友端后重新启动。");
	});
	localClient.listen(8096, "127.0.0.1");
}
server.listen(port, "127.0.0.1", () => console.log("牌搭子 http://127.0.0.1:" + port));
function shutdown() {
	close();
	if (localClient?.listening) {
		localClient.close();
		localClient.closeAllConnections();
	}
	server.close();
	for (const s of sockets) s.terminate();
}
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, shutdown);
