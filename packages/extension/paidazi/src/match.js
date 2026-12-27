import { launchEngine, heroes } from "./engine.js";
import { Models, projection } from "./models.js";
import { mind, learn, guesses } from "./mind.js";
import { setTimeout as wait } from "node:timers/promises";
const take = list => list[Math.floor(Math.random() * list.length)];
const roleNames = { zhu: "主公", fan: "反贼", nei: "内奸", zhong: "忠臣" };
function remark(m, e, v) {
	const at = e.from + "号",
		self = m.seat === e.to,
		actor = m.seat === e.from;
	const suspect = Object.entries(guesses(m, v)).find(([, x]) => x.fan > 78)?.[0];
	if (e.kind === "chat") return take([at + "，你认真的？", "6", "先看他下轮出啥", "我先信一半", m.persona.line, suspect ? "我觉得" + suspect + "号像反" : "先看牌吧"]);
	if (e.kind === "dying") return actor ? take(["桃呢桃呢", "再捞一下啊", "还能抢救下"]) : take(["谁有桃？", "这下悬了"]);
	if (e.kind === "die") return actor ? "我先去倒杯水" : take(["走好", "少一个了", "这波有点快"]);
	if (e.kind === "recover") return self ? take(["舒服了", "多谢啊", "续上了！"]) : "这桃挺关键";
	if (e.kind === "damage") return self ? take([at + "你打我干啥", "疼啊", "行，我记住了", m.persona.line]) : actor ? take(["先试试", "别急嘛", "这刀还行"]) : take([at + "这刀有点意思", suspect ? suspect + "号像反" : "有点看不懂了", "这俩啥关系啊"]);
	if (e.kind === "start") return take(["手下留情啊", "开了开了", "主公看我眼色", m.persona.line]);
	if (e.kind === "judge") return take(["这判定…", "看脸的时候到了", m.persona.line]);
	if (e.kind === "useCard") return /乐不思蜀/.test(e.text) ? "乐上了？" : /过河拆桥/.test(e.text) ? "又拆啊" : "这手有点意思";
	return "";
}
export class Match {
	constructor(room, options) {
		this.room = room;
		this.config = room.config;
		// 大厅席位用于重连和房主权限。局内从随机主公起顺时针编号，原有相邻关系不变。
		const pinned = options.lock;
		const candidates = room.roster.map((_, i) => i).filter(i => !pinned?.role || (pinned.role === "zhu") === (i === pinned.seat - 1));
		this.offset = take(candidates);
		this.options = { ...options, lock: pinned && { ...pinned, seat: this.seat(pinned.seat - 1) } };
		this.tickets = new Map();
		this.waiting = new Set();
		this.models = new Models(room.config, room.key, this.roster);
		this.minds = this.roster.map((s, i) => mind(i + 1, s.persona, this.config.cross ? room.memory[s.name] || [] : []));
		this.events = [];
		this.logs = [];
		this.chats = [];
		this.drafting = true;
		this.next = 0;
		this.queue = 0;
		this.step = 0;
		this.paused = false;
		this.stats = this.roster.map((s, i) => ({ seat: i + 1, name: s.name, damage: 0, taken: 0, heal: 0, skills: 0, turns: 0, life: 0 }));
	}
	seat(lobbyIndex) {
		return lobbyIndex < 0 ? 0 : ((lobbyIndex - this.offset + 8) % 8) + 1;
	}
	lobby(n) {
		return (n - 1 + this.offset) % 8;
	}
	get roster() {
		return this.room.roster.slice(this.offset).concat(this.room.roster.slice(0, this.offset));
	}
	async start() {
		try {
			const engine = await launchEngine(
				this.options,
				d => this.receive(d),
				e => this.fail(e),
				n => {
					this.loaded = n;
					this.room.update();
				}
			);
			if (this.closed || this.report || this.error) await engine.close();
			else this.engine = engine;
		} catch (e) {
			this.fail(e.message);
		}
	}
	fail(msg) {
		if (this.closed || this.error) return;
		this.error = String(msg).slice(0, 280);
		console.error(this.error);
		this.room.update();
		this.engine?.close().catch(() => {});
	}
	stop() {
		this.closed = true;
		this.models.abort.abort();
		for (const ticket of this.tickets.values()) ticket.resolve(0);
		this.tickets.clear();
		this.engine?.close().catch(() => {});
	}
	view(n, host = false, watch = 0) {
		const f = this.frame;
		if (!f) return { loading: this.loaded || 0, error: host ? this.error : !!this.error };
		const spectator = host && this.room.watch;
		const point = spectator ? watch : n;
		const mine = point ? projection(f, point) : { board: f.board, round: f.round, left: f.left, turn: f.turn };
		const t = this.tickets.get(n);
		const data = { ...mine, harvest: f.harvest, waiting: [...this.waiting], comparison: f.comparison, phaseName: f.phaseName, acting: this.acting, drafting: this.drafting, ticket: t?.seat === n && !spectator ? t.id : null, paused: this.paused, log: this.logs.slice(-38), chats: this.chats.slice(-50), report: this.report, error: host ? this.error : !!this.error };
		if (data.ticket) Object.assign(data, t.offer);
		else {
			delete data.moves;
			delete data.prompt;
			delete data.skill;
		}
		if (spectator && !watch) data.all = f.private;
		if (host) {
			data.usage = this.models.usage;
			if (this.report || (spectator && !this.drafting)) data.traces = this.minds.map(m => (this.report ? m.trace : m.trace.slice(-16)));
		}
		return data;
	}
	action(n, id, index) {
		const t = this.tickets.get(n);
		if (t && t.id === id && t.seat === n && Number.isInteger(index) && index >= 0 && index < t.length) {
			this.tickets.delete(n);
			t.resolve(index);
		}
	}
	add(e, depth = 0) {
		e.seq = this.events.length + 1;
		e.at = Date.now();
		this.events.push(e);
		for (const m of this.minds) learn(m, e, this.frame.board);
		const a = this.stats[e.from - 1],
			b = this.stats[e.to - 1];
		if (e.kind === "phase" && a) a.turns++;
		if (e.kind === "damage") {
			if (a) a.damage += e.amount;
			if (b) b.taken += e.amount;
		}
		if (e.kind === "recover" && a) a.heal += e.amount;
		if (e.kind === "useSkill" && a) a.skills++;
		if (e.kind === "die" && a) a.life = e.round || 1;
		this.logs.push(e);
		if (e.kind === "chat") this.chats.push(e);
		if (!this.closed && !this.report && this.frame.type !== "over" && depth < 2) this.schedule(e, depth);
	}
	chat(n, text, depth = 0) {
		if (!this.frame || this.closed || this.report || !text) return;
		this.add({ kind: "chat", text: String(text).trim().slice(0, 100), round: this.frame.round, from: n, to: 0 }, depth);
		this.room.update();
	}
	schedule(e, depth) {
		const c = this.config;
		if (c.muted || !c.frequency || this.queue >= 2 || !["chat", "damage", "dying", "die", "recover", "start", "useCard", "judge"].includes(e.kind)) return;
		if (e.kind === "useCard" && !/顺手牵羊|乐不思蜀|过河拆桥/.test(e.text)) return;
		if (Math.random() * 100 > c.frequency * (e.kind === "chat" ? 3 : 1) * (depth ? 0.53 : 1)) return;
		const available = this.minds.filter((m, i) => this.roster[i].bot && !this.roster[i].mute && (!this.frame.board[i].dead || (e.kind === "die" && e.from === i + 1)) && m.seat !== (e.kind === "chat" ? e.from : 0) && Date.now() - m.spoken > 3800);
		const score = m => Math.random() * m.persona.talk + (m.seat === e.to ? 4 : 0) + (e.kind === "dying" && m.seat === e.from ? 8 : 0);
		const m = available.map(m => [m, score(m)]).sort((a, b) => b[1] - a[1])[0]?.[0];
		if (!m) return;
		m.spoken = Date.now();
		this.queue++;
		const v = projection(this.frame, m.seat);
		this.speak(m, e, v, depth)
			.catch(() => {})
			.finally(() => this.queue--);
	}
	async speak(m, e, v, depth) {
		const text = (await this.models.request(m, v, true)) ?? remark(m, e, v);
		await wait(450 + Math.random() * 850);
		if (this.closed || this.report || this.config.muted || this.roster[m.seat - 1].mute || !text || m.lastSay === text || this.frame.round > v.round + 1) return;
		m.lastSay = text;
		this.chat(m.seat, text, depth + 1);
	}
	async gate() {
		while (this.paused && !this.closed && !this.step) await wait(60);
		if (this.step) this.step--;
	}
	async receive(d) {
		if (this.closed || this.report) return 0;
		this.frame = d;
		if (d.events.some(e => e.kind === "start") || d.type === "over") this.drafting = false;
		for (const e of d.events) this.add(e);
		if (d.type === "over") {
			this.finish();
			return 0;
		}
		if (d.type !== "ask") {
			this.room.update();
			return 0;
		}
		const n = d.seat,
			m = this.minds[n - 1],
			s = this.roster[n - 1],
			v = projection(d, n);
		if (this.drafting) this.waiting.add(n);
		this.acting = this.drafting && n !== 1 ? 0 : n;
		if (this.paused) this.room.update();
		await this.gate();
		if (this.closed) return 0;
		let index;
		if (!s.bot && !s.auto && (this.drafting || (s.connected && d.moves.length > 1))) {
			index = await new Promise(resolve => {
				this.tickets.set(n, { seat: n, id: ++this.next, length: d.moves.length, resolve, offer: { event: v.event, moves: v.moves, prompt: v.prompt, skill: v.skill } });
				this.room.update();
			});
		}
		if (index == null && !this.closed) {
			this.room.update();
			const start = Date.now();
			index = d.moves.length === 1 ? 0 : await this.models.decide(m, v);
			const ms = (d.moves.length > 1 ? this.config.think : 100) / this.config.speed - (Date.now() - start);
			if (ms > 0) await wait(ms);
		}
		this.acting = 0;
		if (this.drafting) {
			this.waiting.delete(n);
			if (!this.closed) this.room.update();
		}
		return index ?? 0;
	}
	takeover(n) {
		const old = this.tickets.get(n);
		if (old) {
			this.tickets.delete(n);
			old.resolve(null);
		}
	}
	finish() {
		const f = this.frame,
			alive = f.board.filter(p => !p.dead);
		const side = alive.some(p => p.role === "zhu") ? "主忠" : alive.length === 1 && alive[0].role === "nei" ? "内奸" : "反贼";
		this.acting = 0;
		for (const [i, p] of f.board.entries()) {
			const m = this.minds[i],
				s = this.stats[i],
				v = { role: p.role, board: f.board.map(x => ({ ...x, role: x.role === "zhu" ? "zhu" : "" })) };
			const prediction = Object.entries(guesses(m, v));
			const correct = prediction.filter(([key, val]) => Object.entries(val).sort((a, b) => b[1] - a[1])[0][0] === f.board[key - 1].role).length;
			const won = side === "主忠" ? ["zhu", "zhong"].includes(p.role) : side === roleNames[p.role];
			Object.assign(s, { hero: p.hero, role: p.role, won, life: s.life || f.round, accuracy: Math.round((100 * correct) / (prediction.length || 1)), ms: Math.round(m.trace.reduce((sum, t) => sum + t.ms, 0) / (m.trace.length || 1)) });
			for (const group of [p.hero, p.role]) {
				const rec = (this.room.totals[group] ??= { games: 0, wins: 0 });
				rec.games++;
				rec.wins += Number(won);
			}
			if (this.config.cross && this.roster[i].bot) this.room.memory[s.name] = m.history.slice(-6).map(e => ({ kind: e.kind, who: this.roster[e.from - 1]?.name, other: this.roster[e.to - 1]?.name, text: e.kind === "chat" ? e.text : "" }));
		}
		this.report = { side, rounds: f.round, stats: this.stats, totals: this.room.totals, summary: side + "获胜，" + this.stats.slice().sort((a, b) => b.damage - a.damage)[0].name + "造成伤害最多" };
		this.models.abort.abort();
		this.room.save();
		this.room.update();
		setTimeout(() => this.engine?.close().catch(() => {}), 300);
	}
	export() {
		return { report: this.report, events: this.events, usage: this.models.usage, traces: this.minds.map(m => m.trace), heroes };
	}
}
