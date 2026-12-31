import { launchEngine, heroes } from "./engine.js";
import { Models, projection } from "./models.js";
import { Emotions } from "./emotions.js";
import { mind, learn, guesses } from "./mind.js";
import { setTimeout as wait } from "node:timers/promises";
const take = list => list[Math.floor(Math.random() * list.length)];
const roleNames = { zhu: "主公", fan: "反贼", nei: "内奸", zhong: "忠臣" };
export class Match {
	constructor(room, options) {
		this.room = room;
		this.format = options.format;
		this.native = options.native;
		this.config = this.native ? { ...room.config, mode: "native", muted: true, cross: false } : room.config;
		// 大厅席位用于重连和房主权限。2v2 仅允许轮转半圈，保持大厅中的一四、二三分组。
		const pinned = options.lock;
		const candidates = room.roster.map((_, i) => i).filter(i => !pinned?.role || (pinned.role === "zhu") === (i === pinned.seat - 1));
		const offset = take(this.format.id === "versus" ? [0, 2] : candidates);
		this.seatOrder = room.roster.map((_, i) => (i + offset) % this.format.size);
		if (this.format.id === "identity" && !room.watch) {
			// 主公已随机落在 1 号。将剩余真人与 AI 一起洗牌，避免保留大厅的相邻关系。
			for (let i = this.seatOrder.length - 1; i > 1; i--) {
				const j = 1 + Math.floor(Math.random() * i);
				[this.seatOrder[i], this.seatOrder[j]] = [this.seatOrder[j], this.seatOrder[i]];
			}
		}
		this.drafting = true;
		const humans = this.roster.flatMap((s, i) => (s.bot ? [] : [i + 1]));
		this.options = { ...options, humans, speed: room.config.nativeSpeed, bots: this.botSeats(), lock: pinned && { ...pinned, seat: this.seat(pinned.seat - 1) } };
		if (this.format.id === "identity" && !options.contest) {
			// 按玩家带入单人设置，避免套到原座号上。
			this.options.draftCounts = this.roster.map((s, i) => s.draftCount ?? (i === 0 ? room.draft.lord : room.draft.others));
		}
		this.tickets = new Map();
		this.blocked = new Map();
		this.automatic = [];
		this.controlChanges = [];
		this.waiting = new Set();
		this.models = new Models(this.config, this.native ? "" : room.key, this.roster);
		this.minds = this.roster.map((s, i) => mind(i + 1, s.persona, this.config.cross ? room.memory[s.name] || [] : []));
		this.events = [];
		this.logs = [];
		this.chats = [];
		// 旧牌桌的迟到回复不能命中新一桌同一座位的第一项操作。
		this.next = Date.now() * 1000;
		this.chatTrace = [];
		this.emotions = new Emotions(this);
		this.pendingTalk = [];
		this.talkBusy = false;
		this.talkTimer = null;
		this.lastReaction = null;
		this.livelyChat = this.quickChat && process.env.PAIDAZI_LIVELY_CHAT === "1";
		this.step = 0;
		this.paused = false;
		this.stats = this.roster.map((s, i) => ({ seat: i + 1, name: s.name, damage: 0, taken: 0, heal: 0, skills: 0, turns: 0, life: 0 }));
	}
	seat(lobbyIndex) {
		return this.seatOrder.indexOf(lobbyIndex) + 1;
	}
	lobby(n) {
		return this.seatOrder[n - 1];
	}
	get roster() {
		return this.seatOrder.map(index => this.room.roster[index]);
	}
	botSeats() {
		if (!this.room.ai) return [];
		if (!this.native) return this.roster.flatMap((s, i) => (s.auto === "native" ? [i + 1] : []));
		return this.roster.flatMap((s, i) => (s.bot || s.auto || (!s.connected && !this.drafting) ? [i + 1] : []));
	}
	/** 更新引擎中由本体接管的座位，保留真人正在进行的操作。 */
	syncControls(step = false) {
		if (this.closed || this.report || !this.engine) return;
		this.engine.page.evaluate(args => window.paidaziControls?.(args), { bots: this.botSeats(), paused: this.paused, step, speed: this.room.config.nativeSpeed }).catch(e => this.fail(e.message));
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
			else {
				this.engine = engine;
				this.syncControls();
			}
		} catch (e) {
			this.fail(e.message);
		}
	}
	fail(msg) {
		if (this.closed || this.error) return;
		this.emotions.stop();
		clearTimeout(this.talkTimer);
		this.models.abort.abort();
		this.error = String(msg).slice(0, 280);
		console.error(this.error);
		this.room.update();
		this.engine?.close().catch(() => {});
	}
	stop() {
		this.closed = true;
		this.emotions.stop();
		clearTimeout(this.talkTimer);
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
		const data = { ...mine, resolving: f.resolving, direction: f.direction, harvest: f.harvest, judgment: f.judgment, waiting: [...this.waiting], comparison: f.comparison, phaseName: f.phaseName, acting: this.acting, drafting: this.drafting, ticket: t?.seat === n && !spectator ? t.id : null, paused: this.paused, log: this.logs.slice(-38), chats: this.chats.slice(-50), report: this.report, error: host ? this.error : !!this.error };
		if (data.ticket) Object.assign(data, t.offer);
		else {
			delete data.moves;
			delete data.prompt;
			delete data.skill;
		}
		if (spectator && !watch) data.all = f.private;
		if (host && !this.native) {
			data.usage = this.models.usage;
			if (this.blocked.size) data.blocked = Array.from(this.blocked, ([id, { seat, reason }]) => ({ id, seat, reason }));
			if (this.report) data.traces = this.minds.map(m => m.trace);
			else if (spectator && !this.drafting) {
				// 各来源分开保留，避免连续的决策层操作挤掉模型记录。
				const counts = [];
				data.traces = this.minds.map(m => {
					const groups = [[], [], [], []];
					for (const t of m.trace) groups[t.via === "决策层" ? 3 : t.via === "模型" ? 0 : t.fallback ? 1 : 2].push(t);
					counts.push(groups.map(list => list.length));
					return groups.flatMap(list => list.slice(-8)).sort((a, b) => a.at - b.at);
				});
				data.observation = { counts };
			}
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
	add(e) {
		e.seq = this.events.length + 1;
		e.at = Date.now();
		this.events.push(e);
		if (!this.native) for (const m of this.minds) learn(m, e, this.frame.board);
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
		if (!this.native && this.frame.type !== "over" && !e.ai) {
			this.emotions.react(e);
			this.schedule(e);
		}
	}
	chat(n, text, ai = false) {
		if (!this.frame || this.closed || this.report || !text) return;
		this.add({ kind: "chat", text: String(text).trim().slice(0, 100), round: this.frame.round, from: n, to: 0, ...(ai ? { ai: true } : {}) });
		this.room.update();
	}
	canTalk(n, trigger) {
		const s = this.roster[n - 1];
		const p = this.frame?.board[n - 1];
		if (!s?.bot || s.mute || this.drafting || this.closed || this.report || this.error || this.paused || this.config.muted || this.config.mode === "local" || !p) return false;
		if (!p.dead) return true;
		// 出局后只允许被真人直接叫到的座位接话，不参加自动闲聊或战术讨论。
		if (!this.livelyChat || trigger?.kind !== "chat" || trigger.ai) return false;
		const clean = text =>
			String(text || "")
				.replaceAll("麹", "麴")
				.replace(/^[界神谋转起族晋]+/, "");
		const text = clean(trigger.text);
		return [n + "号", clean(p.short), clean(s.name)].some(name => name && text.startsWith(name) && /^[，,！!？?\s]*(?:说话|在吗|吱一声|还在吗|说两句)?[！!？?。\s]*$/.test(text.slice(name.length)));
	}
	get quickChat() {
		return this.config.mode === "pure" && this.config.fast && this.format.id === "identity" && this.config.model === "qwen3-4b" && this.config.url.startsWith("http://127.0.0.1:");
	}
	conversation() {
		const context = { seats: this.roster.map((s, i) => ({ n: i + 1, nickname: s.name, hero: this.frame.board[i].short })), messages: this.chats.slice(-12).map(({ seq, from, text, round }) => ({ seq, from, text, round })) };
		if (this.config.mode === "pure" && this.config.fast && this.format.id === "identity") {
			// 按真人发言之前的公开记录消解“你”，不能让等待模型时的下一次出牌改变指代。
			const last = this.chats.findLast(e => !e.ai);
			const before = last && this.events.slice(0, last.seq - 1);
			const action = e => e.kind === "useCard" || e.kind === "useSkill" || (e.kind === "give" && e.transfer === "gift");
			const actor = before?.findLast(e => e.round === last.round && e.from !== last.from && (action(e) || (e.kind === "chat" && e.ai)));
			const gift = before?.findLast(e => e.round === last.round && e.kind === "give" && e.transfer === "gift");
			// 只使用真人发话前本回合已公开的拼点指向，不读取选牌记录或事后揭牌。
			const duel = before?.findLast(e => e.kind === "phase" || e.kind === "duelStart" || e.kind === "compareResult");
			const recent = before?.slice(-4).findLast(e => e.kind === "useCard" || e.kind === "phase");
			context.facts = {
				trick: recent?.round === last?.round && recent?.played?.type === "trick" ? { from: recent.from, name: recent.played.name } : undefined,
				duel: duel?.kind === "duelStart" && duel.round === last.round ? { from: duel.from, targets: duel.targets, by: duel.by } : undefined,
				addressed: actor?.from,
				actor: before?.findLast(e => e.round === last.round && e.from !== last.from && action(e))?.from,
				turn: before?.findLast(e => e.kind === "phase")?.from,
				giver: gift?.from,
				spent: this.events.filter(e => e.kind === "useSkill" && e.text === "业炎").map(e => e.from),
				lastHuman: last && { seq: last.seq, from: last.from, round: last.round, text: last.text },
			};
		}
		return context;
	}
	// 一次结算中连续出现的公开事件合并给模型。AI 发言只进入后续上下文，不递归触发新的请求。
	schedule(e) {
		if (this.drafting || this.config.muted || this.config.mode === "local" || this.closed || this.report || this.error) return;
		if (e.kind === "give" && !["gift", "take", "forced"].includes(e.transfer)) return;
		if (e.kind === "recover" && e.recovery === "group") return;
		// 真人发言优先。主动聊天只围绕已结算的公开事件，连环等连续结算合并为一次机会。
		if (this.config.mode === "pure" && this.config.fast && e.kind !== "chat") {
			if (!this.quickChat || this.talkBusy || this.pendingTalk.some(t => t.kind === "chat") || !e.round || !e.to || !e.from || e.from === e.to) return;
			const used = this.lastReaction?.round === e.round ? this.lastReaction.count : 0;
			if (used >= (this.livelyChat ? 4 : 1) || Date.now() - (this.lastReaction?.at || 0) < (this.livelyChat ? 13000 : 30000) || Date.now() - (this.chats.at(-1)?.at || 0) < (this.livelyChat ? 6000 : 12000)) return;
			const hp = this.frame.board[e.to - 1]?.hp;
			const extra = this.livelyChat && ((e.kind === "give" && e.amount > 0) || (e.kind === "compareResult" && [e.from, e.to].includes(e.winner)) || (e.kind === "damage" && e.amount > 0 && hp > 0));
			if (!extra && !(e.kind === "recover" && e.amount > 0) && !(e.kind === "damage" && (e.amount >= 2 || hp === 1))) return;
			if (!this.canTalk(e.to) && !this.canTalk(e.from)) return;
		}
		if (this.quickChat && e.kind === "chat") {
			this.pendingTalk.length = 0;
			if (this.talkBusy) this.models.talking?.abort();
		}
		if (!["start", "chat", "useCard", "useSkill", "damage", "dying", "die", "recover", "judge", "compareResult", "give", "link", "turnOver"].includes(e.kind)) return;
		const { seq, kind, from, to, text, amount, round, targets, winner, transfer, cause, recovery } = e;
		this.pendingTalk.push({ seq, kind, from, to, text, amount, round, targets, winner, transfer, cause, recovery });
		if (this.pendingTalk.length > 16) this.pendingTalk.shift();
		this.armConversation();
	}
	armConversation() {
		if (this.talkBusy || this.talkTimer || this.closed || this.report || this.error || !this.pendingTalk.length) return;
		this.talkTimer = setTimeout(() => {
			this.talkTimer = null;
			this.talkBusy = true;
			this.discuss()
				.catch(() => {})
				.finally(() => {
					this.talkBusy = false;
					this.armConversation();
				});
		}, 500);
	}
	async discuss() {
		const events = this.pendingTalk.splice(0);
		if (!events.length || this.closed || this.report || this.error) return;
		const { board, round, turn } = this.frame;
		const reaction = this.quickChat && events.at(-1).kind !== "chat";
		const used = this.lastReaction?.round === round ? this.lastReaction.count : 0;
		if (reaction && (events.at(-1).round !== round || used >= (this.livelyChat ? 4 : 1))) return;
		const last = this.chats.at(-1);
		const lastChat = last?.seq || 0;
		const eligible = this.minds.filter(m => this.canTalk(m.seat, events.at(-1)) && !(events.at(-1).kind === "chat" && m.seat === last?.from)).map(m => m.seat);
		if (!eligible.length || (!this.models.key && !this.config.url.startsWith("http://"))) return;
		const context = this.conversation();
		const trigger = events.at(-1);
		const received = trigger.kind === "chat" ? this.emotions.recent(null, trigger.from) : [];
		if (received.length) context.emotions = received;
		if (this.quickChat) {
			context.social = true;
			context.eligible = eligible;
			context.publicTable = board.map(({ n, hp, max, count, dead, linked }) => ({ n, hp, max, count, dead, linked }));
			if (this.livelyChat) {
				// 保留当事人、因果和先后，不传手牌、推测身份或选牌过程。
				context.voices = this.roster.map(({ persona }) => ({ name: persona.name, talk: persona.talk }));
				context.history = this.events
					.filter(t => t.seq < events.at(-1).seq && t.from && t.to && t.from !== t.to && (t.kind === "damage" || (t.kind === "recover" && t.recovery === "rescue") || (t.kind === "give" && t.transfer === "gift")))
					.slice(-32)
					.map(({ kind, from, to, round }) => ({ kind, from, to, round }));
				context.spoken = this.chats.filter(t => t.ai && t.round === round).map(t => t.from);
				// 仅给桌聊公开发生过的动作，保留最近的当事人，不传私有菜单和底牌。
				const recent = this.events.slice(-40).filter(t => t.seq < trigger.seq && trigger.seq - t.seq <= 36);
				context.plays = recent
					.filter(t => (t.kind === "useSkill" && ["设变", "进趋", "奇制", "明鉴"].includes(t.text)) || (t.kind === "recover" && t.viaSkill === "xingshuai") || (t.kind === "skillChoice" && t.viaSkill === "shebian"))
					.slice(-8)
					.map(({ from, to, kind, seq, text, item, origin }) => {
						if (kind === "skillChoice") return { from, to, action: "设变", item, origin };
						if (kind === "recover") return { from, to, action: "兴衰", laterHit: recent.some(a => a.seq > seq && a.kind === "damage" && a.from === from && a.to === to) };
						return { from, to, action: text };
					});
			}
			context.recent = this.events
				.filter(t => t.round === round && t.seq < events.at(-1).seq && (["damage", "useCard", "useSkill"].includes(t.kind) || (t.kind === "give" && t.transfer === "gift") || (t.kind === "recover" && t.recovery === "rescue")))
				.slice(-8)
				.map(({ kind, from, to, amount, targets, played }) => ({ kind, from, to, amount, targets, card: played?.name }));
		}
		const prompt = { round, turn, events, eligible, ...context, table: board.map(({ n, short, hp, max, role, count, dead, linked }, i) => ({ n, short, hp, max, role, count, dead, linked, style: this.roster[i].persona.style, talk: this.roster[i].persona.talk })) };
		const detail = {};
		const n = await this.models.request(null, prompt, "speaker", detail);
		if (this.closed || this.report) return;
		const log = { round, at: Date.now(), trigger: events.map(x => x.seq), source: "桌面事件", speaker: n || 0, model: this.config.model, selection: detail.purpose };
		this.chatTrace.push(log);
		if (detail.provider) log.router = detail.provider;
		if (!n) {
			log.status = n === 0 ? "全桌沉默" : "未完成";
			if (detail.fallback) log.fallback = detail.fallback;
			return;
		}
		if (!this.canTalk(n, trigger) || lastChat !== (this.chats.at(-1)?.seq || 0) || round !== this.frame.round) {
			log.status = "局势已变化";
			return;
		}
		// 本机快速桌聊只带公开上下文，其他模式仍按选中座位的视角组织语言。
		const m = this.minds[n - 1],
			utterance = {};
		const recentReplies =
			context.facts &&
			this.chats
				.filter(e => e.ai && e.from === n)
				.slice(-5)
				.map(e => e.text);
		const inbox = this.emotions.recent(n);
		const text = await this.models.request(m, projection(this.frame, n), "voice", utterance, { ...context, emotions: inbox.length ? inbox : undefined, events, recentReplies });
		log.model = this.roster[n - 1].model || this.config.model;
		if (utterance.provider) log.model = utterance.provider;
		log.purpose = utterance.purpose;
		if (utterance.fallback) log.fallback = utterance.fallback;
		if (reaction) {
			const i = events.at(-1).to - 1;
			if (this.frame.board[i]?.dead || this.frame.board[i]?.hp !== context.publicTable[i]?.hp) {
				log.status = "局势已变化";
				return;
			}
		}
		if (utterance.emotion && trigger.kind === "chat" && lastChat === this.chats.at(-1)?.seq && round === this.frame.round && this.emotions.reply(n, trigger.from, utterance.emotion, trigger.seq)) {
			log.emotion = { to: trigger.from, name: utterance.emotion };
		}
		this.publish(n, text, lastChat, round, log, trigger);
		if (reaction && log.text) {
			this.lastReaction = { round, at: Date.now(), count: used + 1 };
			// 只让这次结算的另一位当事人接一句，计入本轮限额。真人插话时照常清空队列。
			const event = events.at(-1);
			const peer = event.to === n ? event.from : event.to;
			const canReply = event.kind !== "retort" && (event.kind !== "give" || event.transfer === "gift");
			if (this.livelyChat && used < 3 && canReply && this.retortRound !== round && this.canTalk(peer) && this.roster[peer - 1].persona.talk >= 7 && !context.spoken.includes(peer)) {
				this.retortRound = round;
				this.pendingTalk.push({ seq: log.messageSeq, kind: "retort", from: n, to: peer, round, replyTo: event.kind, actor: event.from, recovery: event.recovery, winner: event.winner, text });
			}
		}
	}
	publish(n, text, lastChat, round, log, trigger) {
		if (!text) {
			log.status = log.emotion ? "发送表情" : text == null ? "未完成" : "保持沉默";
			return;
		}
		if (!this.canTalk(n, trigger) || lastChat !== (this.chats.at(-1)?.seq || 0) || this.frame.round !== round) {
			log.status = "局势已变化";
			return;
		}
		if (this.chats.slice(-8).some(e => e.text === text)) {
			log.status = "重复发言已忽略";
			return;
		}
		log.status = "发言";
		log.text = text;
		log.messageSeq = this.events.length + 1;
		this.models.usage.spoken++;
		this.chat(n, text, true);
	}
	async gate() {
		while (this.paused && !this.closed && !this.step) await wait(60);
		if (this.step) this.step--;
	}
	/**
	 * 保留当前选择，直到房主处理或牌局关闭。同时选将时按请求分别恢复。
	 * @param {number} seat 等待决策的座位
	 * @param {string} reason 不含该座位私有选项的错误说明
	 * @returns {Promise<"retryModel" | "localOnce" | "handback" | "stop">} 单步处理方式
	 */
	waitForModel(seat, reason) {
		const id = ++this.next;
		const signal = this.models.abort.signal;
		return new Promise(resolve => {
			const finish = command => {
				signal.removeEventListener("abort", cancel);
				this.blocked.delete(id);
				resolve(command);
			};
			const cancel = () => finish("stop");
			this.blocked.set(id, { seat, reason, finish });
			signal.addEventListener("abort", cancel, { once: true });
			this.room.update();
		});
	}
	async receive(d) {
		if (this.closed || this.report || this.error) return 0;
		// 重新开局必须由房间创建新 Match，不能用重载后的首帧覆盖原局或混记两局战报。
		const started = d.events.some(e => e.kind === "start");
		if (!this.drafting && (started || d.event === "chooseCharacter" || d.event === "bid")) {
			this.fail("引擎在对局中重新开局，已拦截第二局。请回房间重新准备，好友和邀请会保留。");
			return 0;
		}
		this.frame = d;
		if (started || d.type === "over") this.drafting = false;
		for (const e of d.events) this.add(e);
		if (d.type === "over") {
			this.finish();
			return 0;
		}
		if (d.type !== "ask") {
			if (this.native && !this.drafting) this.acting = d.acting || 0;
			if (d.events.some(e => e.kind === "start")) this.syncControls();
			this.room.update();
			return 0;
		}
		const n = d.seat,
			m = this.minds[n - 1],
			s = this.roster[n - 1],
			v = projection(d, n);
		if (this.drafting) this.waiting.add(n);
		this.acting = this.drafting && d.event !== "bid" && (this.format.id !== "identity" || n !== 1) ? 0 : n;
		if (this.paused) this.room.update();
		await this.gate();
		if (this.closed) return 0;
		let index;
		const manual = () => !s.bot && !s.auto && (this.drafting || ((s.connected || !this.room.ai) && d.moves.length > 1));
		const ask = () =>
			new Promise(resolve => {
				this.tickets.set(n, { seat: n, id: ++this.next, length: d.moves.length, resolve, offer: { event: v.event, preview: d.preview, moves: v.moves, prompt: v.prompt, skill: v.skill, online: d.online, single: d.single } });
				this.room.update();
			});
		// 一次询问可以多次换手。只有取得有效选择或明确交给引擎时，才结束本次等待。
		while (index == null && !this.closed) {
			if (manual()) {
				index = await ask();
				continue;
			}
			if (this.native || s.auto === "native") {
				if (d.event === "bid") {
					// 欢乐斗地主本体的叫地主策略为等概率叫或不叫，第三家由发将流程直接确定。
					this.room.update();
					await wait(900 / this.room.config.nativeSpeed);
					index = Math.random() < 0.5 ? 0 : 1;
				} else index = d.moves.length === 1 || this.drafting ? 0 : -1;
				break;
			}
			this.room.update();
			const start = Date.now();
			const speech = this.canTalk(n) ? { context: this.conversation() } : null;
			const lastChat = this.chats.at(-1)?.seq || 0;
			const fast = this.config.mode === "pure" && this.config.fast;
			// 模型已指定完整移牌结果时，仅在同一事件出现合法确认键后提交。普通多选仍允许加选或取消。
			const previous = fast && v.id != null && m.lastId === v.id && ["模型", "决策层"].includes(m.trace.at(-1)?.via) && d.moves.length > 1 ? m.clicks.at(-1) : null;
			const remaining = previous ? d.moves.filter(x => (previous.submitMove ? x.kind === "ok" : !x.selected)) : [];
			const submit = remaining.length === 1 && remaining[0].kind === "ok" ? d.moves.indexOf(remaining[0]) : -1;
			if (d.moves.length === 1 || submit >= 0) {
				index = submit >= 0 ? submit : 0;
				if (this.config.mode === "pure" || this.config.debug) {
					const step = { seat: n, round: v.round, at: Date.now(), event: v.event, prompt: v.prompt, action: v.moves[index].label, kind: v.moves[index].kind };
					if (submit >= 0) Object.assign(step, { index, options: d.moves.map(x => x.label), selected: d.moves.flatMap((x, i) => (x.selected ? [i] : [])) });
					this.automatic.push(step);
				}
			} else {
				// 切回手动时保留本次询问，不能把仍在推理或等待重试的旧点击送进引擎。
				if (!s.bot) m.control = new AbortController();
				try {
					index = await this.models.decide(m, v, speech, reason => this.waitForModel(n, reason));
				} finally {
					delete m.control;
				}
				if (index == null) continue;
			}
			if (!this.quickChat && speech?.text != null && !this.closed && !this.report) {
				const entry = m.trace.at(-1);
				const log = { round: v.round, at: Date.now(), source: "操作决策", speaker: n, model: entry.model, action: entry.action };
				this.chatTrace.push(log);
				this.publish(n, speech.text, lastChat, v.round, log);
				if (log.text) entry.say = log.text;
			}
			const ms = (fast ? 0 : d.moves.length > 1 ? this.config.think : 100) / this.config.speed - (Date.now() - start);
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
		const s = this.roster[n - 1];
		if (s && !s.bot) this.controlChanges.push({ at: Date.now(), round: this.frame?.round, seat: n, connected: s.connected, auto: s.auto || false, pending: this.tickets.has(n) });
		this.syncControls();
		if (this.minds[n - 1]?.control && this.roster[n - 1].auto !== "model") {
			this.minds[n - 1].control.abort();
			for (const pending of this.blocked.values()) if (pending.seat === n) pending.finish("handback");
		}
		const old = this.tickets.get(n);
		if (old) {
			this.tickets.delete(n);
			old.resolve(null);
		}
	}
	finish() {
		const f = this.frame,
			alive = f.board.filter(p => !p.dead);
		const identity = this.format.id === "identity";
		const winner = alive.every(p => p.role === alive[0]?.role) ? alive[0]?.role : undefined;
		const side = !identity ? this.format.roles[winner] || "平局" : alive.some(p => p.role === "zhu") ? "主忠" : alive.length === 1 && alive[0].role === "nei" ? "内奸" : "反贼";
		this.acting = 0;
		for (const [i, p] of f.board.entries()) {
			const m = this.minds[i],
				s = this.stats[i],
				v = { role: p.role, board: f.board.map(x => ({ ...x, role: x.role === "zhu" ? "zhu" : "" })) };
			const prediction = this.native ? [] : Object.entries(guesses(m, v));
			const correct = prediction.filter(([key, val]) => Object.entries(val).sort((a, b) => b[1] - a[1])[0][0] === f.board[key - 1].role).length;
			const won = !identity ? p.role === winner : side === "主忠" ? ["zhu", "zhong"].includes(p.role) : side === roleNames[p.role];
			Object.assign(s, { hero: p.hero, role: p.role, won, life: s.life || f.round, accuracy: Math.round((100 * correct) / (prediction.length || 1)), ms: Math.round(m.trace.reduce((sum, t) => sum + t.ms, 0) / (m.trace.length || 1)) });
			const groups = [p.hero, p.role].map(key => (identity ? key : this.format.id + "/" + key));
			s.groups = groups;
			for (const group of groups) {
				const rec = (this.room.totals[group] ??= { games: 0, wins: 0 });
				rec.games++;
				rec.wins += Number(won);
			}
			if (this.config.cross && this.roster[i].bot) this.room.memory[s.name] = m.history.slice(-6).map(e => ({ kind: e.kind, who: this.roster[e.from - 1]?.name, other: this.roster[e.to - 1]?.name, text: e.kind === "chat" ? e.text : "" }));
		}
		this.report = { format: this.format.id, roles: this.format.roles, side, rounds: f.round, stats: this.stats, totals: this.room.totals, summary: (side === "平局" ? "平局，" : side + "获胜，") + this.stats.slice().sort((a, b) => b.damage - a.damage)[0].name + "造成伤害最多" };
		this.emotions.stop();
		clearTimeout(this.talkTimer);
		this.models.abort.abort();
		this.room.save();
		this.room.update();
		setTimeout(() => this.engine?.close().catch(() => {}), 300);
	}
	export() {
		return {
			report: this.report,
			events: this.events,
			usage: this.models.usage,
			traces: this.minds.map(m => m.trace),
			aiReview: {
				mode: this.config.mode,
				fast: this.config.mode === "pure" && this.config.fast,
				automatic: this.automatic,
				controlChanges: this.controlChanges,
				description: this.native ? "本体原生 AI 或全真人对局，未请求模型。操作结果和技能记录见 events。" : "traces 按座位顺序记录选择。via 区分模型、决策层和本地。modelDecisions 只统计由模型选择的步骤，policyDecisions 统计决策层直接选择的步骤，policy 为策略版本。模型的合法菜单可能经过筛选，文字短评可能经过整理。options 和 kinds 为候选标签和类型，index 为本步选择，selected 为点击前已选编号，均从 0 开始。重排时 engineIndices 将候选编号映射回引擎编号。automatic 单列单选和选满后的自动提交。issues 记录重试或人工干预原因。reason 为模型短评、整理后的操作说明或本地规则，alternative 与 tradeoff 为模型提供的备选操作与代价，plan 为计划，target 为集火意向，suspect 为疑反座位，guesses 为本地身份估计，scores 为本地候选评分。发言记录含模型给出的简短交流目的或沉默原因。以上不含模型内部推理。",
				seats: this.minds.map((m, i) => ({ seat: i + 1, name: this.stats[i].name, hero: heroes[this.stats[i].hero], role: this.format.roles[this.stats[i].role], decisions: m.trace.length, modelDecisions: m.trace.filter(t => t.via === "模型").length, policyDecisions: m.trace.filter(t => t.via === "决策层").length, spoken: this.chats.filter(t => t.ai && t.from === i + 1).length })),
				conversation: this.chatTrace,
				emotions: this.emotions.summary(),
			},
			heroes,
		};
	}
}
