// 仅供房主的隔离引擎加载。所有决策只接受本次可见选项的编号。
export default async function preload({ lib, game, get, ui, _status }) {
	await (await import("/noname/init/browser.js")).default({ lib, game });
	const send = window.paidazi,
		{ table, pool, contest, lock, alternate, lordOnly: only, format, native, bots } = window.matchSetup;
	const mode = format.id;
	const automated = new Set(bots);
	const position = p => (mode === "versus" ? (p.side ? "red" : "blue") : p.identity);
	const roles = ["zhu", "zhong", "zhong", "fan", "fan", "fan", "fan", "nei"];
	const seats = [],
		seen = new WeakSet(),
		steps = new WeakMap();
	let busy = false,
		done = false,
		stamp = 0,
		pending = [],
		lastWait = 0;
	const seat = p => seats.indexOf(p) + 1;
	const plain = x =>
		String(x ?? "")
			.replace(/<[^>]*>/g, "")
			.replace(/\s+/g, " ")
			.trim()
			.slice(0, 230);
	const tr = x => (x ? plain(get.translation(x)) : "");
	const referenceNames = new Map(Object.values(table).flatMap(group => Object.entries(group).map(([name, id]) => [id, name])));
	const title = id => (contest && referenceNames.get(id)) || tr(id);
	// 公开的技能规则保留全文，不套用操作标题的 230 字上限。
	const skillText = (id, player) => tr(id) + " · " + get.skillInfoTranslation(id, id === "tao_nongchao" ? player : undefined);
	const card = c => ({ name: c.name, label: tr(c), type: get.type(c, "trick"), point: c.number, suit: c.suit, nature: c.nature });
	const profile = id => ({ sex: lib.character[id]?.sex, group: lib.character[id]?.group, hp: lib.character[id]?.maxHp || lib.character[id]?.hp, short: tr(id) });
	const hand = p => p.getCards("h").map(c => (c.hasGaintag("tao_yuezhen") ? { ...card(c), yuezhen: true } : card(c)));
	function board(final = false) {
		return seats.map(p => ({
			n: seat(p),
			hero: p.name || "",
			name: p.name ? title(p.name) : "",
			group: p.group,
			sex: p.sex,
			short: p.name ? tr(p.name) : "",
			armor: p.hujia || 0,
			hp: p.name ? p.hp : 0,
			max: p.name ? p.maxHp : 0,
			dead: p.isDead(),
			linked: p.isLinked(),
			wine: Number(p.storage.jiu) || 0,
			turned: p.isTurnedOver(),
			role: final || p === game.zhu || p.identityShown || p.isDead() ? position(p) : "",
			count: p.countCards("h"),
			equip: p.getCards("e").map(tr),
			gear: p.getCards("e").map(card),
			delayed: p.getCards("j").map(c => ({ ...card(c), name: c.viewAs || c.name })),
			judge: p.getCards("j").map(c => tr(c.viewAs || c)),
			skills: p.name
				? p
						.getSkills()
						.filter(s => lib.translate[s + "_info"] && (!lib.skill[s]?.charlotte || (mode === "doudizhu" && ["feiyang", "bahu"].includes(s))))
						.map(id => skillText(id, p))
				: [],
			marks: Object.keys(p.marks || {})
				.filter(k => lib.translate[k])
				.map(k => {
					// 只展示已公开的“潮”和“策”，精策尚未揭开的手牌不属于“策”。
					if (k === "tao_nongchao" || k === "tao_jingce") {
						const cards = p.getExpansions(k);
						return lib.skill[k].marktext + " " + cards.length + (cards.length ? "（" + cards.map(tr).join("、") + "）" : "");
					}
					return tr(k) + " " + (p.countMark(k) || "");
				}),
		}));
	}
	let phase = "";
	// 按结算栈追踪同名牌。子事件（如响应、濒死或五谷选牌）仍在进行时保留父牌。
	const plays = new WeakMap();
	let playId = 0;
	function resolving() {
		const list = [];
		for (let e = _status.event; e; e = e.getParent(1, true)) {
			if (plays.has(e)) list.unshift(plays.get(e));
		}
		return list;
	}
	const state = (final = false) => ({
		resolving: final ? [] : resolving(),
		phaseName: phase,
		harvest: harvestState(),
		discards: Array.from(ui.discardPile?.children || [])
			.filter(c => c.name && !c.classList.contains("infohidden"))
			.map(card),
		board: board(final),
		comparison,
		round: game.roundNumber || 0,
		turn: seat(_status.currentPhase),
		left: ui.cardPile?.childElementCount || 0,
		events: pending.splice(0),
		private: seats.map(p => ({ role: position(p), hand: hand(p) })),
	});
	function log(kind, p, target, text = "", amount = 0) {
		pending.push({ kind, from: seat(p), to: seat(target), text, amount, round: game.roundNumber || 0 });
	}
	// 只在引擎已经公开拼点牌后建立记录，选牌中绝不把对手的暗牌发给其他座位。
	const comparisons = new WeakMap();
	let comparison,
		compareId = 0;
	function reveal(event) {
		const owner = event.player || event.tempplayer;
		const target = event.compareWithCardPile ? 0 : seat(event.target);
		if (!event.card1 || !event.card2 || !seat(owner) || (!target && !event.compareWithCardPile)) return;
		const prev = comparisons.get(event);
		if (prev && prev.to === target) return;
		const next = { id: ++compareId, from: seat(owner), to: target, left: card(event.card1), right: card(event.card2) };
		comparison = next;
		comparisons.set(event, next);
		pending.push({ kind: "compare", round: game.roundNumber || 0, ...next });
	}
	function compareStep(e, { state: stage }) {
		if (stage !== "end") return;
		const prev = comparisons.get(e);
		if (!prev || prev.to !== (e.compareWithCardPile ? 0 : seat(e.target)) || !e.card1 || !e.card2) return;
		const left = card(e.card1),
			right = card(e.card2);
		const multi = Array.isArray(e.result?.num1);
		const idx = e.iiwhile;
		const decided = multi ? Number.isFinite(e.result.num2[idx]) && e.result.num2[idx] === e.num2 && !!e.str : typeof e.result?.bool === "boolean";
		if (!decided && left.label === prev.left.label && right.label === prev.right.label) return;
		const next = { ...prev, left, right, num1: e.num1, num2: e.num2 };
		if (decided) {
			const tie = multi ? !e.forceWinner && e.num1 === e.num2 : e.result.tie;
			next.winner = tie ? 0 : multi ? seat(e.winner) : e.result.bool ? prev.from : prev.to || -1;
			comparisons.delete(e);
			if (comparison?.id === next.id) comparison = null;
		} else {
			comparisons.set(e, next);
			comparison = next;
		}
		pending.push({ kind: decided ? "compareResult" : "compareChange", round: game.roundNumber || 0, ...next });
	}
	// 只复制本体五谷丰登已经公开的对话框，保留原始牌序和每张牌的领取者。
	let harvest;
	function harvestState() {
		if (!harvest || !ui.dialogs.includes(harvest.dialog)) return null;
		const { dialog, cards, owners } = harvest;
		return { id: dialog.videoId, cards: cards.map(card), owners: owners.slice(), caption: plain(dialog.content.firstChild?.textContent) };
	}
	function harvestStep(e, { state: stage }) {
		if (stage !== "end" || done) return;
		if (e.name === "wuguContentBefore") {
			const parent = e.getParent();
			const dialog = ui.dialogs.find(d => d.videoId === parent.preResult);
			if (!dialog || !parent.wuguShownCards || dialog === harvest?.dialog) return;
			const cards = dialog.buttons.map(b => b.link);
			harvest = { dialog, cards, owners: cards.map(() => 0) };
			pending.push({ kind: "harvest", from: seat(parent.player), round: game.roundNumber, faces: cards.map(card) });
		} else if (harvest && e.name === "wuguContentAfter" && e.preResult === harvest.dialog.videoId) harvest = null;
		else return;
		if (!busy) send({ type: "sync", ...state() });
	}
	function record(e, { state: stage }) {
		const kind = e.name;
		if (seen.has(e) || !seat(e.player)) return;
		if (kind === "showCards" && e.triggeronly) {
			if (stage === "begin") {
				const parent = e.getParent();
				if (parent?.name?.startsWith("chooseToCompare")) reveal(parent);
			}
			return;
		}
		if (kind === "gain" && stage === "end" && harvest && e.getParent()?.name === "wugu") {
			for (const c of e.cards || []) {
				const i = harvest.cards.indexOf(c);
				if (i < 0 || harvest.owners[i]) continue;
				harvest.owners[i] = seat(e.player);
				log("harvestPick", e.player, null, tr(c));
			}
			if (!busy) send({ type: "sync", ...state() });
		}
		if (stage !== (["link", "turnOver", "changeHp", "showCards", "draw", "judge", "gain"].includes(kind) ? "end" : "begin")) return;
		if (kind === "judge" && !e.result?.card) return;
		if (kind === "draw" && (!e.result?.length || e.cancelled)) return;
		if (kind === "gainPlayerCard") {
			const parent = e.getParent();
			if (parent.name !== "daoshu" || !lib.suit.includes(parent.suit)) return;
			// 盗书公开声明花色，获得的手牌仍按自己的视角显示。
			log("skillChoice", e.player, parent.target, "盗书 · 声明" + tr(parent.suit + "2"));
		}
		if (kind === "gain" && (!seat(e.source) || !e.cards?.length || e.source === e.player || !["give", "giveAuto"].includes(e.animate))) return;
		seen.add(e);
		if (kind === "changeHp") {
			// 目标可能在弃牌触发的技能中先行阵亡。此时后续 damage 仍会结束，但没有实际结算体力变化。
			const cause = e.getParent();
			if (e.changedHp == null || cause.player !== e.player || !(cause.num > 0)) return;
			if (cause.name === "loseHp" && e.num < 0) log("loseHp", e.player, null, "", -e.num);
			else if (cause.name === "damage" || cause.name === "recover") {
				log(cause.name, cause.source || e.player, e.player, "", cause.num);
				if (cause.nature) pending.at(-1).nature = cause.nature;
				if (e.hujia) pending.at(-1).armor = e.hujia;
			}
		} else if (kind === "link" || kind === "turnOver") {
			const yes = kind === "link" ? e.player.isLinked() : e.player.isTurnedOver();
			log(kind, e.player, null, kind === "link" ? (yes ? "横置" : "解除连环") : yes ? "翻面" : "翻回");
		} else if (kind === "die" || kind === "dying") {
			log(kind, e.player, e.source);
			if (e.reason?.name === "loseHp") pending.at(-1).cause = "loseHp";
		} else if (kind === "draw") {
			const parent = e.getParent();
			const reward = mode === "identity" && parent.name === "die" && parent.source === e.player && parent.player?.identity === "fan";
			log(kind, e.player, null, reward ? "击杀反贼" : "", e.result.length);
		} else if (kind === "gain") log("give", e.source, e.player, "", e.cards.length);
		else if (kind === "useCard" || kind === "respond") {
			log(kind, e.player, kind === "useCard" ? e.targets?.[0] : null, tr(e.card));
			if (e.card?.name) pending.at(-1).played = card(e.card);
			if (kind === "useCard" && e.targets?.length) pending.at(-1).targets = e.targets.map(seat).filter(Boolean);
			if (kind === "useCard" && e.card?.name) {
				const play = pending.at(-1);
				play.playId = ++playId;
				plays.set(e, play);
			}
		} else if (kind === "useSkill" || kind === "logSkillBegin") {
			const info = lib.skill[e.skill];
			if (!info || !lib.translate[e.skill]) return;
			// 主动技由 useSkill 直接输出动画，触发技和主动调用 logSkill 的技能另有事件。
			if (kind === "useSkill" && (info.direct || info.log === false)) return;
			if (kind === "logSkillBegin" && e.log_event?.name === "useSkill" && e.log_event.skill === e.skill && !info.direct && info.log !== false) return;
			log("useSkill", e.player, e.targets?.[0], tr(e.skill));
			if (e.targets?.length) pending.at(-1).targets = e.targets.map(seat).filter(Boolean);
		} else if (kind === "judge") {
			log(kind, e.player, null, plain(e.judgestr) + " · " + tr(e.result.card));
			pending.at(-1).faces = [card(e.result.card)];
			pending.at(-1).success = e.result.bool;
		} else if ((kind === "showCards" || kind === "discard") && e.cards?.length && !e.blank && e.visible !== false) {
			log(kind, e.player, null, e.cards.map(tr).join("、"));
			pending.at(-1).faces = e.cards.map(card);
		} else if (kind === "phase") log(kind, e.player);
	}
	async function draft() {
		seats.push(...game.players);
		if (seats.length !== format.size) throw Error(format.name + "的引擎座位不匹配，实际 " + seats.length);
		lib.init.onfree();
		const idsOK = new Set(pool.filter(id => lib.character[id]));
		if (idsOK.size !== pool.length)
			throw Error(
				"有武将未加载，请检查武将包并重新构建：" +
					pool
						.filter(id => !idsOK.has(id))
						.slice(0, 5)
						.join("、")
			);
		const family = id => Object.keys(alternate).find(k => alternate[k] === id) || id;
		const unused = [...new Set(pool.map(family))].filter(id => id !== family(lock?.hero));
		const choices = id => [id, alternate[id]].filter(x => idsOK.has(x));
		const quota = contest ? { zhu: 6, fan: 7, zhong: 8, nei: 9 } : { zhu: 3, fan: 3, zhong: 4, nei: 6 };
		const fixed = p => lock?.hero && lock.seat === seat(p);
		const candidate = id => ({ kind: "hero", key: id, label: title(id), info: lib.character[id].skills.map(skill => skillText(skill)).join(" / "), profile: profile(id) });
		const ask = async (p, group) => {
			const options = fixed(p) ? [lock.hero] : group.flatMap(choices);
			if (!options.length) throw Error("当前将池中可选武将不足");
			if (automated.has(seat(p))) {
				const id = fixed(p) ? lock.hero : options.randomGet();
				return { p, id, faction: lib.character[id].group === "shen" ? ["wei", "shu", "wu", "qun"].randomGet() : null };
			}
			const moves = options.map(candidate);
			const index = await send({ type: "ask", ...state(), seat: seat(p), event: "chooseCharacter", prompt: "请选择武将", moves });
			const id = options[index] || options[0];
			let faction;
			if (lib.character[id].group === "shen") {
				const groups = ["wei", "shu", "wu", "qun"];
				const at = await send({ type: "ask", ...state(), seat: seat(p), event: "chooseControl", prompt: "选择势力", moves: groups.map(k => ({ kind: "control", key: k, label: tr(k) })) });
				faction = groups[at] || "shu";
			}
			return { p, id, faction };
		};
		const revealPick = ({ p, id, faction }) => {
			unused.remove(family(id));
			p.init(id);
			if (p === game.zhu && (mode === "identity" || (mode === "doudizhu" && !p.isInitFilter("noZhuHp")))) {
				p.maxHp++;
				p.hp++;
				p.update();
			}
			if (faction) p.changeGroup(faction, false, false);
		};
		if (mode !== "identity") {
			const available = unused.filter(id => !only.includes(id)).randomSort();
			const count = mode === "doudizhu" ? 4 : 6;
			const hands = seats.map(() => []);
			for (let round = 0; round < count; round++) {
				for (const hand of hands) if (available.length) hand.push(available.pop());
			}
			let first = seats[0];
			if (mode === "doudizhu") {
				// 大厅已随机轮转。仅向叫分者展示其手中的候选将，前两人都不叫时第三人当地主。
				for (const [i, p] of seats.entries()) {
					first = p;
					if (i === 2) break;
					const preview = hands[i].flatMap(choices).map(candidate);
					const moves = ["不叫", "叫地主"].map(label => ({ label, kind: "control", key: label }));
					const index = await send({ type: "ask", ...state(), seat: seat(p), event: "bid", prompt: "是否叫地主？", preview, moves });
					log("bid", p, null, moves[index].label);
					if (index === 1) break;
				}
				hands[seat(first) - 1].push(...available.splice(0, 3));
			}
			if (mode === "versus") {
				_status.firstAct = first;
				for (const [i, p] of seats.entries()) {
					p.side = i === 0 || i === 3;
					p.identityShown = true;
					p.ai.shown = 1;
				}
			} else {
				game.zhu = first;
				for (const p of seats) {
					p.identity = p === first ? "zhu" : "fan";
					p.showIdentity();
				}
			}
			const picks = await Promise.all(seats.map((p, i) => ask(p, hands[i])));
			for (const pick of picks) revealPick(pick);
			_status.characterlist = unused.filter(id => !only.includes(id)).flatMap(choices);
			log("start", first, null, format.roles[position(first)] + "先行");
			await send({ type: "sync", ...state() });
			return;
		}
		const ids = ["zhu", ...roles.slice(1).randomSort()];
		if (lock?.role && ids.includes(lock.role)) {
			const i = ids.indexOf(lock.role),
				j = lock.seat - 1;
			[ids[i], ids[j]] = [ids[j], ids[i]];
		}
		for (const [i, p] of seats.entries()) {
			p.identity = ids[i];
			p.isZhu = p.identity === "zhu";
			p.identityShown = p.isZhu;
			if (p.isZhu) game.zhu = p;
			p.setIdentity(p.isZhu ? "zhu" : "cai");
		}
		// 先公布主公。其余七人按同名组无放回分发，池子不足时轮流各发一组。
		const shuffled = unused.slice().randomSort();
		// 普通局按本体的势力筛选常备主。比赛预设才使用表中指定的常备主和仅主。
		const reserved = new Set(contest ? Object.values(table.常备主) : shuffled.filter(id => lib.character[id]?.isZhugong));
		const lords = shuffled.filter(id => reserved.has(id));
		const first = contest ? lords.slice(0, 4) : [...new Map(lords.map(id => [lib.character[id].group, id])).values()];
		const mustPickLordOnly = shuffled.filter(id => !only.includes(id)).length <= (lock?.hero && lock.seat !== 1 ? 6 : 7);
		const count = contest ? quota.zhu + 4 - first.length : quota.zhu;
		const lordGroup = mustPickLordOnly ? shuffled.filter(id => only.includes(id)) : first.concat(shuffled.filter(id => !reserved.has(id)).slice(0, count));
		revealPick(await ask(game.zhu, lordGroup));
		const others = seats.slice(1);
		const hands = others.map(() => []);
		const poolLeft = unused.filter(id => !only.includes(id)).randomSort();
		for (let round = 0; round < Math.max(...Object.values(quota)) && poolLeft.length; round++) {
			for (const [i, p] of others.entries()) {
				if (poolLeft.length && !fixed(p) && round < quota[p.identity]) hands[i].push(poolLeft.pop());
			}
		}
		const picked = await Promise.all(others.map((p, i) => ask(p, hands[i])));
		for (const choice of picked) revealPick(choice);
		_status.characterlist = unused.flatMap(choices);
		log("start", game.zhu);
		await send({ type: "sync", ...state() });
	}
	const visible = node => node?.isConnected && !node.classList.contains("hidden") && !node.classList.contains("removing") && !node.classList.contains("disabled") && node.style.display !== "none";
	// 隔离各座位的“不无懈”。本机原生按钮只有一份，直接点击会连带跳过其他真人。
	const passed = new WeakMap();
	function legal(e, p) {
		const list = [],
			run = [];
		const add = (move, fn) => {
			list.push(move);
			run.push(fn);
		};
		if (e.moved && e.name.startsWith("chooseToMove")) {
			if (e.isPlayingAnimation || e.dialog.isBusy) return { list, run };
			const rows = e.buttonss || e.moved.map((_, i) => e.dialog.itemContainers[2 * (i + 1)]);
			const rowName = i => plain(e.list[i]?.[0]) || "第" + (i + 1) + "行";
			for (const [i, row] of rows.entries())
				for (const [k, node] of Array.from(row.children).entries()) {
					for (const [j, dest] of rows.entries()) {
						if ((i === j && k === 0) || !e.filterMove(node, j, e.moved)) continue;
						const label = rowName(i) + " · " + tr(node.link) + " → " + rowName(j);
						add({ kind: "move", label, key: i + "-" + k + "-" + j, info: row.children.length }, () => {
							// 引擎的拖放依赖屏幕坐标，异地座位按已验证的区域编号移牌。
							if (!e.filterMove(node, j, e.moved)) return;
							dest.prepend(node);
							rows.forEach((r, index) => {
								e.moved[index] = get.links(Array.from(r.children));
							});
						});
					}
				}
			if (e.filterOk(e.moved)) add({ kind: "ok", label: "确定" }, () => e.custom.replace.confirm(true));
			if (!e.forced) add({ kind: "cancel", label: "取消" }, () => e.custom.replace.confirm(false));
			return { list, run };
		}
		const choice = (node, kind, key, label, info) => {
			const selected = node.classList.contains("selected");
			if (!node.classList.contains("selectable") && !selected) return;
			add({ kind, key, label, selected, info }, () => node.click());
		};
		for (const zone of ["h", "e", "s"]) for (const [index, c] of p.getCards(zone).entries()) choice(c, "card", c.name, tr(c), { ...card(c), zone, index });
		for (const t of seats) choice(t, "target", seat(t), seat(t) + "号 " + title(t.name));
		const dialog = e.dialog?.buttons ? e.dialog : ui.dialog;
		for (const [i, b] of (dialog?.buttons || []).entries()) {
			if (!visible(b) || b.classList.contains("noclick")) continue;
			const hidden = b.matches(".infohidden,.blank,.blankButton,.cardback") || b.querySelector(".infohidden,.cardback");
			// 别人的暗牌即使在 DOM 中持有真实 link，也只能透出显示内容和序号。
			const label = hidden ? "暗牌 " + (i + 1) : plain(b.innerText) || (typeof b.link === "string" ? tr(b.link) : "") || "选项 " + (i + 1);
			const face = !hidden && b.matches(".card") && get.itemtype(b.link) === "card" && label.includes(tr(b.link.name)) && /[♠♣♥♦]/.test(label);
			const harvestIndex = dialog === harvest?.dialog ? harvest.cards.indexOf(b.link) : -1;
			choice(b, "button", i, label, harvestIndex >= 0 ? { ...card(b.link), harvestIndex } : face ? card(b.link) : undefined);
		}
		for (const c of ui.controls) {
			if (!visible(c) || c === ui.tempnowuxie || (c.classList.contains("stayleft") && c !== e.endButton)) continue;
			for (const item of c.children) {
				if (!visible(item) || item.classList.contains("exclude") || item.link == null) continue;
				if (["AI代选", "全选", "反选", "全不选", "重选"].includes(item.link) || item.innerText.startsWith("不无懈")) continue;
				const skill = c === ui.skills || c === ui.skills2 || c === ui.skills3;
				const kind = skill ? "skill" : item.link === "ok" ? "ok" : item.link === "cancel" ? "cancel" : c === e.endButton ? "end" : "control";
				add({ kind, key: String(item.link), label: plain(item.innerText) || tr(item.link), info: skill ? skillText(item.link) : "" }, () => item.click());
			}
		}
		const cancel = list.findIndex(m => m.kind === "cancel");
		if (cancel >= 0 && e.type === "wuxie" && !e.skill && e.state > 0 && e.info_map?.tempnowuxie) {
			const origin = e.getParent("useCard", true);
			if (origin && origin.card?.name === e.info_map.card?.name && !list.some(m => m.selected)) {
				if (passed.get(origin)?.has(p)) return { list, run, skip: run[cancel] };
				if (!automated.has(seat(p))) {
					const name = tr(origin.card.name);
					add({ kind: "passTrick", key: origin.card.name, label: "不无懈" + name, info: "仅跳过这张" + name + "剩余目标的无懈询问" }, () => {
						if (!passed.has(origin)) passed.set(origin, new Set());
						passed.get(origin).add(p);
						run[cancel]();
					});
				}
			}
		}
		return { list, run };
	}
	async function tick() {
		if (done || busy || !seats.length || !_status.paused || _status.over) return;
		const e = _status.event,
			p = e?.player;
		if (!seat(p)) return;
		const { list, run, skip } = legal(e, p);
		if (skip) return skip();
		if (!list.length) {
			if (++lastWait === 150)
				console.warn(
					"等待操作",
					e.name,
					ui.controls.map(c => c.innerText),
					ui.dialog?.innerText?.slice(0, 150)
				);
			return;
		}
		busy = true;
		lastWait = 0;
		try {
			if (!steps.has(e)) steps.set(e, ++stamp);
			const caption = typeof e.prompt === "string" ? e.prompt : e.type === "phase" ? "出牌阶段" : e.dialog?.querySelector?.(".caption")?.innerText;
			const prompt = [plain(caption) || tr(e.name), typeof e.prompt2 === "string" ? plain(e.prompt2) : "", ...(Array.isArray(e.choiceList) ? e.choiceList.map(plain) : [])].filter(Boolean).join("　");
			const index = await send({ type: "ask", ...state(), seat: seat(p), event: e.name, id: steps.get(e), phase: e.type === "phase", skill: tr(e.skill), prompt, moves: list });
			if (done || e !== _status.event || !_status.paused) return;
			if (index === -1 && native) {
				if (!_status.auto) ui.click.auto("forced");
				return;
			}
			const now = legal(e, p);
			if (run[index] && JSON.stringify(now.list[index]) === JSON.stringify(list[index])) now.run[index]();
		} finally {
			busy = false;
		}
	}
	let paused = false,
		stepOnce = false,
		pace = window.matchSetup.speed || 1;
	window.paidaziControls = args => {
		automated.clear();
		for (const n of args.bots) automated.add(n);
		pace = args.speed || 1;
		paused = args.paused;
		stepOnce = args.step;
		if (paused && !stepOnce) game.pause2();
		else game.resume2();
	};
	lib.arenaReady.push(() => {
		lib.config.version = lib.version;
		lib.config.duration = native ? 100 : 12;
		if (native) {
			game.globalEventHandlers.pushHandler("useCard", (e, { state }) => {
				if (state !== "begin" || seen.has(e) || !automated.has(seat(e.player))) return;
				if (stepOnce) {
					stepOnce = false;
					game.pause2();
				} else if (!paused) {
					game.pause2();
					setTimeout(() => {
						if (!paused) game.resume2();
					}, 480 / pace);
				}
			});
		}
		game[mode === "versus" ? "chooseCharacterTwo" : "chooseCharacter"] = () =>
			game.createEvent("chooseCharacter", false).setContent(async () => {
				await draft();
			});
		// 自定义决策保留公开立场提示，原生托管使用模式自带的态度与选牌逻辑。
		if (!native && mode === "identity")
			get.rawAttitude = get.realAttitude = (from, to) => {
				if (from === to) return 5;
				if (to !== game.zhu || from !== game.me) return 0;
				return from.identity === "fan" ? -5 : 5;
			};
		for (const key of ["wuguContentBefore", "wuguContentAfter"]) game.globalEventHandlers.pushHandler(key, harvestStep);
		for (const key of ["link", "turnOver", "useCard", "respond", "phase", "changeHp", "die", "dying", "useSkill", "logSkillBegin", "gainPlayerCard", "judge", "discard", "showCards", "draw", "gain"]) game.globalEventHandlers.pushHandler(key, record);
		for (const key of ["chooseToCompare", "chooseToCompareMultiple", "chooseToCompareMeanwhile"]) game.globalEventHandlers.pushHandler(key, compareStep);
		for (const [name, label] of Object.entries({ phaseZhunbei: "准备", phaseJudge: "判定", phaseDraw: "摸牌", phaseUse: "出牌", phaseDiscard: "弃牌", phaseJieshu: "结束" })) {
			game.globalEventHandlers.pushHandler(name, (_event, { state: stage }) => {
				if (stage === "begin") phase = label;
			});
		}
		const names = new Set([...Object.keys(lib.element.content), "chooseToUse", "chooseToRespond", "chooseButton", "chooseBool", "chooseControl", "chooseToDiscard", "chooseTarget", "chooseCard", "chooseCardTarget", "choosePlayerCard", "chooseToCompare", "discardPlayerCard", "gainPlayerCard", "chooseToMove", "chooseToGive", "chooseToCompareMultiple", "chooseDrawRecover"]);
		for (const key of names)
			if (/^(choose|discardPlayerCard|gainPlayerCard)/.test(key))
				game.globalEventHandlers.pushHandler(key, (e, { state: stage }) => {
					if (stage !== "begin" || !seat(e.player)) return;
					if (automated.has(seat(e.player))) {
						// 留给无名杀的非本机分支处理，避免把决策拆成一串模拟点击。
						if (e.player === game.me && !_status.auto) ui.click.auto("forced");
						return;
					}
					if (native && _status.auto) ui.click.auto("forced");
					if (e.player !== game.me) game.swapControl(e.player);
				});
		lib.onover.push(() => {
			done = true;
			send({ type: "over", ...state(true) });
		});
		setInterval(() => tick().catch(err => console.error(err.stack)), 20);
		setInterval(() => {
			if (!done && !busy && pending.length && seats.length === format.size) send({ type: "sync", ...state() });
		}, 300);
	});
}
