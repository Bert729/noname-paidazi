const names = ["鲜花", "鸡蛋", "酒杯", "拖鞋"];
const burstGap = 3000;
const memoryMs = 60000;

// 连点时先保留几次完整动画，之后按实时时间恢复额度，不排队补播。
function bucket(capacity, rate) {
	let left = capacity,
		updated = 0;
	return now => {
		left = Math.min(capacity, left + (Math.max(0, now - updated) * rate) / 1000);
		updated = now;
		if (left < 1) return false;
		left--;
		return true;
	};
}

/** 每局单独管理表情。只记有限的座位组合，不进入游戏事件、身份推测和出牌队列。 */
export class Emotions {
	constructor(match) {
		this.match = match;
		this.pairs = new Map();
		this.players = match.roster.map(() => ({ allow: bucket(4, 4), next: 0 }));
		this.allow = bucket(10, 8);
		this.next = 0;
		this.nextScene = 0;
		this.sent = [];
	}

	stop() {
		clearTimeout(this.timer);
		this.timer = null;
	}

	get active() {
		const m = this.match;
		return !!m.frame && !m.drafting && !m.closed && !m.report && !m.error && m.frame.type !== "over";
	}

	/** 来源座号由房主换算，决不能信任好友端传来的发送人或 AI 标记。 */
	receive(from, to, index) {
		const valid = n => Number.isInteger(n) && n > 0 && n <= this.players.length;
		if (!this.active || !valid(from) || !valid(to) || from === to || !Number.isInteger(index) || index < 0 || index >= names.length) return;
		const now = Date.now();
		const pair = this.record(from, to, index, now);
		// 只在这一串的第一下安排回礼。后续只更新四个计数，不延长等待或创建新任务。
		if (pair.count !== 1 || this.timer || !this.ready(to, from, now)) return;
		this.timer = setTimeout(() => {
			this.timer = null;
			const time = Date.now();
			if (time - pair.start > 3000 || !this.ready(to, from, time)) return;
			const most = Math.max(...pair.burst);
			const received = pair.burst[pair.last] === most ? pair.last : pair.burst.indexOf(most);
			const persona = this.match.roster[to - 1].persona;
			const friendly = received === 0 || received === 2;
			let reply;
			if (friendly) reply = received === 2 ? 2 : persona.talk >= 7 ? 2 : 0;
			else if (persona.name === "老好人") reply = 0;
			else if (persona.name === "沉默高手" && most < 3) return;
			else reply = persona.risk >= 7 && most >= 3 ? 3 : 1;
			this.send(to, from, reply, time, "回礼", { received: names[received], count: most });
		}, 800);
	}

	record(from, to, index, now, ai = false) {
		const key = (from - 1) * this.players.length + to;
		let pair = this.pairs.get(key);
		if (!pair) {
			pair = { from, to, total: [0, 0, 0, 0], shown: 0 };
			this.pairs.set(key, pair);
		}
		if (pair.at == null || now - pair.at >= burstGap) {
			pair.start = now;
			pair.count = 0;
			pair.burst = [0, 0, 0, 0];
		}
		pair.at = now;
		pair.last = index;
		pair.count++;
		pair.burst[index]++;
		pair.total[index]++;
		if (ai || (this.players[from - 1].allow(now) && this.allow(now))) {
			pair.shown++;
			this.match.room.emotion?.(from, to, index);
		}
		return pair;
	}

	ready(from, to, now) {
		const m = this.match;
		return this.active && !m.native && now >= this.next && now >= this.players[from - 1].next && m.canTalk(from) && m.frame.board[from - 1].hp > 0 && m.frame.board[to - 1]?.hp > 0 && !m.frame.board[to - 1].dead;
	}

	send(from, to, index, now, via, detail) {
		this.next = now + 3000;
		this.players[from - 1].next = now + 12000;
		this.record(from, to, index, now, true);
		this.sent.push({ from, to, name: names[index], round: this.match.frame.round, at: now, via, ...detail });
		if (this.sent.length > 96) this.sent.shift();
	}

	// 选择表情的模型只能回复当前对话的另一方，不能指定任意座号。
	reply(from, to, name, seq) {
		const index = names.indexOf(name),
			now = Date.now();
		if (index < 0 || !this.players[to - 1] || from === to || !this.ready(from, to, now)) return false;
		this.send(from, to, index, now, "模型", { seq });
		return true;
	}

	/** 根据刚发生的公开事件表达感谢或不满，区分赠与、被迫交出和失主。 */
	react(e) {
		if (!["recover", "give", "damage", "compareResult"].includes(e.kind) || this.timer || !e.from || !e.to || e.from === e.to) return;
		const now = Date.now();
		if (now < this.nextScene || now < this.next || !this.players[e.from - 1] || !this.players[e.to - 1]) return;
		let from = e.to,
			to = e.from,
			index;
		if (e.kind === "recover" && e.recovery === "rescue" && e.amount > 0) index = 0;
		else if (e.kind === "give" && e.transfer === "gift" && e.amount > 0) index = 2;
		else if (e.kind === "give" && ["take", "forced"].includes(e.transfer) && e.amount > 0) {
			from = e.from;
			to = e.to;
			index = 1;
		} else if (e.kind === "compareResult" && [from, to].includes(e.winner)) {
			if (from === e.winner) [from, to] = [to, from];
			index = 3;
		} else if (e.kind === "damage" && e.amount > 0) index = e.amount >= 2 ? 3 : 1;
		else return;
		if (!this.ready(from, to, now)) return;
		const persona = this.match.roster[from - 1].persona;
		const score = index === 0 ? 10 : index === 2 ? persona.talk : persona.risk;
		if (Math.random() * 10 >= score) return;
		this.nextScene = now + 18000;
		this.send(from, to, index, now, "性格", { seq: e.seq });
	}

	/** 只把近期收件的座号、表情及合并数量送入桌聊，最后一种排在前面。 */
	recent(to, from) {
		const cutoff = Date.now() - memoryMs;
		return [...this.pairs.values()]
			.filter(p => p.at >= cutoff && (!to || p.to === to) && (!from || p.from === from))
			.sort((a, b) => b.at - a.at)
			.slice(0, 8)
			.map(p => ({ from: p.from, to: p.to, last: names[p.last], items: names.flatMap((name, i) => (p.burst[i] ? [{ name, count: p.burst[i] > 99 ? "99+" : p.burst[i] }] : [])) }));
	}

	summary() {
		return { types: names, pairs: [...this.pairs.values()].map(({ from, to, total, shown }) => ({ from, to, total, shown })), recentAI: this.sent };
	}
}
