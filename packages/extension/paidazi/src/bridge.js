// 仅供房主的隔离引擎加载。所有决策只接受本次可见选项的编号。
export default async function preload({ lib, game, get, ui, _status }) {
	await (await import("/noname/init/browser.js")).default({ lib, game });
	const send = window.paidazi,
		{ table, pool, contest, draftCounts = [], lock, alternate, lordOnly: only, format, native, bots, humans = [] } = window.matchSetup;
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
	const plainText = x =>
		String(x ?? "")
			.replace(/<[^>]*>/g, "")
			.replace(/\s+/g, " ")
			.trim();
	const plain = x => plainText(x).slice(0, 230);
	const tr = x => (x ? plain(get.translation(x)) : "");
	const groupName = group => (group && group !== "unknown" ? tr(lib.translate[group + "2"] ? group + "2" : group) : "");
	const referenceNames = new Map(Object.values(table).flatMap(group => Object.entries(group).map(([name, id]) => [id, name])));
	const title = id => (contest && referenceNames.get(id)) || tr(id);
	// 公开的技能规则保留全文，不套用操作标题的 230 字上限。
	const skillText = (id, player) => tr(id) + " · " + get.skillInfoTranslation(id, id === "tao_nongchao" ? player : undefined);
	const card = c => ({ name: c.name, label: tr(c), type: get.type(c, "trick"), point: c.number, suit: c.suit, nature: c.nature });
	const profile = id => ({ sex: lib.character[id]?.sex, group: lib.character[id]?.group, hp: lib.character[id]?.maxHp || lib.character[id]?.hp, short: tr(id) });
	const hand = p =>
		p.getCards("h").map(c => {
			const data = card(c);
			if (c.hasGaintag("tao_yuezhen")) data.yuezhen = true;
			// 只在持牌者的手牌快照中标出泰然牌。未回复体力时仍须弃牌。
			if (c.hasGaintag("tairan")) data.tairanHp = p.storage.tairan2 || 0;
			return data;
		});
	// 木牛牌只发给持有者，保留特殊区原序号，避免与其他技能的特殊牌错位。
	const muniu = p => p.getCards("s").flatMap((c, index) => (c.hasGaintag("muniu") ? [{ ...card(c), index }] : []));
	// 限定技也调用 awakenSkill。只记录已明置武将实际完成的觉醒，重置后可以再次提示。
	const awakened = new WeakMap();
	function collectAwakenings() {
		for (const p of seats) {
			if (!p.name || p.name === "unknown" || !p.awakenedSkills.length) {
				awakened.delete(p);
				continue;
			}
			const previous = awakened.get(p) || [];
			const skills = p.awakenedSkills.filter(id => lib.skill[id]?.juexingji && lib.translate[id]);
			awakened.set(p, skills);
			for (const id of skills) {
				if (previous.includes(id)) continue;
				log("useSkill", p, null, tr(id));
				pending.at(-1).awaken = true;
			}
		}
	}
	function markKeys(p) {
		const keys = Object.keys(p.marks || {});
		// 急袭用掉最后一张田时引擎会移除标记，明置的屯田武将仍需看到零张。
		if (p.name && p.name !== "unknown" && !p.isDead() && (p.hasSkill("tuntian") || p.hasSkill("oltuntian"))) {
			return ["tuntian", ...keys.filter(k => k !== "tuntian" && k !== "oltuntian")];
		}
		return keys;
	}
	function board(final = false) {
		collectAwakenings();
		return seats.map(p => ({
			n: seat(p),
			hero: p.name || "",
			name: p.name ? title(p.name) : "",
			group: p.group,
			groupName: p.name && p.name !== "unknown" ? groupName(p.group) : "",
			awakened: awakened.get(p) || [],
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
			cargo: p.countCards("s", c => c.hasGaintag("muniu")),
			delayed: p.getCards("j").map(c => ({ ...card(c), name: c.viewAs || c.name })),
			judge: p.getCards("j").map(c => tr(c.viewAs || c)),
			skillIds: p.name ? p.getSkills().filter(s => lib.translate[s + "_info"] && (!lib.skill[s]?.charlotte || (mode === "doudizhu" && ["feiyang", "bahu"].includes(s)))) : [],
			get skills() {
				return this.skillIds.map(id => skillText(id, p));
			},
			marks: markKeys(p)
				.filter(k => lib.translate[k])
				.map(k => {
					if (k === "muniu_skill") return tr(k) + " " + p.countCards("s", c => c.hasGaintag("muniu"));
					// 两版屯田和急袭共用同一组扩展牌，countMark 读不到张数。
					if (k === "tuntian" || k === "oltuntian") return "田 " + p.getExpansions("tuntian").length;
					// 只展示已公开的“潮”和“策”，精策尚未揭开的手牌不属于“策”。
					if (k === "tao_nongchao" || k === "tao_jingce") {
						const cards = p.getExpansions(k);
						return lib.skill[k].marktext + " " + cards.length + (cards.length ? "（" + cards.map(tr).join("、") + "）" : "");
					}
					return tr(k) + " " + (p.countMark(k) || "");
				})
				.concat((awakened.get(p) || []).map(id => "已觉醒【" + tr(id) + "】")),
		}));
	}
	let phase = "";
	// 按结算栈追踪同名牌。子事件（如响应、濒死或五谷选牌）仍在进行时保留父牌。
	const plays = new WeakMap();
	// 只记录已发动的公开目标，响应、重连及切换观战视角时沿结算栈恢复。
	const directions = new WeakMap();
	const announcedSkills = new WeakMap();
	let directionId = 0;
	function setDirection(event, entry) {
		entry.directionId = ++directionId;
		directions.set(event, entry);
	}
	function activeDirection() {
		for (let e = _status.event; e; e = e.getParent(1, true)) {
			const entry = directions.get(e);
			if (!entry) continue;
			if (entry.addedTargets) return { ...entry, targets: e.targets.map(seat), addedTargets: e.addedTargets.map(seat) };
			return entry;
		}
		return null;
	}
	// 例如御绥发动时尚未选人。只补录已公开技能实际画出的指向线，不广播 chooseTarget 的候选或点选过程。
	function recordSkillLine(source, position) {
		const event = get.event();
		if (!event || event.player !== source || !lib.skill[event.name]) return;
		const announced = announcedSkills.get(event) || announcedSkills.get(event.getParent());
		if (!announced || announced.skill !== event.name || announced.from !== seat(source)) return;
		const target = seat(seats.find(p => p.dataset.position === position));
		if (!target || target === announced.from || announced.targets.includes(target)) return;
		let entry = directions.get(event);
		if (entry?.kind !== "skillTarget" || !pending.includes(entry)) {
			log("skillTarget", source, seats[target - 1], tr(event.name));
			entry = pending.at(-1);
			entry.targets = [];
			setDirection(event, entry);
		}
		entry.targets.add(target);
	}
	// 本体用 closeDialog=false 将亮牌交给父事件关闭，例如火攻要等弃牌和伤害都结算完。
	const shownDialogs = new Map();
	let playId = 0;
	function resolving() {
		const list = [];
		for (let e = _status.event; e; e = e.getParent(1, true)) {
			if (plays.has(e)) list.unshift(plays.get(e));
		}
		for (const [dialog, cards] of shownDialogs) {
			if (ui.dialogs.includes(dialog)) list.push(...cards);
			else shownDialogs.delete(dialog);
		}
		return list;
	}
	const state = (final = false) => ({
		resolving: final ? [] : resolving(),
		direction: final ? null : activeDirection(),
		phaseName: phase,
		harvest: harvestState(),
		judgment: final ? null : judgmentState(),
		discards: Array.from(ui.discardPile?.children || [])
			.filter(c => c.name && !c.classList.contains("infohidden"))
			.map(card),
		board: board(final),
		comparison,
		round: game.roundNumber || 0,
		turn: seat(_status.currentPhase),
		left: ui.cardPile?.childElementCount || 0,
		events: pending.splice(0),
		private: seats.map(p => ({ role: position(p), hand: hand(p), muniu: muniu(p), hiddenHero: p.name === "unknown" ? p.name1 : undefined })),
	});
	function log(kind, p, target, text = "", amount = 0) {
		pending.push({ kind, from: seat(p), to: seat(target), text, amount, round: game.roundNumber || 0 });
	}
	// 顺手、借刀、盗书也会播放给牌动画。只追到本次移牌的直接原因，不能借用外层锦囊或上一次出牌的意图。
	function transferReason(e) {
		let action = e.getParent(1, true);
		const taken = action?.name === "gainPlayerCard";
		while (action && ["gainPlayerCard", "chooseToGive", "give", "gainMultiple", "loseAsync"].includes(action.name)) action = action.getParent(1, true);
		const cause = action?.name === "useSkill" ? action.skill : action?.name;
		if (cause === "jiedao") return { transfer: "forced", cause };
		if (cause === "daoshu") return { transfer: taken ? "take" : "return", cause };
		if (cause === "shunshou") return { transfer: "take", cause };
		if (taken) return { transfer: "take" };
		if (["mingjian", "remingjian", "qingjian", "new_qingjian", "xinqingjian", "reliangying", "liangying", "rende", "rerende", "yiji", "reyiji", "xiantu", "rexiantu", "mizhao", "kaikang"].includes(cause) && action.player === e.source) return { transfer: "gift", cause };
		return { transfer: "unknown" };
	}
	// 改判时可能再次发起判定。只展示最内层已翻开的牌，结束后恢复外层。
	const judgments = new Map();
	function judgmentState() {
		if (!judgments.size) return null;
		const [e, { initial, ...data }] = [...judgments].at(-1);
		const face = data.finished ? e.result.card : e.player.judging[0];
		return face ? { ...data, face: card(face), changed: face !== initial } : null;
	}
	/**
	 * 跟随本体 judge 的亮牌和定案两步，分别留出读牌时间，期间照常接受改判。
	 * @param {GameEvent} e 判定事件
	 * @param {{ state: "begin" | "end" }} stage 当前步骤的执行时机
	 */
	function judgeStep(e, { state: stage }) {
		if (done || !seat(e.player)) return;
		if (stage === "end") {
			if ((e.finished || e.step === 1) && judgments.delete(e)) send({ type: "sync", ...state() });
			return;
		}
		if (e.step === 0) {
			// 首步同步翻牌后才进入本体的 delay，不能在翻牌前读取牌堆顶。
			queueMicrotask(() => {
				if (done || !e.dialog || !e.player.judging[0]) return;
				judgments.set(e, { id: e.videoId, from: seat(e.player), title: plain(e.judgestr), initial: e.player.judging[0] });
				send({ type: "sync", ...state() });
				_status.pauseManager.setDelay(waitForDisplay(1400));
			});
			return;
		}
		const data = judgments.get(e);
		if (!data || e.step !== 1) return;
		// judge2 是本体决定「生效 / 失效」动画的回调。乐、兵、闪电的生效方向与 bool 相反。
		// 仅在本次事件上转发一次，保留原返回值，不重复执行技能判定。
		const judge2 = e.judge2;
		e.judge2 = function (result) {
			e.judge2 = judge2;
			const effect = typeof judge2 === "function" ? judge2.call(this, result) : undefined;
			data.finished = true;
			if (typeof effect === "boolean") data.success = effect;
			log("judge", e.player, null, data.title + " · " + tr(result.card));
			Object.assign(pending.at(-1), { faces: [card(result.card)], success: data.success });
			send({ type: "sync", ...state() });
			_status.pauseManager.setDelay(waitForDisplay(1200));
			return effect;
		};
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
		directions.delete(event);
		comparisons.set(event, next);
		pending.push({ kind: "compare", round: game.roundNumber || 0, ...next });
	}
	function compareStep(e, { state: stage }) {
		if (stage !== "end") return;
		// 本体第一步验证拼点条件，下一步才询问手牌。此时仅公布双方，不读取待选的牌。
		if (e.step === 0 && !e.finished && !e.result?.cancelled && seat(e.player)) {
			const targets = (e.targets || [e.target]).map(seat).filter(Boolean);
			if (!targets.length && !e.compareWithCardPile) return;
			const parent = e.getParent();
			const skill = lib.skill[parent.name] && lib.translate[parent.name] ? tr(parent.name) : "";
			// 拼点接替原技能的指向，亮牌后不能再画回第一段（如密诏交牌）的线。
			if (skill) {
				directions.delete(parent);
				const owner = parent.getParent();
				if (announcedSkills.get(owner)?.skill === parent.name) directions.delete(owner);
			}
			const entry = { kind: "duelStart", from: seat(e.player), to: targets[0] || 0, targets, text: skill, by: skill ? seat(parent.player) : 0, round: game.roundNumber || 0 };
			setDirection(e, entry);
			pending.push(entry);
			send({ type: "sync", ...state() });
			_status.pauseManager.setDelay(waitForDisplay(950));
			return;
		}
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
		if (stage !== (["link", "turnOver", "changeHp", "showCards", "draw", "gain", "moveCard"].includes(kind) ? "end" : "begin")) return;
		if (kind === "moveCard") {
			// 设变可跳过选牌步骤。结算后只记录公开装备的实际去向，不从点击顺序推断。
			const { card: moved, position, targets } = e.result || {};
			if (e.getParent()?.name !== "shebian" || position !== "e" || !moved || targets?.length !== 2 || !targets[1].getCards("e").includes(moved)) return;
			seen.add(e);
			const item = tr(moved.name);
			log("skillChoice", e.player, targets[1], "设变 · " + item + "从" + seat(targets[0]) + "号移至" + seat(targets[1]) + "号");
			Object.assign(pending.at(-1), { viaSkill: "shebian", origin: seat(targets[0]), item });
			return;
		}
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
				// 无来源的雷伤和铁索传导均不计入受伤者的输出。明确有来源的自伤仍保留。
				const source = cause.source || (cause.name === "recover" ? e.player : null);
				const lightning = !source && cause.nature === "thunder" && (cause.card?.name === "shandian" || cause.getParent("shandian", true));
				log(cause.name, source, e.player, lightning ? "闪电" : "", cause.num);
				if (cause.name === "recover") {
					const group = cause.getParent()?.name === "taoyuan" || cause.card?.name === "taoyuan";
					pending.at(-1).recovery = group ? "group" : e.originalHp <= 0 && e.player.hp > 0 ? "rescue" : "heal";
					if (cause.getParent()?.name === "xingshuai") {
						pending.at(-1).viaSkill = "xingshuai";
						pending.at(-1).beforeHp = e.originalHp;
					}
				}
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
		} else if (kind === "gain") {
			log("give", e.source, e.player, "", e.cards.length);
			Object.assign(pending.at(-1), transferReason(e));
		} else if (kind === "useCard" || kind === "respond") {
			log(kind, e.player, kind === "useCard" ? e.targets?.[0] : null, tr(e.card));
			if (e.card?.name) pending.at(-1).played = card(e.card);
			// 鬼才等打出的牌会成为新的判定牌，由判定区展示一次。
			if (kind === "respond" && e.highlight && judgments.has(e.getParent("judge"))) pending.at(-1).rejudge = true;
			if (kind === "useCard" && e.targets?.length) pending.at(-1).targets = e.targets.map(seat).filter(Boolean);
			if (kind === "useCard" && e.card?.name) {
				const play = pending.at(-1);
				if (["shunshou", "guohe"].includes(e.card.name) && e.targets?.length === 1 && e.targets[0].getCards("j").some(c => ["lebu", "bingliang"].includes(c.viewAs || c.name))) play.mayClear = true;
				play.playId = ++playId;
				plays.set(e, play);
				// 借刀杀人的第二个目标在本体 useCard 创建时已从 targets 拆出。
				if (e.addedTargets?.length) {
					play.addedTargets = e.addedTargets.map(seat);
					setDirection(e, play);
				}
			}
		} else if (kind === "useSkill" || kind === "logSkillBegin") {
			const info = lib.skill[e.skill];
			if (!info || !lib.translate[e.skill]) return;
			// 主动技由 useSkill 直接输出动画，触发技和主动调用 logSkill 的技能另有事件。
			if (kind === "useSkill" && (info.direct || info.log === false)) return;
			if (kind === "logSkillBegin" && e.log_event?.name === "useSkill" && e.log_event.skill === e.skill && !info.direct && info.log !== false) return;
			// 发动日志早于技能结算，觉醒统一在状态变化后记录，避免战报重复计数。
			if (!info.juexingji) {
				const owner = e.log_event || e;
				const targets = e.targets?.length ? e.targets : e.target ? [e.target] : [];
				log("useSkill", e.player, targets[0], tr(e.skill));
				const entry = pending.at(-1);
				entry.targets = targets.map(seat).filter(Boolean);
				announcedSkills.set(owner, { skill: e.skill, from: entry.from, targets: entry.targets });
				if (entry.targets.some(n => n !== entry.from)) setDirection(owner, entry);
			}
		} else if ((kind === "showCards" || kind === "discard") && e.cards?.length && !e.blank && e.visible !== false) {
			const visible = e.cards.filter(c => !e.hiddencards?.includes(c) && !e.hiddenCards?.includes(c));
			if (!visible.length) return;
			log(kind, e.player, null, visible.map(tr).join("、"));
			const entry = pending.at(-1);
			entry.faces = visible.map(card);
			if (kind === "showCards" && e.closeDialog === false && e.dialog && ui.dialogs.includes(e.dialog)) {
				entry.held = true;
				shownDialogs.set(
					e.dialog,
					entry.faces.map(played => ({ playId: ++playId, kind, from: entry.from, played }))
				);
				// 火攻由出牌者决定是否继续。原生人机立即放弃时也要留出看牌时间。
				const actor = e.getParent()?.player;
				if (native && automated.has(seat(actor))) paceAction("showCards", actor);
				else if (!busy) send({ type: "sync", ...state() });
				return;
			}
			if (kind === "showCards") return;
		} else if (kind === "phase") log(kind, e.player);
		else return;
		if (native && automated.has(seat(e.player))) paceAction(kind, e.player);
	}
	// 房间管重连和座位。原生 Client 只在隔离页内接触引擎对象，不能把 exec、父事件或技能快照转发给浏览器。
	const sessions = new Map();
	const selectionEvents = new Set(["chooseToUse", "chooseToRespond", "chooseCard", "chooseTarget", "chooseCardTarget", "chooseToDiscard", "chooseToGive", "chooseButton", "choosePlayerCard", "gainPlayerCard", "discardPlayerCard"]);
	let direct, checked, previousNotMe;
	function connectSeats() {
		if (!humans.length) return;
		lib.node ??= {};
		lib.configOL = { mode, number: seats.length, choose_timeout: 86400 };
		game.onlineroom = true;
		game.createServer();
		lib.hooks.checkEnd.push((event, result) => {
			if (event === direct) checked = result;
		});
		for (const p of seats) {
			if (!p.playerid) p.getId();
			lib.playerOL[p.playerid] = p;
			if (!humans.includes(seat(p))) continue;
			const client = new lib.element.Client(
				{
					wsid: p.playerid,
					send(wire) {
						const [method, data, name] = JSON.parse(wire);
						if (method === "exec" && direct?.player === p && direct.name === name) {
							// 只接收本机 GameEvent.send 产生的请求，选择内容从原事件读取。
							const event = direct;
							// send 先写入连接再注册 player.wait()，必须等本次调用完成。
							queueMicrotask(() => answerDirect(event, client).catch(reportError));
						} else if (method === "paidaziChoice") {
							deliver(p, client, JSON.parse(data));
						}
					},
					close() {
						client.closed = true;
					},
				},
				true
			);
			client.inited = true;
			lib.wsOL[client.id] = client;
			sessions.set(p, client);
		}
	}
	function reportError(error) {
		// 让房主看到具体错误，避免界面永久停在“正在操作”。
		window.reportError(error);
	}
	/** 原生 event.send / sendAsync 等待完整结果，卡牌、目标和技能对象只由房主重建。 */
	async function answerDirect(event, client) {
		if (event !== direct) return;
		const { player, name, controls, choiceList } = event;
		if (selectionEvents.has(name)) {
			await selectOnline(event, client);
			return;
		}
		const bolan = name === "chooseControl" && event.prompt?.startsWith?.("博览：") && Array.isArray(choiceList);
		const moves =
			name === "chooseBool"
				? [
						{ kind: "ok", label: "确定" },
						{ kind: "cancel", label: "取消" },
					]
				: controls.map((key, i) => {
						const move = { kind: "control", key, label: plain(choiceList?.[i]) || tr(key) };
						// 博览也能替别人选技能。沿用本次询问里按获得者生成的说明，保留超过操作标题上限的部分。
						if (bolan && choiceList[i]) move.info = { skillName: tr(key), description: plainText(choiceList[i]).replace(/^【[^】]+】\s*/, "") };
						return move;
					});
		const prompt = [event.prompt, event.prompt2]
			.filter(x => typeof x === "string")
			.map(plain)
			.join("　");
		const offer = { prompt, moves };
		if (!native && mode === "identity" && !automated.has(seat(player))) skillCost(event, offer);
		const index = await send({ type: "ask", ...state(), seat: seat(player), event: name, online: name, ...offer });
		if (done || event !== direct) return;
		const result = !moves[index] ? "ai" : name === "chooseBool" ? { bool: index === 0 } : { control: controls[index], index };
		lib.message.server.result.call(client, result);
	}
	/** 保留整个选择事件的联机等待。每一步调用本体过滤器，直到确认、取消或交回原生 AI。 */
	async function selectOnline(event, client) {
		const p = event.player;
		if (!steps.has(event)) steps.set(event, ++stamp);
		checked = null;
		game.check(event);
		while (!done && direct === event && get.event() === event && _status.paused) {
			const previous = event.result;
			const { list, run, skip } = legal(event, p);
			if (skip) {
				skip();
				lib.message.server.result.call(client, event.result);
				return;
			}
			if (checked?.ok && checked.auto && (checked.autoConfirm || get.info(event.skill)?.direct)) {
				ui.click.ok();
				lib.message.server.result.call(client, event.result);
				return;
			}
			if (!list.length) throw Error(event.name + " 未产生合法的联机选项");
			const index = await send({ type: "ask", ...state(), seat: seat(p), online: event.name, ...offerFor(event, list) });
			if (done || direct !== event || get.event() !== event || !_status.paused) return;
			if (index === -1) {
				if (event.skill && !event.norestore) ui.click.cancel();
				game.uncheck();
				lib.message.server.result.call(client, "ai");
				return;
			}
			const now = legal(event, p);
			if (!run[index] || JSON.stringify(now.list[index]) !== JSON.stringify(list[index])) continue;
			now.run[index]();
			// resume 要等微任务才清除暂停标志。确定与取消已同步写入结果，不可再次点选。
			if (event.result !== previous || !_status.paused) {
				lib.message.server.result.call(client, event.result);
				return;
			}
		}
	}
	// 选将可并行。复杂技能每一步由原引擎校验，只有相应座位能够完成自己的等待。
	const pendingChoices = new Map();
	async function deliver(p, client, data) {
		const request = pendingChoices.get(p);
		if (!request) return;
		try {
			const index = await send({ type: "ask", ...request.frame, ...data, online: "paidaziChoice" });
			const event = get.event();
			// 中间点选不是整个技能的结算结果，保留原事件正在处理的 result。
			const { result, resultOL } = event;
			lib.message.server.result.call(client, { index });
			event.result = result;
			event.resultOL = resultOL;
		} catch (err) {
			request.reject(err);
		} finally {
			pendingChoices.delete(p);
		}
	}
	function requestChoice(p, offer) {
		const frame = { ...state(), seat: seat(p) };
		const client = sessions.get(p);
		if (!client) return send({ type: "ask", ...frame, ...offer });
		return new Promise((resolve, reject) => {
			pendingChoices.set(p, { frame, reject });
			p.wait(reply => {
				resolve(reply.index);
				return false;
			});
			// 带 name、suit 的选牌信息会被本体编码成虚拟牌，丢掉所在区域和位置。
			client.send("paidaziChoice", JSON.stringify(offer));
		});
	}
	async function draft() {
		seats.push(...game.players);
		if (seats.length !== format.size) throw Error(format.name + "的引擎座位不匹配，实际 " + seats.length);
		lib.init.onfree();
		connectSeats();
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
		const fixed = p => lock?.hero && lock.seat === seat(p);
		const groups = ["wei", "shu", "wu", "qun"];
		const candidate = id => ({ kind: "hero", key: id, label: title(id), info: lib.character[id].skills.map(skill => skillText(skill)).join(" / "), profile: profile(id) });
		const ask = async (p, group) => {
			const options = fixed(p) ? [lock.hero] : group.flatMap(choices);
			if (!options.length) throw Error("当前将池中可选武将不足");
			if (automated.has(seat(p))) {
				await waitForDisplay(800);
				const id = fixed(p) ? lock.hero : options.randomGet();
				return { p, id, faction: lib.character[id].group === "shen" ? groups.randomGet() : null };
			}
			const moves = options.map(candidate);
			const index = await requestChoice(p, { event: "chooseCharacter", prompt: "请选择武将", moves });
			const id = options[index] || options[0];
			let faction;
			if (lib.character[id].group === "shen") {
				const lord = mode === "identity" && game.zhu !== p ? game.zhu : null;
				const at = await requestChoice(p, {
					event: "chooseControl",
					prompt: "为" + title(id) + "选择势力",
					skill: (lord?.name && lord.name !== "unknown" ? "主公" + title(lord.name) + "属" + groupName(lord.group) + "。" : "") + (mode === "identity" ? "势力影响主公技，不改变身份。" : "涉及势力的技能按所选势力结算，敌友关系不变。"),
					moves: groups.map(k => ({ kind: "control", key: k, label: groupName(k) })),
				});
				faction = groups[at] || "shu";
			}
			return { p, id, faction };
		};
		const revealPicks = async picks => {
			for (const { p, id } of picks) {
				unused.remove(family(id));
				p.init(id);
				if (p === game.zhu && (mode === "identity" || (mode === "doudizhu" && !p.isInitFilter("noZhuHp")))) {
					p.maxHp++;
					p.hp++;
					p.update();
				}
			}
			// 同批暗选全部完成后才亮将，等势力变更结算完再同步给其他座位。
			for (const { p, faction } of picks) if (faction) await p.changeGroup(faction, false, "nobroadcast");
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
					const index = await requestChoice(p, { event: "bid", prompt: "是否叫地主？", preview, moves });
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
			await revealPicks(picks);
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
		const ordinary = shuffled.filter(id => !reserved.has(id));
		let lordGroup;
		if (mustPickLordOnly) lordGroup = shuffled.filter(id => only.includes(id));
		else if (!contest && draftCounts[0] != null) {
			// 自定数量是总数，优先各势力常备主，普通将不够时用其余常备主补足。
			const remainingLords = lords.filter(id => !first.includes(id));
			lordGroup = first.concat(ordinary, remainingLords).slice(0, draftCounts[0]);
		} else lordGroup = first.concat(ordinary.slice(0, contest ? 10 - first.length : 3));
		await revealPicks([await ask(game.zhu, lordGroup)]);
		const others = seats.slice(1);
		const contestCounts = { fan: 7, zhong: 8, nei: 9 };
		const quotas = others.map((p, i) => (contest ? contestCounts[p.identity] : (draftCounts[i + 1] ?? 5)));
		const hands = others.map(() => []);
		const poolLeft = unused.filter(id => !only.includes(id)).randomSort();
		for (let round = 0; round < Math.max(...quotas) && poolLeft.length; round++) {
			for (const [i, p] of others.entries()) {
				if (poolLeft.length && !fixed(p) && round < quotas[i]) hands[i].push(poolLeft.pop());
			}
		}
		const picked = await Promise.all(others.map((p, i) => ask(p, hands[i])));
		await revealPicks(picked);
		_status.characterlist = unused.flatMap(choices);
		log("start", game.zhu);
		await send({ type: "sync", ...state() });
	}
	const visible = node => node?.isConnected && !node.classList.contains("hidden") && !node.classList.contains("removing") && !node.classList.contains("disabled") && node.style.display !== "none";
	// 隔离各座位的“不无懈”。本机原生按钮只有一份，直接点击会连带跳过其他真人。
	const passed = new WeakMap();
	function legal(e, p) {
		const online = e === direct;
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
			add({ kind, key, label, selected, info }, () => {
				if (!online) return node.click();
				if (kind === "button") {
					// 本体 click.button 只处理本机玩家。联机回包已核验过按钮序号，保留拼点和五谷的真实 link。
					if (selected) {
						ui.selected.buttons.remove(node);
						node.classList.remove("selected");
						if (e.complexSelect) game.uncheck();
					} else {
						ui.selected.buttons.add(node);
						node.classList.add("selected");
					}
					e.custom.add.button?.();
					game.check(e);
					return;
				}
				// 非本机座位的手牌不在窗口内。显式完成原生点击收尾，避免下一张牌被防连点吞掉。
				ui.click[kind].call(node);
				ui.click.window();
			});
		};
		for (const zone of ["h", "e", "s"]) for (const [index, c] of p.getCards(zone).entries()) choice(c, "card", c.name, tr(c), { ...card(c), zone, index });
		for (const t of seats) choice(t, "target", seat(t), seat(t) + "号 " + title(t.name));
		const dialog = e.dialog?.buttons ? e.dialog : online ? null : ui.dialog;
		for (const [i, b] of (dialog?.buttons || []).entries()) {
			if ((!online && !visible(b)) || b.classList.contains("noclick")) continue;
			const hidden = b.matches(".infohidden,.blank,.blankButton,.cardback") || b.querySelector(".infohidden,.cardback");
			// 别人的暗牌即使在 DOM 中持有真实 link，也只能透出显示内容和序号。
			const label = hidden ? "暗牌 " + (i + 1) : plain(b.innerText) || (typeof b.link === "string" ? tr(b.link) : "") || "选项 " + (i + 1);
			const face = !hidden && b.matches(".card") && get.itemtype(b.link) === "card" && label.includes(tr(b.link.name)) && /[♠♣♥♦]/.test(label);
			const harvestIndex = dialog === harvest?.dialog ? harvest.cards.indexOf(b.link) : -1;
			choice(b, "button", i, label, harvestIndex >= 0 ? { ...card(b.link), harvestIndex } : face ? card(b.link) : undefined);
		}
		if (online) {
			for (const panel of [ui.skills, ui.skills2, ui.skills3]) {
				for (const key of panel?.skills || []) add({ kind: "skill", key, label: tr(key), info: skillText(key) }, () => ui.click.skill(key));
			}
			if (checked?.ok) add({ kind: "ok", key: "ok", label: "确定" }, () => ui.click.ok());
			if (!e.forced && (e.type !== "phase" || e.skill) && get.noSelected()) add({ kind: "cancel", key: "cancel", label: "取消" }, () => ui.click.cancel());
			if (e.type === "phase")
				add({ kind: "end", key: "结束回合", label: "结束回合" }, () => {
					if (e.skill) ui.click.cancel();
					ui.click.cancel();
				});
		}
		for (const c of online ? [] : ui.controls) {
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
	/**
	 * 只预估常规回合的下一次摸牌。判定可能先耗牌，翻面会跳过回合，不查询牌堆或插入的事件队列。
	 * @returns {{seat: number, judges: string[]} | undefined}
	 */
	function drawForecast() {
		const turn = _status.currentPhase;
		if (!seat(turn)) return;
		const beforeDraw = ["准备", "判定"].includes(phase);
		let next = beforeDraw ? turn : turn.next;
		for (let i = 0; next && i < seats.length; i++, next = next.next) {
			if (!seat(next) || !next.isIn() || (next !== turn && next.isTurnedOver())) continue;
			return { seat: seat(next), judges: next.getCards("j").map(c => c.viewAs || c.name) };
		}
	}
	/**
	 * 按询问所属事件区分用牌、拼点、换牌和赠牌。拼点对手只能看到公开的救援语境，
	 * 不能拿到发起者尚未结算的用牌目标、拼点选牌或其他座位的身份。
	 * @param {GameEvent} e 当前选择事件
	 * @param {string} prompt 本座位的提示
	 * @returns {object | undefined}
	 */
	function compareIntent(e, prompt) {
		const replace = e.name === "chooseCard" && /^涯角.*替换/.test(prompt);
		const stack = e.name === "chooseCard" && /^涯角.*(放回牌堆顶|点选最上方)/.test(prompt);
		const pair = e.name === "chooseCard" && /^请选择拼点牌/.test(prompt);
		const target = e.name === "chooseTarget" && /^龙胆/.test(prompt);
		if (!replace && !pair && !target && !stack) return;
		if (stack) return { stage: "stack", draw: drawForecast() };
		const duel = pair || replace ? e.getParent("chooseToCompare", true) : null;
		const parent = duel ? duel.getParent() : e.getParent();
		const dragon = parent?.name === "pre_bert_longdan_backup";
		if (!duel && !dragon) return;
		const stage = pair ? "compare" : replace ? "replace" : prompt.includes("交给谁") ? "gift" : "opponent";
		const actor = duel?.player || parent.player;
		const intent = { stage, actor: seat(actor), opponent: seat(duel?.target), small: !!duel?.small };
		if (parent?.name === "quhu") intent.skill = "quhu";
		if (dragon) {
			intent.skill = "bert_longdan";
			const use = parent.getParent();
			if (use?.type === "dying") intent.rescue = seat(use.dying);
			if (actor === e.player) {
				intent.card = parent.result?.card?.name;
				intent.aim = seat(parent.result?.targets?.[0]);
			}
		}
		return intent;
	}
	// 点选实体牌后可用牌列表会变成撤销按钮。同一询问才沿用本次选牌前的合法范围。
	const openings = new WeakMap();
	/**
	 * 火攻要在用牌后另弃一张手牌。只比较本人能弃的花色与本人已知的牌，
	 * 暗牌不计入确定能匹配的花色，也不把转化材料本身当作第二张牌。
	 * @param {Player} player 用牌者
	 * @param {object[]} materials 可用的材料选项
	 * @returns {object[]} 各材料剩余的可弃花色与已知无法匹配的目标
	 */
	function firePayments(player, materials) {
		const cards = player.getCards("h").filter(c => lib.filter.cardDiscardable(c, player, "huogong"));
		const others = seats.filter(t => t !== player && t.isIn());
		return materials.map(({ card, label }) => {
			const suits = new Set(cards.filter(c => c !== card).map(c => get.suit(c, player)));
			const mismatch = others.filter(t => t.getKnownCards(player).some(c => !suits.has(get.suit(c)))).map(seat);
			return { label, suits: suits.size, mismatch };
		});
	}
	/**
	 * 区分技能发起者、付费者和实际受益者。笔伐在下一回合才反向索牌，
	 * 兴学只预测公开的摸牌顺序，不查询牌堆、他人手牌或未公开的身份。
	 * @param {GameEvent} e 当前选择事件
	 * @param {object} offer 本座位的可见操作
	 */
	function describeExchange(e, offer) {
		const player = e.player;
		const parent = e.getParent();
		// 夷灭的默认确认由 trigger 发起，此时技能本身的 content 尚未入栈。
		const skill = parent?.name === "trigger" && parent.skill === "yimie" ? parent.skill : parent?.name?.replace(/_cost$/, "");
		const actor = seat(player);
		let data;
		if ((skill === "yimie" || skill === "jsrglonglin") && e.name === "chooseBool") {
			const damage = e.getTrigger?.();
			const target = skill === "yimie" ? damage?.player : parent.player;
			if (!seat(target) || target === player || (skill === "yimie" && damage?.name !== "damage")) return;
			// 镇胆只计本轮已经结束且未跳过的回合，不能用座号代替，也不预测未公开的桃。
			let refill = 0;
			const history = _status.globalHistory;
			if (target.hasSkill("jsrgzhendan") && !target.isTempBanned("jsrgzhendan") && !history.at(-1)?.isRound) {
				for (let i = history.length - 2; i >= 0 && refill < 5; i--) {
					if (seats.some(p => p.actionHistory[i]?.isMe && !p.actionHistory[i].isSkipped)) refill++;
					if (history[i].isRound) break;
				}
			}
			if (skill === "yimie") {
				const knownSave = target.getKnownCards(player).some(c => ["tao", "jiu"].includes(get.name(c, target)));
				data = { kind: "amplify", target: seat(target), damage: damage.num, refund: target.hp - damage.num, cost: 1, debt: player.storage.tairan2 || 0, refill, knownSave };
			} else {
				const dragon = player.hasSkill("relonghun") || player.hasSkill("xinlonghun");
				const responses = player.countCards("hs", c => get.name(c, player) === "sha" || (dragon && get.suit(c, player) === "diamond"));
				data = { kind: "challenge", target: seat(target), responses, refill };
			}
		} else if (skill === "clanjiejian" && e.name === "chooseTarget") {
			const card = e.getTrigger?.()?.card;
			data = { kind: "shareDraw", draw: card ? get.cardNameLength(card) : 1 };
		} else if (skill === "gongxin" && e.name === "chooseToMove_new") {
			data = { kind: "inspect", target: seat(parent.target) };
		} else if (skill === "jsrgjishan" && e.name === "chooseBool") {
			const damage = e.getTrigger?.();
			if (damage?.name !== "damage" || !seat(damage.player)) return;
			const spent = game.getAllGlobalHistory("changeHp", ev => ev.player === player && ev.num < 0 && ev.getParent()?.name === "loseHp" && ev.getParent(2)?.name === skill).reduce((sum, ev) => sum - ev.num, 0);
			data = { kind: "prevent", source: seat(damage.source), target: seat(damage.player), damage: damage.num, hp: 1, spent, left: player.hp - 1 };
		} else if (skill === "bifa" && e.name === "chooseCardTarget") {
			const available = seats.filter(t => t !== player && t.isIn() && !t.getExpansions("bifa2").length).map(seat);
			data = { kind: "demand", receiver: actor, refusalHp: 1, available };
		} else if (skill === "bifa2" && e.name === "chooseCard") {
			data = { kind: "repay", receiver: seat(player.storage.bifa2?.[1]), refusalHp: 1 };
		} else if (skill === "rexingxue" && ["chooseTarget", "chooseCard"].includes(e.name)) {
			data = { kind: e.name === "chooseTarget" ? "study" : "stack", draw: drawForecast() };
		} else if (e.name === "chooseTarget" && ["xiangshu", "jsrgjishan", "oljiezi"].includes(skill)) {
			data = { kind: skill === "oljiezi" ? "supply" : "heal" };
			if (skill === "oljiezi") data.extraDraw = seats.filter(t => t.isIn() && !t.hasMark("oljiezi") && t.isMinHandcard()).map(seat);
		} else if (skill === "tao_yusui" && e.name === "chooseTarget") {
			data = { kind: "strike", drawOnCancel: 4 };
		} else if (e.name === "chooseButton" && offer.prompt === "武圣 · 阴") {
			const materials = player.getCards("hes").filter(c => get.color(c, player) === "black");
			const targets = name => game.filterPlayer(t => t !== player && player.canUse({ name, isCard: true }, t, null, parent)).map(seat);
			data = {
				kind: "convert",
				fire: firePayments(
					player,
					materials.map(card => ({ card, label: tr(card) }))
				),
				fireTargets: targets("huogong"),
				duelTargets: targets("juedou"),
				responses: player.countCards("h", "sha"),
			};
		} else if (e.type === "phase" && e.name === "chooseToUse" && (e.skill === "songci" || offer.moves.some(m => m.kind === "skill" && m.key === "songci"))) {
			data = { kind: "verse", available: seats.filter(t => t.isIn() && !player.getStorage("songci").includes(t)).map(seat) };
		}
		if (data) (offer.previewPlan ??= {}).exchange = { actor, skill: data.kind === "verse" ? "songci" : skill, ...data };
	}
	/**
	 * 只传本次询问已公开的收件人和生效对象。粮营的提示文字每份都一样，
	 * 是否还欠一份要看事件的 forced。舍宴则要逐个核对原目标名单。
	 * @param {GameEvent} e 当前询问
	 * @param {object} offer 当前座位可见的操作
	 */
	function describeTactics(e, offer) {
		const parent = e.getParent();
		const actor = seat(e.player);
		const single = v => v === 1 || (Array.isArray(v) && v[0] === 1 && v[1] === 1);
		let data;
		if (e.name === "chooseControl" && parent?.name === "reliangying") {
			data = { kind: "portions" };
		} else if (e.name === "chooseCardTarget" && single(e.selectCard) && single(e.selectTarget) && (parent?.name === "reliangying" || /(?:将.+交给|分配给|分给).*(?:其他|另一名)角色/.test(offer.prompt))) {
			const grain = parent?.name === "reliangying";
			const done = grain && Array.isArray(e.list) ? e.list.map(pair => seat(pair[0])).filter(Boolean) : [];
			data = { kind: "share", grain, done, forced: !!e.forced };
		} else if (e.name === "chooseToRespond" && e.jijiang && e.source) {
			const trigger = e.getTrigger?.();
			const attack = trigger?.name === "useCard";
			data = { kind: "call", lord: seat(e.source), attack, targets: attack ? (trigger.targets || []).map(seat) : [] };
		} else if (e.name === "chooseBool" && parent?.name === "rejijiang3_cost") {
			data = { kind: "call", lord: seat(parent.player), draw: true };
		} else if (e.name === "chooseTarget" && parent?.name === "sheyan_cost") {
			const trigger = e.getTrigger?.();
			if (trigger?.card && Array.isArray(e.targets)) data = { kind: "banquet", card: trigger.card.name, source: seat(trigger.player), original: e.targets.map(seat) };
		} else if (e.name === "chooseButton" && (parent?.name === "wugu" || offer.prompt === "五谷丰登")) {
			data = { kind: "harvest" };
		} else if (e.name === "chooseToDiscard" && parent?.name === "phaseDiscard") {
			data = { kind: "defend" };
		} else if ((e.name === "chooseToUse" && e.type === "phase") || (e.name === "chooseTarget" && /绝策|极奢|涯角/.test(offer.prompt))) {
			const damage = seats.map(t => t.getAllHistory("sourceDamage", ev => ev.player !== t).reduce((sum, ev) => sum + ev.num, 0));
			data = { kind: "balance", compareAfterDraw: e.skill === "paiyi_backup", damage };
		}
		if (data) (offer.previewPlan ??= {}).tactics = { actor, ...data };
	}
	/**
	 * 预览虚拟牌的可用对象、判定风险与本座已知的信息，不修改结算。
	 * @param {GameEvent} e 当前选择
	 * @param {object} offer 当前座位的可见菜单
	 */
	function describeSequence(e, offer) {
		const p = e.player;
		const parent = e.getParent();
		const play = e.name === "chooseToUse" && e.type === "phase";
		const available = key => play && (e.skill === key || (!e.skill && offer.moves.some(m => m.kind === "skill" && m.key === key)));
		const data = {};
		if (e.name === "chooseBool" && /^进趋：/.test(offer.prompt)) {
			const before = p.countCards("h");
			const limit = p.getHistory("custom", evt => evt.qizhi === true).length;
			data.jinqu = { before, limit, keep: Math.min(before + 2, limit), discard: Math.max(0, before + 2 - limit) };
			offer.prompt = "进趋：本回合发动奇制" + limit + "次，现有" + before + "张手牌。是否摸两张，随后只保留至多" + limit + "张？";
		}
		if (e.name === "chooseBool" && parent?.name === "xingshuai" && seat(e.target)) {
			data.xingshuai = { recipient: seat(e.target), recover: 1, damage: 1, after: p.hp - Math.max(0, 1 - (p.hujia || 0)) };
			offer.prompt = "兴衰：" + offer.prompt + "此次濒死结算后，你将受到1点伤害。";
		}
		if (available("mingjian")) data.mingjian = { active: e.skill === "mingjian", give: p.countCards("h"), extraSha: 1, extraLimit: 1 };
		if (parent?.name === "moveCard" && parent.getParent()?.name === "shebian" && ["chooseTarget", "chooseButton"].includes(e.name)) {
			// 先确认有接收方能装备，再决定是否移动。只公开装备区和可到达座位。
			data.shebian = seats
				.filter(t => t.isIn())
				.flatMap(t =>
					t
						.getCards("e", c => parent.filter(c))
						.map(c => ({
							from: seat(t),
							card: tr(c),
							to: seats.filter(u => u !== t && u.isIn() && u.canEquip(c, parent.canReplace)).map(seat),
						}))
				);
			if (e.name === "chooseButton") data.movePair = [seat(e.targets0), seat(e.targets1)];
		}
		if (e.name === "discardPlayerCard" || e.name === "gainPlayerCard") {
			if (seat(e.target)) data.strip = { victim: seat(e.target), redraw: parent?.name === "qizhi", inRange: p.inRange(e.target) };
		}
		// 先确认可送达的人，再让模型选牌。选牌之后仍以引擎实际给出的目标为准。
		if (e.name === "chooseCardTarget" && /〖清俭〗/.test(offer.prompt)) {
			data.gift = { skill: "qingjian", recipients: seats.filter(t => t !== p && t.isIn()).map(seat), turn: seat(_status.currentPhase) };
		}
		if (e.name === "chooseBool" && /跳过摸牌阶段.*对自己造成1点伤害/.test(offer.prompt)) {
			data.selfHit = { skill: "shiming", after: p.hp - Math.max(0, 1 - (p.hujia || 0)), armor: p.hujia || 0, retaliation: p.hasSkill("reganglie") || p.hasSkill("ganglie") };
		}
		if (e.name === "chooseBool" && /〖刚烈〗/.test(offer.prompt)) {
			const hit = e.getTrigger?.() || e.getParent("damage", true);
			if (hit?.name === "damage") data.retaliation = { source: seat(hit.source), victim: seat(hit.player), amount: hit.num };
		}
		// 精策扣置后，即使预测成功也只变成“策”。只数公开的同势力角色，不查别人有无响应牌。
		const forecast = e.name === "chooseCard" && parent?.name === "tao_jingce_cost";
		if (forecast || (play && ["zhiheng", "rezhiheng", "lijian", "sanyao"].includes(e.skill))) {
			const lord = game.zhu;
			const calls = [];
			if (lord && lord !== p && lord.isIn()) {
				for (const [skill, group, response] of [
					["hujia", "wei", "闪"],
					["jijiang", "shu", "杀"],
				]) {
					if (p.group === group && (lord.hasZhuSkill(skill) || lord.hasZhuSkill("re" + skill))) {
						calls.push({ skill, response, eligible: seats.filter(t => t !== lord && t.isIn() && t.group === group).map(seat) });
					}
				}
			}
			if (forecast) data.forecast = { turn: seat(_status.currentPhase), returnsToHand: false, calls };
			else if (calls.length) data.calls = calls;
		}
		// 驱虎拼点胜利后，拼点对手是伤害来源，此时选择的才是受伤者。
		if (e.name === "chooseTarget" && parent?.name === "quhu" && e.source) data.tiger = { source: seat(e.source), stage: "damage" };
		if (available("quhu")) {
			data.tiger = { stage: "compare", victims: {} };
			for (const t of seats) {
				if (t.isIn() && t !== p && t.hp > p.hp && p.canCompare(t)) data.tiger.victims[seat(t)] = seats.filter(v => v !== t && v.isIn() && t.inRange(v)).map(seat);
			}
		}
		if (e.name === "chooseTarget" && parent?.name === "huaiyi") data.seize = { actor: seat(p), extraCostAfter: 1 };
		if (available("sanyao")) data.rumor = seats.filter(t => t.isIn() && t.isMaxHp()).map(seat);
		if (available("mingce") || available("lijian")) {
			const kind = e.skill || (available("mingce") ? "mingce" : "lijian");
			const first = ui.selected.targets[0];
			data.chain = { kind, first: seat(first), stage: kind === "mingce" ? (first ? "victim" : "recipient") : first ? "challenger" : "respondent" };
			if (!first && kind === "mingce") {
				// 不预判对方选出杀还是摸牌。只检查收牌人能否指定第二个目标。
				data.chain.reach = {};
				for (const t of seats) {
					if (t !== p && t.isIn()) data.chain.reach[seat(t)] = seats.filter(v => v !== t && v.isIn() && t.inRange(v)).map(seat);
				}
			}
		}
		if (e.name === "chooseControl" && parent?.name === "mingce" && e.target) data.chain = { kind: "mingce", stage: "use", victim: seat(e.target) };
		// 长标无距离限制，普通杀的可达范围不能拿来判断长标有没有目标。
		if (available("changbiao")) {
			const strike = new lib.element.VCard({ name: "sha", changbiao: true, isCard: true });
			data.spear = game.filterPlayer(t => p.canUse(strike, t, null, e)).map(seat);
		}
		if (available("daoshu")) data.steal = game.filterPlayer(t => lib.skill.daoshu.filterTarget(null, p, t)).map(seat);
		if (parent?.name === "daoshu" && parent.target && (e.name === "chooseControl" || e.name === "chooseCard")) {
			data.book = { target: seat(parent.target), stage: e.name === "chooseControl" ? "declare" : "return" };
			// 仅统计本座已经知道的花色，不用全局引擎偷看暗牌。
			if (data.book.stage === "declare")
				data.book.known = parent.target
					.getKnownCards(p)
					.map(c => get.suit(c, parent.target))
					.filter(s => lib.suit.includes(s));
		}
		if (e.name === "chooseTarget" && parent?.name === "oljianxuan" && Array.isArray(parent.list)) data.repeatAt = parent.list.slice();
		if (available("olluanji") || available("luanji")) {
			const volley = new lib.element.VCard({ name: "wanjian", isCard: true });
			data.volley = game.filterPlayer(t => p.canUse(volley, t, null, e)).map(seat);
		}
		if (e.name === "chooseBool" && (parent?.name === "clanqieyi_cost" || e.frequentSkill === "clanqieyi" || offer.prompt.includes("〖切议〗"))) {
			data.consider = p.getCards("hs").flatMap(c => {
				if (!lib.suit.includes(get.suit(c, p)) || !lib.filter.cardEnabled(c, p) || !lib.filter.cardUsable(c, p)) return [];
				const targets = game.filterPlayer(t => p.canUse(c, t, true)).map(seat);
				return targets.length ? [{ name: get.name(c, p), suit: get.suit(c, p), targets }] : [];
			});
		}
		const stack = e.name === "chooseCard" && parent?.name === "clanqieyi";
		const judge = e.name === "chooseControl" && parent?.name === "clanjianzhi";
		if (stack || judge || (play && p.hasSkill("clanqieyi_effect") && p.hasSkill("clanjianzhi"))) {
			data.tax = {
				step: stack ? "stack" : judge ? "judge" : "play",
				suits: [
					...new Set(
						p
							.getHistory("useCard")
							.map(evt => get.suit(evt.card))
							.filter(s => lib.suit.includes(s))
					),
				],
			};
			// 只记本回合亲手放回去的牌。摸牌、判定或再次移牌后不猜牌堆顶。
			const last = game.getGlobalHistory("everything").findLast(evt => ["lose", "cardsGotoPile", "cardsGotoOrdering", "judge", "draw", "washCard", "showCards", "gain"].includes(evt.name));
			if (last?.name === "lose" && last.player === p && last.getParent()?.name === "clanqieyi" && last.cards?.length === 1) data.tax.top = get.suit(last.cards[0], false);
		}
		if (Object.keys(data).length) (offer.previewPlan ??= {}).sequence = { actor: seat(p), ...data };
	}
	/**
	 * 只在当前询问有对应代价时提供结算信息。装备区的结姻牌必须能交付，
	 * 手牌则允许弃置。选中后的目标仍以本体此次给出的按钮为准。
	 * @param {GameEvent} e 当前选择
	 * @param {object} offer 当前座位的可见菜单
	 */
	function skillCost(e, offer) {
		describeSequence(e, offer);
		describeExchange(e, offer);
		describeTactics(e, offer);
		const p = e.player;
		const parent = e.getParent();
		const actor = seat(p);
		const need = Array.isArray(e.selectCard) ? e.selectCard[0] : e.selectCard;
		const prompt = offer.prompt;
		let cost;
		if (e.name === "chooseTarget" && parent?.name === "wulie") {
			// 点满后本体可直接确认。体力在提交时一次性扣除，不能等失去体力事件发生才检查上限。
			const selected = offer.moves.filter(m => m.kind === "target" && m.selected).length;
			cost = { kind: "wulie", perTarget: 1, selected, limit: p.hp, left: p.hp - selected, next: p.hp - selected - 1 };
		} else if (e.name === "chooseBool" && /^是否发动〖激昂〗.*失去1点体力并获得/.test(prompt)) {
			cost = { kind: "oljiang_gain", hp: 1, cards: (prompt.match(/【/g) || []).length };
		} else if (["chooseBool", "chooseToDiscard"].includes(e.name) && /^是否对.+发动〖胆守〗.*造成1点伤害/.test(prompt)) {
			// 结束阶段的伤害对象是回合角色。成为牌的目标时的免费摸牌没有这项代价。
			const target = e.getTrigger?.()?.player || _status.currentPhase;
			cost = { kind: "xindanshou", target: seat(target), need: e.name === "chooseBool" ? 0 : need };
		} else if (e.name === "chooseTarget" && /^是否发动〖平寇〗/.test(prompt)) {
			cost = { kind: "pingkou" };
		} else if (e.name === "chooseTarget" && prompt === "结营：请选择摸牌的目标") {
			cost = { kind: "jieying_draw" };
		} else if (e.name === "chooseTarget" && parent?.name === "new_liyu" && /^请选择一名角色，视为.*对其使用【决斗】/.test(prompt)) {
			cost = { kind: "new_liyu", source: seat(parent.player) };
		} else if (e.name === "chooseControl" && /^义绝：即将对.+造成伤害/.test(prompt)) {
			cost = { kind: "bert_yijue", hp: 1, target: seat(e.getTrigger?.()?.player) };
		} else if (e.name === "chooseControl" && prompt === "摸两张牌或回复1点体力") {
			cost = { kind: "drawRecover" };
		} else if (e.name === "chooseControl" && parent?.name === "rejieyin") {
			cost = { kind: "rejieyin", target: seat(parent.target), control: true };
		} else if (e.name === "chooseToDiscard" && parent?.name === "phaseDiscard" && Number.isInteger(need) && need > 0) {
			cost = { kind: "limit", need };
		} else if (e.name === "chooseToUse" && e.type === "phase") {
			const available = key => e.skill === key || (!e.skill && offer.moves.some(m => m.kind === "skill" && m.key === key));
			// 博览只有一位提供者时，点击借技就会直接扣血。原主自己的选技没有这笔费用。
			if (available("bolan_g")) {
				const providers = seats.filter(t => t !== p && t.isIn() && t.hasSkill("bolan")).map(seat);
				(offer.previewPlan ??= {}).borrow = { actor, skill: "bolan_g", active: e.skill === "bolan_g", hp: 1, left: p.hp - 1, providers };
			}
			const blood = ["kurou", "rekurou"].find(available);
			if (blood) cost = { kind: blood, hp: 1 };
			if (available("rejieyin")) {
				const males = seats.filter(t => t !== p && t.isIn() && t.hasSex("male"));
				const materials = p.getCards("he").map(c => {
					const zone = get.position(c);
					const receivers = get.type(c) === "equip" ? males.filter(t => t.canEquip(c)).map(seat) : [];
					return { label: tr(c), zone, receivers, targets: zone === "e" ? receivers : males.map(seat) };
				});
				cost = { kind: "rejieyin", materials };
			}
		}
		if (cost) {
			const preview = (offer.previewPlan ??= {});
			preview.cost = { actor, ...cost };
			preview.hits ??= seats.map(t => t.getHistory("damage").length);
		}
		// 只记录公开且仍然生效的防伤标记。烈按伤害次数消耗，大雾不防雷电。
		if (cost || e.type === "phase" || offer.previewPlan?.exchange?.kind === "strike" || offer.previewPlan?.tactics?.kind === "call" || offer.previewPlan?.intent?.stage === "forced") {
			const wards = [];
			for (const t of seats) {
				if (!t.isIn()) continue;
				const lie = t.hasSkill("wulie2") ? t.countMark("wulie2") : 0;
				const fog = t.hasSkill("dawu2") && t.getStorage("dawu2").some(owner => owner.isIn() && owner.hasSkill("dawu3"));
				if (lie || fog) wards.push({ seat: seat(t), lie, fog });
			}
			if (wards.length) (offer.previewPlan ??= {}).wards = wards;
		}
	}
	/**
	 * 给当前座位估算本回合的后续伤害和下回合前的空手风险。
	 * 只用公开装备、距离、翻面和已发生的伤害，不假设别人手里有杀或能看见暗牌。
	 * @param {GameEvent} e 本次选择
	 * @param {object} offer 只发给本次决策者的操作菜单
	 */
	function planAhead(e, offer) {
		const p = e.player;
		const parent = e.getParent();
		const play = e.name === "chooseToUse" && e.type === "phase";
		const burn = e.name === "chooseToDiscard" && parent?.name === "xinfencheng";
		const discard = e.name === "chooseToDiscard" && parent?.name === "phaseDiscard";
		const finish = e.name === "chooseTarget" && /^是否发动〖绝策〗/.test(offer.prompt);
		const intent = offer.previewPlan?.intent;
		if (!play && !burn && !discard && !finish && !["forced", "remove"].includes(intent?.stage)) return;
		const pre = (offer.previewPlan ??= {});
		const future = (pre.horizon = { actor: seat(p) });
		pre.hits ??= seats.map(t => t.getHistory("damage").length);
		if (play || discard || intent?.stage === "remove") {
			future.blades = seats.filter(t => t !== p && t.isIn() && !t.isTurnedOver() && t.getEquips(1).some(c => c.name === "guding") && t.inRange(p) && lib.filter.targetEnabled({ name: "sha", isCard: true }, t, p)).map(seat);
		}
		// 当前装备、次数和距离都按本体规则核对，只考虑移走一匹防御马即可够到的目标。
		if ((play && !e.skill && offer.moves.some(m => ["guohe", "shunshou"].includes(m.key))) || intent?.stage === "remove") {
			const targets = seats.filter(t => t !== p && t.isIn() && t.getEquips(3).length && get.distance(p, t) === p.getAttackRange() + 1);
			const attacks = p.getCards("h", c => get.name(c, p) === "sha");
			for (const t of targets) {
				const reach = attacks.filter(c => !p.canUse(c, t, null, true) && p.canUse(c, t, false, true));
				if (reach.length) (future.reachAfterHorse ??= {})[seat(t)] = reach.length;
			}
		}
		if (play) {
			if (p.hasSkill("jishe")) future.limit = p.getHandcardLimit();
			if (e.skill === "zhangba_skill" && ui.selected.cards.length === 2) future.spearColor = get.color(ui.selected.cards, p);
			if (e.skill === "gongxin" || offer.moves.some(m => m.kind === "skill" && m.key === "gongxin")) future.inspect = seats.filter(t => t !== p && t.isIn() && t.countCards("h")).map(seat);
			// 用于估算决斗的反伤风险。只统计自己手里仍未选作本次出牌材料的杀。
			if (pre.intent?.card === "juedou" || offer.moves.some(m => m.key === "juedou")) future.responses = p.countCards("h", c => get.name(c, p) === "sha" && !ui.selected.cards.includes(c));
			if (pre.intent?.card === "huogong" || pre.convert?.name === "huogong" || offer.moves.some(m => m.key === "huogong")) {
				const materials = offer.moves.filter(m => m.kind === "card" && (pre.convert?.name === "huogong" || m.key === "huogong")).map(m => ({ label: m.label, card: p.getCards(m.info.zone)[m.info.index] }));
				if (materials.length) future.fire = firePayments(p, materials);
			}
			if (p.hasSkill("qiangwu") || p.hasSkill("qiangwu3")) future.overflow = Math.max(0, p.countCards("h") - p.getHandcardLimit());
			future.wine = Number(p.storage.jiu) || 0;
			future.repeat = p.getEquips(1).some(c => c.name === "zhuge") || p.hasSkill("paoxiao");
			if (!e.skill && !offer.moves.some(m => m.selected)) {
				const attacks = offer.moves.flatMap(m => {
					if (m.kind !== "card" || !["sha", "juedou", "huogong"].includes(m.key) || !pre.aims?.[m.label]) return [];
					return [{ label: m.label, targets: pre.aims[m.label] }];
				});
				openings.set(e, attacks);
			}
			future.attacks = openings.get(e) || [];
			if (e.skill === "zhangba_skill" || offer.moves.some(m => m.kind === "skill" && m.key === "zhangba_skill")) {
				const strike = new lib.element.VCard({ name: "sha", isCard: true });
				future.spear = game.filterPlayer(t => p.canUse(strike, t, null, e)).map(seat);
			}
			if (pre.mieji) {
				future.follow = p.hasSkill("rejuece");
				future.draw = drawForecast();
			}
		}
		if (burn || discard) {
			// 焚城下一家的下限按实际弃牌数递增。区分主动放弃和必须执行的弃牌。
			const need = Array.isArray(e.selectCard) ? e.selectCard[0] : e.selectCard;
			if (Number.isInteger(need) && need > 0) {
				future.payment = { kind: burn ? "fire" : "limit", need, source: seat(parent.player), next: burn ? seat(p.next) : 0 };
			}
		}
		if (finish) future.follow = true;
	}
	function offerFor(e, list) {
		const caption = typeof e.prompt === "string" ? e.prompt : e.type === "phase" ? "出牌阶段" : e.dialog?.querySelector?.(".caption")?.innerText;
		const prompts = { chooseToDiscard: "请选择要弃置的牌", chooseToGive: "请选择要交出的牌", chooseCard: "请选择牌", chooseButton: "请选择一项", chooseToRespond: "请打出牌", chooseToUse: "请使用牌", chooseTarget: "请选择目标", chooseCardTarget: "请选择牌和目标" };
		let text = plain(caption) || prompts[e.name] || tr(e.name);
		if (!caption && ["chooseToDiscard", "chooseCard", "chooseToGive"].includes(e.name) && Array.isArray(e.selectCard)) {
			const [min, max] = e.selectCard;
			const count = min === max ? min : max === Infinity || max < 0 ? "至少" + min : min + "至" + max;
			text += "（已选" + list.filter(m => m.kind === "card" && m.selected).length + "张，需" + count + "张）";
		}
		const prompt = [text, typeof e.prompt2 === "string" ? plain(e.prompt2) : "", ...(Array.isArray(e.choiceList) ? e.choiceList.map(plain) : [])].filter(Boolean).join("　");
		// 单选可用客户端本体的选择框。复合技能必须按服务器每一步的过滤结果更新。
		let single;
		if (e === direct && !e.skill && !e.deadTarget && !e.includeOut && !list.some(m => m.selected)) {
			for (const kind of ["button", "target", "card"]) {
				if (!list.some(m => m.kind === kind) || !list.every(m => m.kind === kind || m.kind === "cancel")) continue;
				if (kind === "card" && list.some(m => m.kind === kind && !["h", "e"].includes(m.info.zone))) continue;
				const range = { button: e.selectButton, target: e.selectTarget, card: e.selectCard }[kind];
				if (Array.isArray(range) && range[0] === 1 && range[1] === 1) single = kind;
			}
		}
		const offer = { event: e.name, id: steps.get(e), phase: e.type === "phase", skill: tr(e.skill), prompt, moves: list, single };
		if (!native && mode === "identity" && e.player && !automated.has(seat(e.player))) {
			const p = e.player;
			// 仁德选完基本牌后必须指定目标。在仍可取消的这一步用本体的距离与次数规则预览。
			if (e.name === "chooseButton" && (e.getParent()?.name === "rerende" || (e.getParent()?.type === "phase" && /^龙胆/.test(prompt)))) {
				const attacks = {};
				for (const m of list) {
					if (m.kind !== "button") continue;
					const link = e.dialog?.buttons?.[m.key]?.link;
					if (!Array.isArray(link) || link[2] !== "sha") continue;
					const virtual = new lib.element.VCard({ name: link[2], nature: link[3], isCard: true });
					attacks[m.key] = game.filterPlayer(t => p.canUse(virtual, t, null, true)).map(seat);
				}
				offer.previewPlan = { skill: e.getParent()?.name === "rerende" ? "rerende" : "bert_longdan", attacks };
			} else if (e.type === "wuxie" && e.info_map) {
				// 反无懈的响应对象是上一张无懈，判断收益仍要回到原锦囊、本次结算座位和当前生效方向。
				const map = e.info_map;
				const root = map._source || map;
				if (root.target && !root.multitargets && root.card && (map.state === 1 || map.state === -1)) {
					offer.previewPlan = {
						counter: { card: root.card.viewAs || root.card.name, from: seat(root.player), to: seat(root.target), judge: !!root.isJudge, respondingTo: seat(map.player), state: map.state, delayed: root.target.getCards("j").map(c => c.viewAs || c.name) },
					};
				}
			} else if (e.type === "phase" && e.name === "chooseToUse") {
				offer.previewPlan = {
					damage: p.getHistory("sourceDamage").reduce((sum, ev) => sum + ev.num, 0),
					hits: seats.map(t => t.getHistory("damage").length),
				};
				// 转化后的伤害属性取决于虚拟牌，不能从用作代价的实体牌推断。
				const conversion = e.skill && lib.skill[e.skill]?.viewAs;
				const view = typeof conversion === "function" && ui.selected.cards.length && list.some(m => m.kind === "target") ? get.card() : conversion;
				if (view?.name) offer.previewPlan.convert = { name: view.name, nature: view.nature };
				const cost = list.find(m => m.kind === "card" && m.selected);
				const actual = !e.skill && cost && p.getCards(cost.info.zone)[cost.info.index];
				const name = view?.name || (actual && get.name(actual, p));
				if (name && list.some(m => m.kind === "target")) {
					offer.previewPlan.intent = { stage: "aim", actor: seat(p), card: name, skill: e.skill, nature: view?.nature || (actual ? get.nature(actual, p) : undefined) };
					if (name === "jiedao" && actual) {
						// 菜单会把已选项排到末尾，不能按菜单顺序推测谁持刀、谁挨杀。
						const intent = offer.previewPlan.intent;
						intent.holder = seat(ui.selected.targets[0]);
						intent.victim = seat(ui.selected.targets[1]);
						if (!intent.holder) {
							intent.reach = {};
							for (const move of list) {
								if (move.kind !== "target") continue;
								const holder = seats[move.key - 1];
								intent.reach[move.key] = game.filterPlayer(t => lib.card.jiedao.filterAddedTarget(actual, p, t, holder)).map(seat);
							}
						}
					}
				}
				if (e.skill === "remieji" || list.some(m => m.kind === "skill" && m.key === "remieji")) {
					offer.previewPlan.mieji = game.filterPlayer(t => lib.skill.remieji.filterTarget(null, p, t)).map(seat);
				}
				if (list.some(m => m.kind === "skill" && m.key === "bert_longdan")) {
					const strike = new lib.element.VCard({ name: "sha", isCard: true });
					offer.previewPlan.longdan = game.filterPlayer(t => p.canUse(strike, t, null, e)).map(seat);
				}
				if (e.skill === "bert_wusheng" || list.some(m => m.kind === "skill" && m.key === "bert_wusheng")) {
					const strike = new lib.element.VCard({ name: "sha", isCard: true });
					offer.previewPlan.strike = game.filterPlayer(t => p.canUse(strike, t, null, e)).map(seat);
				}
				// 真人也可能在本次询问中切换到千问。预览只查当前座位可用的实体牌，点选后仍以引擎实际菜单为准。
				if (!e.skill && !list.some(m => m.selected)) {
					for (const move of list) {
						if (move.kind !== "card" || !["sha", "juedou", "huogong", "guohe", "shunshou", "lebu", "bingliang", "tiesuo", "nanman", "wanjian"].includes(move.key)) continue;
						const c = p.getCards(move.info.zone)[move.info.index];
						if (c?.name !== move.key || get.name(c, p) !== move.key) continue;
						offer.previewPlan ??= {};
						offer.previewPlan.aims ??= {};
						offer.previewPlan.aims[move.label] = game.filterPlayer(t => p.canUse(c, t, null, e)).map(seat);
					}
				}
				if (p.hasSkill("rerende")) offer.previewPlan = { ...offer.previewPlan, given: Math.min(2, p.countMark("rerende")), recipients: p.getStorage("rerende_targeted").map(seat).filter(Boolean) };
				if (e.skill === "longhun" || e.skill === "relonghun" || e.skill === "xinlonghun" || list.some(m => m.kind === "skill" && ["longhun", "relonghun", "xinlonghun"].includes(m.key))) {
					const virtual = new lib.element.VCard({ name: "sha", nature: "fire", isCard: true });
					offer.previewPlan = { ...offer.previewPlan, fire: game.filterPlayer(t => p.canUse(virtual, t, null, true)).map(seat) };
				}
			} else if (e.name === "chooseToUse" && e.getParent()?.name === "jiedao" && seat(e.getParent().addedTarget)) {
				offer.previewPlan = { intent: { stage: "forced", actor: seat(p), card: "jiedao", victim: seat(e.getParent().addedTarget) } };
			} else if (["chooseTarget", "chooseCard", "chooseToGive"].includes(e.name)) {
				const owner = e.getParent()?.name;
				if (["mizhao", "xinwangxi", "kaikang", "fangzhu", "refangzhu", "chooseToCompare"].includes(owner)) offer.previewPlan = { skill: owner };
				const intent = compareIntent(e, prompt);
				if (intent) offer.previewPlan = { ...offer.previewPlan, intent };
			} else if (["gainPlayerCard", "discardPlayerCard"].includes(e.name) && seat(e.target) && ["shunshou", "guohe"].includes(e.getParent()?.name)) {
				// 只标出公开判定区的按钮。暗手牌不按名称、顺序或花色推断。
				const judges = e.target.getCards("j");
				const clear = list.flatMap(m => {
					if (m.kind !== "button" || m.label.startsWith("暗牌")) return [];
					const c = (e.dialog || ui.dialog)?.buttons?.[m.key]?.link;
					return judges.includes(c) && ["lebu", "bingliang"].includes(c.viewAs || c.name) ? [m.key] : [];
				});
				offer.previewPlan = { intent: { stage: "remove", actor: seat(p), aim: seat(e.target), clear } };
			} else if (e.name.startsWith("chooseToMove") && /观星/.test(prompt)) {
				offer.previewPlan = { intent: { stage: "stack", draw: drawForecast() } };
			}
			planAhead(e, offer);
			skillCost(e, offer);
		}
		return offer;
	}
	async function tick() {
		if (done || busy || direct || !seats.length || _status.over) return;
		const e = _status.event,
			p = e?.player,
			n = seat(p);
		if (!n) return;
		// 切议等只读看牌用独立 Promise 等确认，不会设置 paused。仅确认模型席的单按钮，不读或广播牌面。
		if (e.name === "viewCards" && !native && !humans.includes(n) && !automated.has(n) && e.choosing && e.dialog?.isConnected && ui.confirm?.str === "o" && ui.confirm.firstChild?.link === "ok" && typeof ui.confirm.custom === "function") {
			ui.confirm.firstChild.click();
			return;
		}
		if (!_status.paused) return;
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
			const index = await requestChoice(p, offerFor(e, list));
			if (done || e !== _status.event || !_status.paused) return;
			if (index === -1) {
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
		if (!native) return;
		pace = args.speed || 1;
		paused = args.paused;
		stepOnce = args.step;
		if (paused && !stepOnce) game.pause2();
		else game.resume2();
	};
	// 只对已经公开的操作计时，避免无牌可响应时也让每个座位等一遍。
	const actionDelay = { phase: 500, useCard: 1050, respond: 750, useSkill: 850, logSkillBegin: 850, discard: 600, showCards: 1100 };
	const waitForDisplay = ms => new Promise(resolve => setTimeout(resolve, ms / (native ? pace : 1)));
	/**
	 * 先同步可见动作，再由引擎在下一次事件调度前等候。观战暂停和单步使用独立的暂停锁。
	 * @param {string} kind 引擎事件名
	 * @param {Player} player 行动者
	 */
	function paceAction(kind, player) {
		if (!actionDelay[kind] || done) return;
		send({ type: "sync", ...state(), acting: seat(player) });
		if (stepOnce && kind === "useCard") {
			stepOnce = false;
			game.pause2();
		} else if (!paused) {
			_status.pauseManager.setDelay(waitForDisplay(actionDelay[kind]));
		}
	}
	lib.arenaReady.push(() => {
		lib.config.version = lib.version;
		lib.config.duration = native ? 100 : 12;
		const addVideo = game.addVideo.bind(game);
		game.addVideo = (type, source, content) => {
			if (type === "line" && !done && seats.length && content) recordSkillLine(source, content[0]);
			return addVideo(type, source, content);
		};
		game[mode === "versus" ? "chooseCharacterTwo" : "chooseCharacter"] = () =>
			game.createEvent("chooseCharacter", false).setContent(async () => {
				await draft();
			});
		// 自定义决策保留公开立场提示，原生托管使用模式自带的态度与选牌逻辑。
		if (!native && mode === "identity") {
			for (const key of ["rawAttitude", "realAttitude"]) {
				const original = get[key].bind(get);
				get[key] = (from, to, ...args) => {
					if (automated.has(seat(from))) return original(from, to, ...args);
					if (from === to) return 5;
					if (to !== game.zhu || from !== game.me) return 0;
					return from.identity === "fan" ? -5 : 5;
				};
			}
		}
		for (const key of ["wuguContentBefore", "wuguContentAfter"]) game.globalEventHandlers.pushHandler(key, harvestStep);
		game.globalEventHandlers.pushHandler("judge", judgeStep);
		for (const key of ["link", "turnOver", "useCard", "respond", "phase", "changeHp", "die", "dying", "useSkill", "logSkillBegin", "gainPlayerCard", "discard", "showCards", "draw", "gain", "moveCard"]) game.globalEventHandlers.pushHandler(key, record);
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
					if (stage === "end" && direct === e) {
						delete e.player.ws;
						game.notMe = previousNotMe;
						direct = null;
					}
					if (stage !== "begin" || !seat(e.player)) return;
					if (automated.has(seat(e.player))) {
						// 留给无名杀的非本机分支处理，避免把决策拆成一串模拟点击。
						if (e.player === game.me && !_status.auto) ui.click.auto("forced");
						return;
					}
					if (_status.auto) ui.click.auto("forced");
					// 自动点确定会让模型席在预期空过时也发动切议，直接触发结束阶段的谏直。
					if (!native && mode === "identity" && key === "chooseBool" && e.frequentSkill === "clanqieyi" && !humans.includes(seat(e.player))) e.frequentSkill = false;
					const useOnline = selectionEvents.has(key) || ((key === "chooseBool" || key === "chooseControl") && !e.dialog && !e.createDialog && !e.sortcard && !e.arrangeSkill && !e.frequentSkill && !e.hsskill);
					if (sessions.has(e.player) && !direct && useOnline && !e.custom?.replace?.confirm) {
						if (e.step !== 0) return;
						direct = e;
						e.player.ws = sessions.get(e.player);
						previousNotMe = game.notMe;
						game.notMe = true;
						return;
					}
					if (e.player !== game.me) game.swapControl(e.player);
				});
		lib.onover.push(() => {
			done = true;
			send({ type: "over", ...state(true) });
		});
		setInterval(() => tick().catch(reportError), 20);
		setInterval(() => {
			if (done || busy || seats.length !== format.size) return;
			collectAwakenings();
			// 放弃火攻时可能没有新的出牌或伤害日志，仍需通知所有座位撤下亮牌。
			if (pending.length || [...shownDialogs.keys()].some(dialog => !ui.dialogs.includes(dialog))) send({ type: "sync", ...state() });
		}, 300);
	});
}
