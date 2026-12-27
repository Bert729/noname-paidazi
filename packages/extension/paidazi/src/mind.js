// 这个模块只接收一个座位的可见信息，不引用无名杀全局对象或其他座位的记忆。
export const personas = [
	["军八老油条", "盯行动找队友，先手拆顺控场，点名质疑", 5, 6, "先别急着交底"],
	["暴躁菜刀", "优先强攻，有杀就出，越被打越上头", 10, 8, "有本事再来"],
	["乐子人", "偏爱群攻和翻盘，大胆起哄接梗", 8, 10, "哈哈哈又有节目了"],
	["沉默高手", "偏防御运营，很少开口，关键时刻报点", 3, 1, "看牌序"],
	["记仇哥", "优先反击打过自己的人，记得救命之恩", 7, 7, "这笔我记着了"],
	["嘴硬王", "积极拼点，爱给自己找台阶", 7, 8, "这波我有想法"],
	["老好人", "偏爱辅助，主动救队友，温和劝架", 2, 5, "好好打嘛"],
	["阴谋论者", "容易怀疑救人和表忠背后的动机", 4, 9, "这事不对劲"],
	["萌新", "熟悉规则，偶尔选错目标，爱问队友", 6, 5, "这咋选啊"],
	["赌狗", "偏爱判定、拼点和极限操作，敢于赌牌", 9, 7, "我赌一手"],
].map(([name, style, risk, talk, line]) => ({ name, style, risk, talk, line }));
export function mind(seat, persona, past = []) {
	return { seat, persona, past, recent: [], history: [], grudge: {}, votes: {}, plan: "", target: 0, spoken: 0, turn: 0, lastId: null, tries: 0, skipped: new Set(), trace: [], lastSay: "", mistakes: 0 };
}
export function learn(m, e, board) {
	const lord = board.find(x => x.role === "zhu")?.n;
	m.recent.push(e);
	if (m.recent.length > 16) m.recent.shift();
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
	const attack = e.kind === "damage" || (e.kind === "useCard" && /杀|决斗|过河拆桥|顺手牵羊|乐不思蜀/.test(e.text));
	if (!e.from || !e.to || e.from === e.to || (!attack && e.kind !== "recover")) return;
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
	for (const p of v.board) {
		if (p.n === m.seat || p.role) continue;
		const x = Math.max(-4, Math.min(4, (m.votes[p.n] || 0) + (m.grudge[p.n] || 0) * (v.role === "fan" ? -0.4 : 0.35)));
		const a = remain.zhong * Math.exp(-x),
			b = remain.fan * Math.exp(x),
			c = remain.nei * (m.persona.name === "阴谋论者" ? 1.7 : 1);
		const total = a + b + c || 1;
		const zhong = Math.round((100 * a) / total),
			fan = Math.round((100 * b) / total);
		result[p.n] = { zhong, fan, nei: Math.max(0, 100 - zhong - fan) };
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
	m.rule = "按当前可用操作和手牌优先级选择";
	const entries = moves.map((a, i) => ({ ...a, i }));
	const find = kind => entries.find(a => a.kind === kind);
	const selected = entries.filter(a => a.selected),
		free = kind => entries.filter(a => a.kind === kind && !a.selected);
	const best = (a, score) => a.map(x => [x, score(x)]).sort((a, b) => b[1] - a[1])[0]?.[0];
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
	if (m.lastId !== v.id) {
		m.lastId = v.id;
		m.tries = 0;
	}
	m.tries++;
	if (find("hero")) {
		m.rule = "按人格风险偏好、伤害能力和摸牌收益选将";
		return best(entries, a => {
			const aggressive = /杀|伤害|拼点|判定/.test(a.info);
			return (aggressive ? risk : 10 - risk) + (/摸|获得/.test(a.info) ? 3 : 0) + Math.random() * 6;
		}).i;
	}
	if (event === "chooseBool" && ok && cancel) {
		m.rule = "按发动代价与风险偏好决定是否发动";
		return (/失去|弃置|减.*上限/.test(prompt) && risk < 6 ? cancel : ok).i;
	}
	if (m.tries > 22) return (end || cancel || ok || controls[0] || entries[m.tries % entries.length]).i;
	if (ok && (selected.length || !phase || !cards.length)) {
		m.rule = "提交已满足条件的选择";
		return ok.i;
	}
	if (controls.length && !phase) return (controls.find(x => !/^取消|不发动|放弃/.test(x.label)) || controls[0]).i;
	if (buttons.length) {
		m.rule = "优先选桃或无中生有，同等优先级随机选";
		return best(buttons, a => (/桃|无中/.test(a.label) ? 4 : Math.random())).i;
	}
	if (targets.length) {
		const help = /救|回复|交给|令.*摸|补充|分配/.test(prompt) || top?.key === "tao";
		const score = a => threat(m, v, v.board[a.key - 1]) * (help ? -1 : 1);
		m.rule = help ? "优先帮助威胁评分低的角色" : "按身份倾向、集火目标和体力评估威胁";
		const t = best(targets, score);
		if (phase && !help && score(t) < -8 && end) return end.i;
		return t.i;
	}
	const priority = a => ({ tao: me.hp < me.max ? 14 : 0, wuzhong: 13, shunshou: 11, guohe: 10, sha: risk + 4, juedou: risk + 3, nanman: risk + 1, wanjian: risk + 1, jiu: 6, wugu: 2, taoyuan: 1, tiesuo: 2, shandian: risk - 7, wuxie: 1 })[a.key] ?? (a.info?.type === "equip" ? 9 : 5);
	if (phase) {
		const use = best(
			cards.filter(a => !m.skipped.has(a.label) && priority(a) > 0),
			priority
		);
		if (use && !top) {
			m.rule = "按体力、牌效和风险偏好优先使用可用手牌";
			m.skipped.add(use.label);
			return use.i;
		}
		const skill = free("skill").find(a => !m.skipped.has(a.key) && !/重铸|整肃/.test(a.label));
		if (skill && !selected.length && risk >= 5) {
			m.rule = "当前偏好允许主动尝试可用技能";
			m.skipped.add(skill.key);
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
			if (dying && threat(m, v, dying) > 0 && m.persona.name !== "老好人") return cancel.i;
		}
		m.rule = "按响应条件优先打出闪，否则选首张合法牌";
		return (cards.find(a => a.key === "shan") || cards[0]).i;
	}
	return (ok || cancel || end || controls[0] || free("skill")[0] || entries[0]).i;
}
