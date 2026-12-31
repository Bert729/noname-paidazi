// 这个模块只接收一个座位的可见信息，不引用无名杀全局对象或其他座位的记忆。
export const personas = [
	["军八老油条", "盯行动找队友，先手拆顺控场，点名质疑", 5, 6],
	["暴躁菜刀", "优先强攻，有杀就出，越被打越上头", 10, 8],
	["乐子人", "偏爱群攻和翻盘，大胆起哄接梗", 8, 10],
	["沉默高手", "偏防御运营，很少开口，关键时刻报点", 3, 1],
	["记仇哥", "优先反击打过自己的人，记得救命之恩", 7, 7],
	["嘴硬王", "积极拼点，爱给自己找台阶", 7, 8],
	["老好人", "偏爱辅助，主动救队友，温和劝架", 2, 5],
	["阴谋论者", "容易怀疑救人和表忠背后的动机", 4, 9],
	["萌新", "熟悉规则，偶尔选错目标，爱问队友", 6, 5],
	["赌狗", "偏爱判定、拼点和极限操作，敢于赌牌", 9, 7],
].map(([name, style, risk, talk]) => ({ name, style, risk, talk }));
export function mind(seat, persona, past = []) {
	return { seat, persona, past, recent: [], history: [], lordMoves: [], grudge: {}, votes: {}, protection: {}, pressure: {}, gifts: {}, plan: "", target: 0, turn: 0, lastId: null, tries: 0, skipped: new Set(), trace: [], mistakes: 0 };
}
// 只给亲眼看到的保护少量权重。内奸也需要保主，同一个人反复保护不能无限刷信用。
function credit(m, actor, target, lord) {
	if (!actor || actor === target || (target !== lord && target !== m.seat)) return;
	m.protection[actor] = Math.min(0.8, (m.protection[actor] || 0) + 0.3);
}
export function learn(m, e, board) {
	const lord = board.find(x => x.role === "zhu")?.n;
	m.recent.push(e);
	if (m.recent.length > 16) m.recent.shift();
	// 桃园结义给全桌回血，不把每位受益者都记成主动救援的对象。
	if (e.kind === "recover" && e.recovery === "group") return;
	// 只记公开的单目标用牌与实际回复。群攻、响应、铁索传伤都不能当成主动点主。
	if (lord && e.from && e.from !== lord && e.to === lord) {
		const single = e.kind === "useCard" && e.targets?.length === 1 && ["sha", "juedou", "huogong", "guohe", "shunshou", "lebu", "bingliang"].includes(e.played?.name);
		if (single || e.kind === "recover") {
			m.lordMoves.push(e);
			if (m.lordMoves.length > 12) m.lordMoves.shift();
		}
	}
	if (e.kind === "phase" && e.from === m.seat) {
		m.turn++;
		m.target = 0;
		m.plan = "";
		m.skipped.clear();
	}
	if (["chat", "recover", "damage", "die", "dying"].includes(e.kind)) {
		if (e.kind !== "chat" || /忠|反|内奸|保你|救我|不打/.test(e.text)) {
			m.history.push(e);
			if (m.history.length > 36) m.history.shift();
		}
	}
	const v = m.votes;
	if (e.kind === "useSkill" && e.text === "镇卫") credit(m, e.from, e.to, lord);
	if (e.kind === "link" && e.text === "解除连环") {
		const source = m.recent.findLast(t => t.kind !== "link" && t.kind !== "chat");
		if (source?.played?.name === "tiesuo" && source.targets?.includes(e.from)) credit(m, source.from, e.from, lord);
	}
	const lastFour = board.length === 8 && board.filter(p => p.dead && p.role === "fan").length === 4;
	// 只记自己收到的主动赠牌。多人分配的一次发动不按张数或动画次数反复加分。
	if (e.kind === "give" && e.transfer === "gift" && e.to === m.seat && e.from && e.from !== m.seat && e.from !== lord && e.amount > 0) {
		const old = m.gifts[e.from];
		const weight = Math.min(1.8, 0.3 + 0.5 * e.amount);
		const same = old && old.round === e.round;
		m.gifts[e.from] = { round: e.round, weight: same ? Math.max(old.weight, weight) : weight, total: Math.min(3.6, (old?.total || 0) + (same ? Math.max(0, weight - old.weight) : weight)) };
	}
	// 顺拆有可能解除乐或兵粮。在不知道实际摘走哪张牌时不把它当成主动攻击。
	if (e.kind === "useCard" && ["shunshou", "guohe"].includes(e.played?.name) && (e.mayClear || board[e.to - 1]?.judge?.some(t => /乐不思蜀|兵粮寸断/.test(t)))) return;
	if (e.to === m.seat && e.kind === "useCard" && e.targets?.length === 1 && ["sha", "juedou", "huogong", "lebu", "bingliang"].includes(e.played?.name)) delete m.gifts[e.from];
	if (lastFour && e.from && e.from !== lord && e.from !== m.seat) {
		// 四反已亮，攻击尚未亮身份的第三人不能证明谁是内奸。只记指向自己或主公的主动行为。
		// 同一刀只算一次，不把伤害、铁索传导或被迫出的借刀杀当成新的站边证据。
		if (e.kind === "damage") return;
		if (e.kind === "useCard") {
			const name = e.played?.name;
			const victim = name === "jiedao" ? e.addedTargets?.[0] : e.to;
			if (victim !== lord && victim !== m.seat) return;
			if (name === "sha") {
				const last = m.recent.slice(0, -1).findLast(t => t.kind === "useCard" || t.kind === "phase");
				if (last?.played?.name === "jiedao" && last.to === e.from && last.addedTargets?.includes(victim)) return;
			}
			// 拆顺可能帮忙解除判定，缺少实际移走的牌时不据此定罪。
			if (["sha", "juedou", "huogong", "bingliang", "lebu", "jiedao"].includes(name) && e.targets?.length === 1) {
				m.pressure[e.from] = Math.min(3, (m.pressure[e.from] || 0) + (victim === lord ? 1.25 : 0.55));
			}
			return;
		}
	}
	const attack = e.kind === "damage" || (e.kind === "useCard" && /杀|决斗|过河拆桥|顺手牵羊|乐不思蜀/.test(e.text));
	if (!e.from || !e.to || e.from === e.to || (!attack && e.kind !== "recover")) return;
	// 兴衰依次结算。主公已脱离濒死后的追加回复不能与救命桃等权。
	if (e.viaSkill === "xingshuai" && e.kind === "recover" && e.to === lord && e.beforeHp > 0) {
		credit(m, e.from, lord, lord);
		return;
	}
	// 曾长期保主也不能抹掉后来主动对主公的攻击。借刀迫使的杀不据此撤销保护记录。
	if (!lastFour && e.to === lord && e.kind === "useCard" && e.targets?.length === 1 && ["sha", "juedou", "huogong"].includes(e.played?.name)) {
		const previous = m.recent.slice(0, -1).findLast(t => t.kind === "useCard" || t.kind === "phase");
		if (e.played.name === "sha" && previous?.played?.name === "jiedao" && previous.to === e.from && previous.addedTargets?.includes(lord)) return;
		if (v[e.from] < -1) v[e.from] = -1;
		delete m.protection[e.from];
	}
	// 四反明置后，只要还有第三人，救濒死主公也是内奸的胜利条件。保留公开记录，不重复算作表忠和私人恩情。
	const lateHeal = e.kind === "recover" && e.to === lord && board.length === 8 && board.filter(p => !p.dead).length > 2 && board.filter(p => p.dead && p.role === "fan").length === 4;
	if (lateHeal) {
		const last = m.history.findLast(t => t !== e && ((t.kind === "dying" && t.from === lord) || (t.kind === "recover" && t.to === lord)));
		if (last?.kind !== "dying") v[e.from] = (v[e.from] || 0) - 0.25;
		return;
	}
	const amount = attack ? (e.kind === "damage" ? 1 : 0.55) : -1;
	if (e.to === m.seat) m.grudge[e.from] = (m.grudge[e.from] || 0) + amount;
	const sign = e.to === lord ? 2 : board[e.to - 1]?.role === "fan" ? -1 : Math.max(-1, Math.min(1, -(v[e.to] || 0) * 0.5));
	v[e.from] = (v[e.from] || 0) + amount * sign * (m.persona.name === "阴谋论者" ? 1.6 : 1);
}
export function guesses(m, v) {
	const remain = { zhong: 2, fan: 4, nei: 1 };
	for (const p of v.board) {
		const role = p.n === m.seat ? v.role : p.role;
		if (remain[role]) remain[role]--;
	}
	const result = {};
	const lastSpy = remain.nei === 1 && (v.role === "zhu" || v.role === "zhong") && v.board.filter(p => p.dead && p.role === "fan").length === 4;
	const candidates = [];
	for (const p of v.board) {
		if (p.n === m.seat || p.role) continue;
		let x = Math.max(-4, Math.min(4, (m.votes[p.n] || 0) + (m.grudge[p.n] || 0) * (v.role === "fan" ? -0.4 : 0.35)));
		// 反贼亲自收到支援时，降低对方是忠臣的置信度。赠牌本身不足以认定同伙。
		if (v.role === "fan" && x < 0) x = Math.min(0, x + (m.gifts[p.n]?.total || 0));
		const a = remain.zhong * Math.exp(-x),
			b = remain.fan * Math.exp(x),
			c = remain.nei * (m.persona.name === "阴谋论者" ? 1.7 : 1);
		const total = a + b + c || 1;
		const zhong = Math.round((100 * a) / total),
			fan = Math.round((100 * b) / total);
		result[p.n] = { zhong, fan, nei: Math.max(0, 100 - zhong - fan) };
		if (lastSpy && !p.dead) {
			const score = x + (m.pressure[p.n] || 0) - (m.protection[p.n] || 0);
			candidates.push({ n: p.n, weight: Math.exp(score) });
		}
	}
	if (candidates.length) {
		// 四反已亮，未明身份中恰有一个内奸。按相对权重归一，再用最大余数法分配舍入差。
		const sum = candidates.reduce((total, p) => total + p.weight, 0);
		let remaining = 100;
		for (const p of candidates) {
			const exact = (100 * p.weight) / sum;
			const nei = Math.floor(exact);
			p.rest = exact - nei;
			remaining -= nei;
			result[p.n] = { zhong: 100 - nei, fan: 0, nei };
		}
		for (const p of candidates.sort((a, b) => b.rest - a.rest).slice(0, remaining)) {
			result[p.n].nei++;
			result[p.n].zhong--;
		}
	}
	return result;
}
function threat(m, v, p) {
	const self = p.n === m.seat;
	if (self) return -30;
	const fan = v.role === "fan",
		lord = p.role === "zhu",
		nei = v.role === "nei";
	const x = m.votes[p.n] || 0;
	const last = v.board.filter(i => !i.dead).length <= 2;
	const stance = lord ? (fan || (nei && last) ? 15 : -15) : nei ? (v.board.filter(i => !i.dead && m.votes[i.n] > 0).length > 1 ? x : -x) : fan ? -x : x;
	return stance + (m.target === p.n ? 6 : 0) + (m.grudge[p.n] || 0) * (m.persona.name === "记仇哥" ? 6 : 1) - p.hp * 0.35 + (m.persona.name === "萌新" ? Math.random() * 3 : 0);
}
export function local(m, v) {
	const { event, moves, phase, prompt } = v;
	m.rule = "按确认、取消、结束、选项的次序取首个可用操作";
	m.scores = null;
	const entries = moves.map((a, i) => ({ ...a, i }));
	const find = kind => entries.find(a => a.kind === kind);
	const selected = entries.filter(a => a.selected),
		free = kind => entries.filter(a => a.kind === kind && !a.selected);
	// 保留作决定时真实使用的分数。带随机项的评估不能在复盘时重新计算。
	const best = (a, score) => {
		const ranked = a.map(x => [x, score(x)]).sort((a, b) => b[1] - a[1]);
		m.scores = ranked.slice(0, 3).map(([x, n]) => [x.label, Number(Number(n).toFixed(2))]);
		return ranked[0]?.[0];
	};
	const ok = find("ok"),
		cancel = find("cancel"),
		end = find("end"),
		risk = m.persona.risk;
	const cards = free("card"),
		targets = free("target"),
		buttons = free("button"),
		controls = free("control");
	const top = selected.find(a => a.kind === "card");
	const me = v.board[m.seat - 1];
	if (find("move")) {
		m.rule = "优先完成合法移牌，再平衡各区域数量";
		return (ok || best(free("move"), a => a.info + (a.key[0] !== a.key.at(-1) ? 2 : 0) + Math.random())).i;
	}
	if (find("hero")) {
		m.rule = "风险偏好 " + risk + "/10，偏进攻武将基础分 " + risk + "，其余 " + (10 - risk) + "。摸牌或获得牌加 3 分，再加随机分。";
		return best(entries, a => {
			const aggressive = /杀|伤害|拼点|判定/.test(a.info);
			return (aggressive ? risk : 10 - risk) + (/摸|获得/.test(a.info) ? 3 : 0) + Math.random() * 6;
		}).i;
	}
	if (event === "chooseBool" && ok && cancel) {
		m.rule = "风险偏好 " + risk + "/10。" + (/失去|弃置|减.*上限/.test(prompt) ? "提示中有代价，偏好低于 5 会取消。" : "未匹配到代价关键词，选择发动。");
		return (/失去|弃置|减.*上限/.test(prompt) && risk < 6 ? cancel : ok).i;
	}
	if (m.tries > 22) {
		m.rule = "同一操作已尝试 " + m.tries + " 次，优先结束或取消以避免重复。";
		return (end || cancel || ok || controls[0] || entries[m.tries % entries.length]).i;
	}
	if (ok && (selected.length || !phase || !cards.length)) {
		m.rule = selected.length ? "确认已选的" + selected.map(x => x.label).join("、") : "当前可直接确认";
		return ok.i;
	}
	if (controls.length && !phase) {
		m.rule = "从 " + controls.length + " 个选项中优先选择第一个非取消项";
		return (controls.find(x => !/^取消|不发动|放弃/.test(x.label)) || controls[0]).i;
	}
	if (buttons.length) {
		m.rule = "桃和无中生有优先级为 4，其他选项取 0 至 1 的随机分。";
		return best(buttons, a => (/桃|无中/.test(a.label) ? 4 : Math.random())).i;
	}
	if (targets.length) {
		const help = /救|回复|交给|令.*摸|补充|分配/.test(prompt) || top?.key === "tao";
		const score = a => threat(m, v, v.board[a.key - 1]) * (help ? -1 : 1);
		const t = best(targets, score);
		const p = v.board[t.key - 1];
		const factors = [p.hp + " 点体力", p.role === "zhu" ? "主公" : "", m.target === t.key ? "当前集火目标" : "", m.grudge[t.key] ? "对我造成过威胁" : ""].filter(Boolean);
		m.rule = (help ? "援助时将威胁分反向排序。" : "按威胁分从高到低选择。") + t.label + "（" + factors.join("，") + "），共 " + targets.length + " 个候选目标。";
		if (phase && !help && score(t) < -8 && end) {
			m.rule = "最高威胁分仍低于 -8，选择结束出牌。";
			return end.i;
		}
		return t.i;
	}
	const priority = a => ({ tao: me.hp < me.max ? 14 : 0, wuzhong: 13, shunshou: 11, guohe: 10, sha: risk + 4, juedou: risk + 3, nanman: risk + 1, wanjian: risk + 1, jiu: 6, wugu: 2, taoyuan: 1, tiesuo: 2, shandian: risk - 7, wuxie: 1 })[a.key] ?? (a.info?.type === "equip" ? 9 : 5);
	if (phase) {
		const use = best(
			cards.filter(a => !m.skipped.has(a.label) && priority(a) > 0),
			priority
		);
		if (use && !top) {
			const policy = { sha: "杀的优先级为风险偏好 " + risk + " 加 4", jiu: "酒的固定优先级为 6", wuzhong: "无中生有的固定优先级为 13", tao: "已损失 " + (me.max - me.hp) + " 点体力，桃优先级升至 14" }[use.key] || "按牌效排序，" + use.label + " 优先级为 " + priority(use);
			m.rule = policy + "。" + (m.scores.length === 1 ? "没有其他可比较的手牌。" : m.scores[0][1] === m.scores[1][1] ? "同分时按手牌顺序选第一张。" : "候选手牌按优先级从高到低排列。");
			return use.i;
		}
		const skill = free("skill").find(a => !m.skipped.has(a.key) && !/重铸|整肃/.test(a.label));
		if (skill && !selected.length && risk >= 5) {
			m.rule = "风险偏好 " + risk + "/10 达到主动发动门槛 5，尝试尚未使用的技能。";
			return skill.i;
		}
		m.rule = "本轮没有更优先的可用牌或技能";
		return (end || cancel || ok || controls[0] || entries[0]).i;
	}
	if (cards.length) {
		if (/拼点/.test(prompt)) {
			m.rule = "拼点优先选点数最大的牌";
			return best(cards, a => a.info.point || 0).i;
		}
		if (/弃置|弃掉|放回/.test(prompt) || event === "chooseToDiscard") {
			m.rule = "优先保留桃、闪、酒和无懈可击";
			return best(cards, a => -({ tao: 10, shan: 7, wuxie: 6, sha: 3 }[a.key] || 2)).i;
		}
		if (/濒死|救援|桃救/.test(prompt) && cancel) {
			const dying = v.board.find(p => !p.dead && p.hp <= 0);
			if (dying && threat(m, v, dying) > 0 && m.persona.name !== "老好人") {
				m.rule = dying.n + " 号的威胁评分大于 0，当前人格选择不救。";
				return cancel.i;
			}
		}
		m.rule = cards.some(a => a.key === "shan") ? "可用手牌里有闪，按规则优先选闪。" : "有 " + cards.length + " 张可用牌，按手牌顺序选择第一张。";
		return (cards.find(a => a.key === "shan") || cards[0]).i;
	}
	return (ok || cancel || end || controls[0] || free("skill")[0] || entries[0]).i;
}
