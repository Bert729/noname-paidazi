// 房主和好友使用同一套原生联机循环。只加载本机安装的模式、卡包和武将包。
import { lib, game, ui, get, _status } from "/noname.js";
import { boot } from "/noname/init/index.js";
import "/_virtual/index.js";
const notify = (type, data = {}) => parent.postMessage({ type, ...data }, location.origin);
const clean = s => String(s ?? "").replace(/[<>]/g, "");
let state, players, layoutSeat, lastSeq, currentTicket, activeDialog, statusLine, skillLine, phaseLine, systemKey, lastHand, lastTurn;
const cardNodes = [],
	muniuNodes = new Map(),
	controls = [],
	offered = new Set(),
	bubbles = new Map();
const player = n => players[(n - layoutSeat + players.length) % players.length];
const names = ["flower", "egg", "wine", "shoe"];
const bySeat = node => Number(node?.closest?.("[data-pd-seat]")?.dataset.pdSeat);
function makeCard(c, parent, playable = false) {
	const card = playable ? ui.create.card(parent) : ui.create.card(parent, "noclick", true);
	card.init([c.suit || "none", c.point ?? 0, c.name, c.nature || undefined]);
	card.title = [c.label, lib.translate[c.name + "_info"]].filter(Boolean).map(clean).join("\n");
	if (c.tairanHp != null) {
		card.addGaintag("tairan");
		const note = "下个出牌阶段开始时，" + (c.tairanHp > 0 ? "你共失去" + c.tairanHp + "点体力，并" : "") + "弃置手中所有“泰然”牌。";
		card.dataset.tairan = note;
		card.title += "\n泰然：" + note;
		lib.setHover(card, event => {
			const dialog = ui.click.hoverplayer.call(card, event);
			dialog?.addText(note);
			return dialog;
		});
	}
	return card;
}
function area(p, node, cards, isEquip) {
	const stamp = JSON.stringify(cards);
	if (node.pdCards === stamp) return;
	node.pdCards = stamp;
	node.replaceChildren();
	for (const c of cards) {
		const el = makeCard(c, undefined, isEquip);
		if (isEquip) p.$equip(el);
		else {
			node.appendChild(el);

			el.node.background.textContent = get.translation(c.name).slice(0, 1);
		}
	}
}
function displayHero(p, hero, hidden) {
	if (p.name) p.uninit();
	if (hero === "unknown") {
		p.name = p.name1 = "unknown";
		p.classList.add("fullskin", "unseen", "unseen_show");
		p.node.avatar.setBackgroundImage("image/character/hidden_image.jpg");
		p.node.avatar.show();
		p.node.count.show();
		return;
	}
	if (!lib.character[hero]) throw Error("本机缺少武将 " + hero + "，请同步好友端");
	if (hidden || !lib.character[hero].hasHiddenSkill) return p.init(hero, false);
	// 亮将已在房主端结算，客户端只初始化公开立绘，不再触发一次暗置。
	const noclick = p.noclick;
	try {
		p.noclick = true;
		p.init(hero, false);
	} finally {
		p.noclick = noclick;
	}
}
function displayPlayer(data) {
	const p = player(data.n),
		s = state.roster[data.n - 1];
	// 只保留当前视角对同一暗身份座位的本地标记，不能把已知身份带到新座位。
	const guess = p.dataset.pdSeat === String(data.n) && !p.identityShown ? p.node.identity.dataset.color : null;
	p.dataset.pdSeat = String(data.n);
	p.playerid = "seat" + data.n;
	lib.playerOL[p.playerid] = p;
	p.nickname = s.name;
	p.node.nameol.textContent = data.n + " · " + s.name + (s.auto === "native" ? "（普通托管）" : s.auto ? "（" + (s.autoLabel || "模型托管") + "）" : "");
	p.node.nameol.title = p.node.nameol.textContent;
	p.node.nameol.classList.add("pd-name");
	if (data.hero) {
		// 暗置时只有本人能看到原将。换座或切换观战视角时也要清掉上一视角的立绘。
		const hidden = data.hero === "unknown";
		const hero = hidden && data.n === layoutSeat && state.game.hiddenHero ? state.game.hiddenHero : data.hero;
		const changed = hero !== p.name1 || data.hero !== p.name;
		if (changed) displayHero(p, hero, hidden);
		if (changed || p.pdSkills !== data.skills.join("|")) {
			p.skills = (data.skillIds || lib.character[hero]?.skills || []).filter(id => lib.skill[id]);
			p.pdSkills = data.skills.join("|");
		}
		p.group = data.group || p.group;
		p.awakenedSkills = data.awakened || [];
		p.node.name.dataset.nature = get.groupnature(p.group);
		p.hp = data.hp;
		p.maxHp = data.max;
		p.hujia = data.armor;
		area(p, p.node.equips, data.gear, true);
		area(p, p.node.judges, data.delayed, false);
		p.$update();
		p.node.count.textContent = String(data.count);
		p.node.count.dataset.condition = data.count > 5 ? "higher" : data.count > 2 ? "high" : data.count ? "mid" : "none";
		game.videoContent.link(p, data.linked);
		game.videoContent.turnOver(p, data.turned);
		game.videoContent.jiuNode(p, !!data.wine);
		p.classList.toggle("pd-wine", !!data.wine);
		if (data.wine) {
			p.pdWine ??= ui.create.div(".pd-wine-mark", p);
			p.pdWine.textContent = data.wine > 1 ? "酒 ×" + data.wine : "酒";
		} else if (p.pdWine) {
			p.pdWine.remove();
			p.pdWine = null;
		}
		p.classList.toggle("dead", data.dead);
		p.classList.toggle("glow_phase", data.n === state.game.turn && !data.dead);
		if (!p.pdMarks) p.pdMarks = ui.create.div(".pd-marks", p);
		const marks = data.marks.map(mark => mark.replace(/^([潮策] \d+)（.*）$/, "$1"));
		if (data.groupName && lib.character[data.hero]?.group === "shen") marks.unshift(data.groupName);
		const stamp = marks.join("\n");
		if (p.pdMarks.dataset.marks !== stamp) {
			p.pdMarks.dataset.marks = stamp;
			p.pdMarks.replaceChildren();
			for (const mark of marks) ui.create.div(".pd-mark", p.pdMarks).textContent = mark;
		}
	}
	const role = state.game.all?.[data.n - 1]?.role || data.role || (data.n === layoutSeat ? state.game.role : "");
	p.identity = role || "cai";
	p.identityShown = !!role;
	const label = state.format.roles[role];
	p.setIdentity(role || guess || "cai");
	if (state.format.id !== "identity") {
		p.node.identity.firstChild.textContent = label?.[0] || "待";
		p.node.identity.dataset.color = role === "blue" ? "falsezhu" : role === "red" ? "truezhu" : role || "cai";
	}
	p.node.identity.classList.toggle("pd-can-mark", !role && state.format.id === "identity");
	p.node.identity.title = label || (state.format.id === "identity" ? "点击标记身份，仅自己可见" : "等待叫地主");
	if (role === "zhu") game.zhu = p;
	p.classList.toggle("pd-thinking", state.game.acting === data.n || !!state.game.waiting?.includes(data.n));
}
function hand(g) {
	const { hand: data = [], muniu = [] } = g.all?.[layoutSeat - 1] || g;
	const stamp = JSON.stringify([layoutSeat, data, muniu]);
	if (lastHand === stamp) return;
	lastHand = stamp;
	ui.handcards1.replaceChildren();
	ui.handcards2.replaceChildren();
	cardNodes.length = 0;
	muniuNodes.clear();
	for (const c of data) {
		const node = makeCard(c, ui.handcards1, true);
		if (c.yuezhen) {
			node.addGaintag("钺镇");
			node.title += "\n钺镇：不计入手牌上限且无次数限制";
		}
		node.classList.add("drawinghidden");
		cardNodes.push(node);
	}
	// 复用本体的特殊牌排布、橙色描边和木牛标签，不计入普通手牌。
	for (const c of muniu) muniuNodes.set(c.index, makeCard(c, undefined, true));
	if (muniuNodes.size) game.me.directgains([...muniuNodes.values()], false, "muniu");
	else ui.updatehl();
}
function action(node, move, index) {
	node.dataset.choice = String(index);
	node.dataset.ticket = String(currentTicket);
	node.classList.add("selectable");
	node.classList.toggle("selected", !!move.selected);
	offered.add(node);
}
function clearOffers() {
	for (const node of offered) {
		delete node.dataset.choice;
		delete node.dataset.ticket;
		node.classList.remove("selectable", "selected");
	}
	offered.clear();
	controls.splice(0).forEach(c => c.close());
	if (activeDialog) {
		activeDialog.close();
		activeDialog = null;
	}
	ui.arena.classList.remove("selecting", "choose-character");
	ui.updatehl();
}
function controlsFor(items) {
	if (!items.length) return;
	// 保留原生按钮的排布、点击和防连点。结算只在房主执行，回调只提交当前选项。
	const submit = (_, node) => selectNode(node);
	let panel;
	if (items.every(([m]) => m.kind === "ok" || m.kind === "cancel")) {
		items.sort(([a], [b]) => Number(b.kind === "ok") - Number(a.kind === "ok"));
		ui.create.confirm(items.map(([m]) => (m.kind === "ok" ? "o" : "c")).join(""), submit);
		panel = ui.confirm;
	} else if (items[0][0].kind === "skill") {
		ui.create.skills(items.map(([m]) => m.key));
		panel = ui.skills;
		panel.custom = submit;
	} else {
		const labels = items.map(([m, i]) => {
			const id = "pd_action_" + i;
			lib.translate[id] = clean(m.label);
			return id;
		});
		panel = ui.create.control(...labels, submit);
	}
	controls.push(panel);
	items.forEach(([move, i], j) => {
		const el = panel.children[j];
		if (!el) return;
		el.textContent = move.label;
		el.dataset.action = move.kind;
		if (typeof move.info === "string") el.title = move.info;
		action(el, move, i);
	});
}
function draft(items, g) {
	ui.arena.classList.add("choose-character");
	const preview = g.event === "bid";
	const title = preview ? "是否叫地主？　·　悬停或点击武将看技能" : "选择武将　·　" + state.format.roles[g.role] + "　·　右键查看技能";
	const dialog = ui.create.dialog(title + (items.some(([m]) => m.profile?.group === "shen") ? "　·　神将选定后自选势力" : ""), [items.map(([m]) => m.key), "character"]);
	dialog.classList.add("pd-draft");
	dialog.classList.toggle("pd-bid", preview);
	dialog.buttons.forEach((node, i) => {
		const [m, index] = items[i];
		if (preview) {
			node.dataset.preview = String(index);
			node.onclick = null;
		} else action(node, m, index);
		lib.setHover(node, ui.click.hoverplayer, 500);
	});
	activeDialog = dialog;
}
let bounty;
function clearHarvest() {
	if (!bounty) return;
	bounty.dialog.close();
	bounty = null;
}
// 沿用本体五谷的亮牌窗口与领取印记。每个人都能看见原牌，只有当前玩家拿到选择编号。
function showHarvest(g) {
	const h = g.harvest;
	if (!h) {
		clearHarvest();
		return;
	}
	if (bounty?.id !== h.id) {
		clearHarvest();
		const dialog = ui.create.dialog(
			"五谷丰登",
			h.cards.map(c => makeCard(c)),
			true
		);
		dialog.classList.add("pd-harvest");
		bounty = { id: h.id, dialog };
	}
	const { dialog } = bounty;
	const picking = g.moves?.some(m => m.info?.harvestIndex != null);
	dialog.content.firstChild.textContent = "五谷丰登　" + (picking ? "请选择一张牌" : g.acting ? g.acting + "号正在选牌" : h.caption === "五谷丰登" ? "亮牌" : h.caption);
	for (const [i, node] of dialog.buttons.entries()) {
		const n = h.owners[i];
		if (n && !node.dataset.owner) {
			node.dataset.owner = String(n);
			game.createButtonCardsetion(n + "号 " + clean(g.board[n - 1].short), node);
			node.classList.add("pd-taken");
		}
	}
}
function showChoices(g) {
	const items = g.moves.map((m, i) => [m, i]);
	// 和房主枚举牌的顺序一致。原生装备栏还包含隐藏的空槽和已废除的栏位。
	const equipped = game.me.getCards("e");
	const generic = [],
		skills = [],
		other = [];
	ui.arena.classList.add("selecting");
	for (const [m, i] of items) {
		if (m.kind === "target") {
			action(player(m.key), m, i);
			continue;
		}
		if (m.kind === "card") {
			const { zone, index } = m.info;
			const node = zone === "h" ? cardNodes[index] : zone === "e" ? equipped[index] : zone === "s" ? muniuNodes.get(index) : null;
			if (node) {
				action(node, m, i);
				continue;
			}
		}
		if (m.kind === "button" && m.info?.harvestIndex != null && bounty?.dialog.buttons[m.info.harvestIndex]) {
			action(bounty.dialog.buttons[m.info.harvestIndex], m, i);
			continue;
		}
		if (m.kind === "button" || m.kind === "move" || m.kind === "card") generic.push([m, i]);
		else (m.kind === "skill" ? skills : other).push([m, i]);
	}
	if (generic.length) optionDialog(g, generic);
	controlsFor(skills);
	controlsFor(other.filter(([m]) => !["ok", "cancel", "passTrick"].includes(m.kind)));
	controlsFor(other.filter(([m]) => m.kind === "ok" || m.kind === "cancel"));
	controlsFor(other.filter(([m]) => m.kind === "passTrick"));
	ui.updatehl();
	ui.updatec();
}
function optionDialog(g, items) {
	const faces = items.every(([m]) => m.info?.name && lib.card[m.info.name]);
	const options = faces ? items.map(([m]) => makeCard(m.info)) : [items.map(([m]) => clean(m.label)), "textbutton"];
	activeDialog = ui.create.dialog(clean(g.prompt || "请选择"), options);
	activeDialog.classList.add("pd-options");
	activeDialog.buttons.forEach((node, i) => action(node, ...items[i]));
	return activeDialog;
}
function skillDialog(g) {
	const dialog = (activeDialog = ui.create.dialog("hidden"));
	dialog.classList.add("pd-skill-options", "fixed");
	dialog.forcebutton = true;
	const title = document.createElement("h2");
	title.textContent = g.prompt;
	dialog.content.append(title);
	for (const [index, move] of g.moves.entries()) {
		const row = document.createElement("button");
		row.type = "button";
		const name = document.createElement("strong");
		name.textContent = move.info.skillName;
		row.append(name, move.info.description);
		row.addEventListener("click", e => {
			e.stopPropagation();
			selectNode(row);
		});
		action(row, move, index);
		dialog.content.append(row);
	}
	statusLine.textContent = "";
	dialog.open();
}
let activeChoice;
function selectNode(node) {
	if (node?.dataset.ticket !== String(currentTicket) || !offered.has(node)) return;
	activeChoice?.resolve?.(Number(node.dataset.choice));
}
// 原生联机循环只取子事件的 result。收到换座、托管或结算通知时，退出旧询问且不发回复。
function cancelChoice() {
	const previous = activeChoice;
	activeChoice = null;
	if (previous?.resolve) previous.resolve(-1);
	else if (previous?.child && get.event() === previous.child && _status.paused) ui.click.cancel();
	clearOffers();
}
async function playChoice(event, g, choice) {
	const { moves, ticket } = g;
	// 判定及多目标操作保留牌桌上的指向提示，避免居中的重复提示遮住牌面。
	const prompt = g.judgment || g.direction ? "" : clean(g.prompt) || undefined;
	let index;
	if (g.event === "chooseCharacter") {
		draft(
			moves.map((m, i) => [m, i]),
			g
		);
		choice.child = game.me.chooseButton({ dialog: activeDialog, forced: true, selectButton: 1 });
		const { links } = await choice.child.forResult();
		index = moves.findIndex(m => m.key === links?.[0]);
	} else if (g.online === "chooseBool") {
		choice.child = game.me.chooseBool({ prompt: prompt ?? "是否发动？" });
		const { bool } = await choice.child.forResult();
		index = moves.findIndex(m => m.kind === (bool ? "ok" : "cancel"));
	} else if (g.single === "button") {
		const items = moves.map((m, i) => [m, i]).filter(([m]) => m.kind === "button");
		const harvest = bounty && items.every(([m]) => m.info?.harvestIndex != null);
		const dialog = harvest ? bounty.dialog : optionDialog(g, items);
		if (harvest) for (const [m, i] of items) action(dialog.buttons[m.info.harvestIndex], m, i);
		const cancel = moves.findIndex(m => m.kind === "cancel");
		choice.child = game.me.chooseButton({ dialog, forced: cancel < 0, selectButton: 1, filterButton: button => offered.has(button) });
		if (harvest) choice.child.closeDialog = false;
		const result = await choice.child.forResult();
		index = result.bool ? Number(result.buttons[0].dataset.choice) : cancel;
	} else if (g.single === "card" || g.single === "target") {
		const cancel = moves.findIndex(m => m.kind === "cancel");
		const equipped = game.me.getCards("e");
		const nodes = new Map();
		for (const [i, m] of moves.entries()) {
			if (m.kind !== g.single) continue;
			const node = m.kind === "target" ? player(m.key) : (m.info.zone === "e" ? equipped : cardNodes)[m.info.index];
			nodes.set(node, i);
			action(node, m, i);
		}
		const options = { forced: cancel < 0, prompt };
		choice.child = g.single === "card" ? game.me.chooseCard({ ...options, position: "he", selectCard: 1, filterCard: node => nodes.has(node) }) : game.me.chooseTarget({ ...options, selectTarget: 1, filterTarget: (card, source, target) => nodes.has(target) });
		const result = await choice.child.forResult();
		index = result.bool ? nodes.get(g.single === "card" ? result.cards[0] : result.targets[0]) : cancel;
	} else if (g.event === "chooseControl" && moves.every(m => m.kind === "control" && m.info?.skillName)) {
		index = await new Promise(resolve => {
			choice.resolve = resolve;
			skillDialog(g);
		});
	} else if ((g.event === "chooseControl" || g.event === "bid") && moves.every(m => m.kind === "control")) {
		if (g.event === "bid")
			draft(
				g.preview.map((m, i) => [m, i]),
				g
			);
		const labels = moves.map((m, i) => {
			const id = "pd_control_" + i;
			lib.translate[id] = clean(m.label);
			return id;
		});
		if (g.drafting) ui.arena.classList.add("choose-character");
		choice.child = game.me.chooseControl({ controls: labels, prompt: g.event === "bid" ? undefined : prompt, prompt2: g.drafting ? clean(g.skill) : undefined, centerprompt2: true });
		const result = await choice.child.forResult();
		index = labels.indexOf(result.control);
	} else {
		// 复合技能的可选牌、目标和按钮随上一步改变。只替换选中回调，交给原生节点处理点击。
		Object.assign(event.custom.replace, { card: selectNode, target: selectNode, button: selectNode });
		index = await new Promise(resolve => {
			choice.resolve = resolve;
			showChoices(g);
		});
	}
	if (activeChoice !== choice) return;
	if (moves[index]) event.result = { ticket, index };
	else {
		// 本地取消了必选窗口，房主仍在等待该座位。退出子事件后重新展示同一询问。
		currentTicket = undefined;
		choices(g);
	}
}
function choices(g) {
	if (currentTicket === g.ticket) return;
	cancelChoice();
	currentTicket = g.ticket;
	if (!currentTicket) return;
	const choice = (activeChoice = {});
	function queue() {
		if (choice !== activeChoice) return;
		if (!_status.paused || get.event()?.name !== "game") {
			setTimeout(queue, 10);
			return;
		}
		const next = game.createEvent("paidaziChoice", false);
		next.player = game.me;
		next.setContent(async (event, trigger, player) => {
			if (choice !== activeChoice) return;
			try {
				await playChoice(event, g, choice);
			} catch (error) {
				console.error(error);
				notify("problem", { text: String(error) });
			}
		});
		game.resume();
	}
	queue();
}
function system() {
	const key = JSON.stringify([state.buttons, state.watch]);
	if (systemKey === key) return;
	systemKey = key;
	ui.system1.replaceChildren();
	ui.system2.replaceChildren();
	for (const [cmd, label] of state.buttons) {
		const node = ui.create.system(label, () => notify("command", { cmd }), !["auto", "modelAuto", "pause", "step", "view", "voice"].includes(cmd));
		node.dataset.pdCommand = cmd;
	}
	ui.create.system("牌堆", () => notify("pile"), true).dataset.pdCommand = "pile";
	const btn = ui.create.system("聊天", () => notify("chat"), true);
	btn.dataset.pdCommand = "chat";
}
function bubble(n, text, seq) {
	const p = player(n);
	bubbles.get(n)?.remove();
	const node = ui.create.div(".pd-bubble", p);
	node.textContent = text;
	node.dataset.seq = seq;
	bubbles.set(n, node);
	node.classList.toggle("below", p.getBoundingClientRect().top < node.getBoundingClientRect().height + 55 && p !== game.me);
	const rect = node.getBoundingClientRect();
	const dx = Math.min(0, innerWidth - rect.right - 6) + Math.max(0, 6 - rect.left);
	node.style.marginLeft = dx / game.documentZoom + "px";
	setTimeout(
		() => {
			if (bubbles.get(n) === node) {
				node.remove();
				bubbles.delete(n);
			}
		},
		Math.min(7500, 2900 + text.length * 70)
	);
}
let judgment;
function clearJudgment() {
	if (!judgment) return;
	judgment.node.classList.remove("thrownhighlight");
	judgment.node.delete();
	judgment.label.remove();
	ui.arena.appendChild(statusLine);
	ui.arena.classList.remove("pd-judging");
	if (!duel) ui.arena.classList.remove("thrownhighlight");
	judgment = null;
}
// 沿用本体判定的无来源亮牌和高亮。标题独立于操作对话框，改判时不会顶掉选牌窗口。
function showJudgment(data) {
	if (!data || !lib.card[data.face.name]) return clearJudgment();
	const p = player(data.from);
	if (judgment?.id !== data.id) {
		clearJudgment();
		const label = ui.create.div(".pd-judgment");
		skillLine.parentNode.prepend(statusLine, label);
		judgment = { id: data.id, label };
		ui.arena.classList.add("thrownhighlight", "pd-judging");
	}
	if (judgment.face !== data.face.label) {
		if (judgment.node) {
			judgment.node.classList.remove("thrownhighlight");
			judgment.node.delete();
		}
		judgment.node = p.$throwordered(makeCard(data.face).copy("thrownhighlight"), true);
		judgment.node.classList.add("pd-judge-card");
		judgment.node.fixed = true;
		judgment.face = data.face.label;
	}
	if (judgment.finished) return;
	const who = data.from + "号 " + state.game.board[data.from - 1].short;
	judgment.label.textContent = who + "的" + clean(data.title) + "判定" + (data.changed ? "（改判）" : "");
	if (!data.finished) return;
	judgment.finished = true;
	if (typeof data.success === "boolean") {
		p.tryJudgeAnimate(data.success);
		judgment.label.dataset.effect = String(data.success);
		judgment.label.textContent += data.success ? " · 生效" : " · 失效";
	}
}
let duel, duelTimer, changeTimer;
function clearDuel() {
	clearTimeout(changeTimer);
	clearTimeout(duelTimer);
	if (!duel) return;
	duel.label.remove();
	for (const node of ui.arena.querySelectorAll(":scope > .card.thrownhighlight:not(.pd-judge-card)")) node.remove();
	if (!judgment) ui.arena.classList.remove("thrownhighlight");
	duel = null;
}
function compare(e) {
	const first = player(e.from),
		second = e.to ? player(e.to) : first;
	const a = e.from + "号 " + state.game.board[e.from - 1].name,
		b = e.to ? e.to + "号 " + state.game.board[e.to - 1].name : "牌堆";
	if (duel?.id !== e.id) {
		clearDuel();
		const label = ui.create.div(".pd-comparison", ui.arena);
		duel = { id: e.id, label, started: performance.now(), left: e.left.label, right: e.right.label };
		ui.arena.classList.add("thrownhighlight");
		first.$compare(makeCard(e.left), second, makeCard(e.right), {});
		label.textContent = a + "　拼点　" + b;
		label.dataset.stage = "reveal";
	}
	// 本体会延迟翻开右边的牌。技能改变拼点牌时，待第一次翻面完成后才更新对应牌。
	const age = performance.now() - duel.started;
	const changed = duel.left !== e.left.label || duel.right !== e.right.label;
	const result = e.kind === "compareResult";
	clearTimeout(changeTimer);
	changeTimer = setTimeout(
		() => {
			if (duel?.id !== e.id) return;
			const nodes = ui.arena.querySelectorAll(":scope > .card.thrownhighlight:not(.pd-judge-card)");
			[e.left, e.right].forEach((c, i) => {
				let node = nodes[i];
				if (!node) return;
				const key = i ? "right" : "left";
				if (duel[key] !== c.label) {
					// $compare 的飞牌是 DOM 副本，没有 Card.init。沿用落点，替换为新牌的原生副本。
					const replacement = makeCard(c).copy("thrown", "thrownhighlight");
					replacement.style.left = node.style.left;
					replacement.style.top = node.style.top;
					node.replaceWith(replacement);
					node = replacement;
					duel[key] = c.label;
					node.animate([{ opacity: 0.3 }, { opacity: 1 }], { duration: 350 });
				}
				node.classList.remove("infohidden");
				node.dataset.pdCompare = key;
			});
			const score = (e.num1 ?? e.left.point) + "　∶　" + (e.num2 ?? e.right.point);
			const outcome = !result ? (changed ? "换牌" : "拼点") : !e.winner ? "平局" : e.winner === e.from ? e.from + " 号拼点胜利" : e.to ? e.to + " 号拼点胜利" : "牌堆胜";
			duel.label.textContent = a + "　" + score + "　" + b + "\n" + outcome;
			duel.label.dataset.stage = result ? "result" : changed ? "change" : "reveal";
			if (result) {
				first.popup(!e.winner ? "平" : e.winner === e.from ? "胜" : "负");
				if (e.to) second.popup(!e.winner ? "平" : e.winner === e.to ? "胜" : "负");
				duelTimer = setTimeout(clearDuel, 1750);
			}
		},
		Math.max(0, (result ? 1250 : 950) - age)
	);
}
function sound(e, p) {
	if (!state.voice) return;
	const effect = { draw: e.amount > 1 ? "drawx" : "draw", recover: "recover", damage: e.amount > 1 ? "damage2" : "damage", discard: "discard" }[e.kind];
	let path;
	if (effect) path = "effect/" + effect;
	else if (e.played?.name && lib.card[e.played.name]) {
		const card = e.played;
		const name = card.name === "sha" && ["fire", "thunder", "ice", "stab"].includes(card.nature) ? "sha_" + card.nature : card.name;
		path = "card/" + (p.sex === "female" ? "female" : "male") + "/" + encodeURIComponent(name);
	}
	if (path) {
		const audio = new Audio("/audio/" + path + ".mp3");
		audio.volume = 0.45;
		audio.play().catch(() => {});
	}
}
const tableCards = new Map();
function showPlay(e) {
	if (tableCards.has(e.playId) || !lib.card[e.played.name]) return;
	const node = player(e.from).$throw(makeCard(e.played), undefined, false, false, false);
	if (!node) return;
	node.dataset.playId = String(e.playId);
	node.fixed = true;
	const shown = e.kind === "showCards";
	if (shown) {
		node.classList.add("pd-shown");
		ui.create.div(".pd-show-label", node).textContent = e.from + "号展示";
	}
	tableCards.set(e.playId, { node, shown, at: performance.now() });
}
// 响应窗口可能远长于动画，重连的客户端也要能看到当前正在结算的牌。
function settleCards(g) {
	const pending = new Set();
	for (const e of g.resolving || []) {
		pending.add(e.playId);
		showPlay(e);
	}
	for (const [id, item] of tableCards) {
		if (pending.has(id)) continue;
		tableCards.delete(id);
		if (item.shown) item.node.delete();
		else setTimeout(() => item.node.delete(), Math.max(700, 1850 - (performance.now() - item.at)));
	}
}
function seatName(n) {
	return n + "号" + (state.game.board[n - 1].short || state.roster[n - 1].name);
}
function directionText(e) {
	const targets = e.targets || [e.to];
	if (e.kind === "duelStart") {
		const cause = e.text ? (e.by ? seatName(e.by) : "") + "【" + clean(e.text) + "】　" : "";
		return cause + seatName(e.from) + " 与 " + (targets.length ? targets.map(seatName).join("、") : "牌堆") + " 拼点";
	}
	if (e.addedTargets) {
		const pairs = targets.map((n, i) => {
			const next = e.addedTargets[i];
			if (!next) return seatName(n);
			return e.played.name === "jiedao" ? "令" + seatName(n) + "对" + seatName(next) + "出杀" : seatName(n) + " → " + seatName(next);
		});
		return seatName(e.from) + "【" + get.translation(e.played.name) + "】　" + pairs.join("、");
	}
	const others = targets.filter(n => n && n !== e.from);
	const action = e.kind === "useSkill" ? "发动【" + clean(e.text) + "】" : e.kind === "skillTarget" ? "【" + clean(e.text) + "】" : clean(e.text);
	return seatName(e.from) + "　" + action + (others.length ? " → " + others.map(seatName).join("、") : "");
}
function drawDirection(e) {
	const from = player(e.from);
	for (const [i, n] of (e.targets || [e.to]).entries()) {
		if (!n) continue;
		if (n !== e.from) from.line(player(n), { color: "green", duration: 1900 });
		const next = e.addedTargets?.[i];
		if (next) player(n).line(player(next), { color: "fire", duration: 2200 });
	}
}
let directionLine, lastDirection;
function showDirection(g) {
	const active = g.comparison || g.report ? null : g.direction;
	const key = active && JSON.stringify([layoutSeat, active.directionId, active.targets, active.addedTargets]);
	if (key === lastDirection) return;
	lastDirection = key;
	directionLine.textContent = active ? directionText(active) : "";
	if (active) {
		drawDirection(active);
		skillLine.textContent = "";
	}
}
function events(g) {
	const log = g.log;
	if (g.comparison && lastSeq === undefined) compare(g.comparison);
	if (!log.length) return;
	const initial = lastSeq === undefined;
	for (const e of log) {
		if (e.seq <= lastSeq) continue;
		const recent = !initial || (e.seq >= log.at(-1).seq - 1 && Date.now() - e.at < 4500);
		lastSeq = e.seq;
		if (!recent || !e.from || e.kind === "judge") continue;
		const p = player(e.from);
		if (e.kind.startsWith("compare")) {
			if (!initial || g.comparison?.id === e.id || e.kind === "compareResult") compare(e);
			continue;
		}
		// 正在结算的目标由快照维护，不能随短暂的发动动画一起消失。
		const active = e.directionId && e.directionId === g.direction?.directionId;
		sound(e, p);
		if (e.kind === "chat") {
			bubble(e.from, e.text, e.seq);
			continue;
		}
		if (e.played?.name && lib.card[e.played.name]) {
			if (e.playId) showPlay(e);
			else if (!e.rejudge) p.$throw(makeCard(e.played), 1800, false, false, false);
			if (e.kind === "respond") p.popup("打出" + get.translation(e.played.name));
			else if (e.kind === "useCard") {
				if (!active) {
					drawDirection(e);
					if (e.addedTargets) skillNotice(e);
				}
				if (e.played.name === "jiu") p.popup("酒", "fire");
			}
		} else if (e.kind === "damage" && e.to) {
			const victim = player(e.to);
			victim.$damage(p);
			game.videoContent.damagepop(victim, [(e.armor || 0) - e.amount, e.nature === "thunder" ? "thunder" : "fire"]);
			if (e.nature === "fire") victim.$fire();
			else if (e.nature === "thunder") victim.$thunder();
		} else if (e.kind === "link" || e.kind === "turnOver") p.popup(e.text);
		else if (e.kind === "harvestPick") p.popup("获得" + clean(e.text));
		else if (e.kind === "recover" && e.to) game.videoContent.damagepop(player(e.to), [e.amount, "wood"]);
		else if (e.kind === "loseHp") {
			game.videoContent.damagepop(p, [-e.amount, "water"]);
			p.popup("失去体力", "water");
		} else if (e.kind === "draw" && e.amount > 0) {
			game.videoContent.draw(p, e.amount);
			if (e.text) skillNotice({ ...e, text: e.text + "，摸" + e.amount + "张牌" });
		} else if (e.kind === "give" && e.to && e.amount > 0) p.$give(e.amount, player(e.to), false, false, false);
		else if (e.kind !== "harvest" && e.faces?.length) {
			const cards = e.faces.filter(c => lib.card[c.name]).map(c => makeCard(c));
			if (!e.held && !duel && cards.length) p.$throw(cards, 1700, false, false, false);
			if (e.kind === "showCards") p.popup("展示");
		} else if (e.kind === "dying") p.popup("濒死");
		else if (e.kind === "die") {
			p.popup("阵亡");
			skillNotice({ ...e, to: 0, text: e.to ? "被" + e.to + "号击杀" : e.cause === "loseHp" ? "失去体力阵亡，无击杀者" : "阵亡" });
		} else if ((e.kind === "useSkill" || e.kind === "skillTarget") && e.text) {
			if (e.kind === "useSkill") p.popup((e.awaken ? "觉醒 · " : "") + clean(e.text), e.awaken ? "fire" : "wood");
			if (!active) {
				drawDirection(e);
				skillNotice(e);
			}
		} else if (e.kind === "skillChoice" || e.kind === "bid") {
			p.popup(clean(e.text));
			skillNotice(e);
		}
	}
}
let noticeTimer;
function skillNotice(e) {
	if (e.awaken) {
		// 觉醒常紧接着新技能或摸牌，保留独立提示，避免被同一帧的后续日志覆盖。
		const banner = ui.create.div(".pd-awaken", skillLine.parentNode);
		banner.textContent = seatName(e.from) + "　觉醒【" + clean(e.text) + "】";
		setTimeout(() => banner.remove(), 3800);
		return;
	}
	skillLine.textContent = directionText(e);
	clearTimeout(noticeTimer);
	noticeTimer = setTimeout(() => (skillLine.textContent = ""), 2550);
}
function render(data) {
	state = data;
	const g = state.game;
	if (!g?.board) return;
	const focus = (state.watch ? state.view : state.seat) || 1;
	if (focus !== layoutSeat || currentTicket !== g.ticket || g.report) closeIntro();
	if (focus !== layoutSeat) {
		clearJudgment();
		clearDuel();
		clearHarvest();
		layoutSeat = focus;
		game.onlineID = "seat" + focus;
		lib.configOL.mode = data.format.id;
		currentTicket = undefined;
		cancelChoice();
		for (const el of bubbles.values()) el.remove();
		bubbles.clear();
	}
	system();
	hand(g);
	for (const p of g.board) displayPlayer(p);
	showHarvest(g);
	choices(g);
	const seat = state.roster[g.acting - 1];
	const waiting = g.drafting && !g.acting ? (g.waiting?.length ? "等待 " + g.waiting.length + " 人选将，选齐后亮将" : "正在分配武将") : seat ? seat.name + (!seat.connected && !seat.bot && !seat.auto && (g.drafting || !state.ai) ? " 等待重连…" : seat.bot || seat.auto || !seat.connected ? " 正在思考…" : " 正在操作…") : "";
	statusLine.textContent = g.report ? g.report.summary : activeDialog || (g.ticket && g.drafting) || (bounty && (!g.ticket || g.moves?.some(m => m.info?.harvestIndex != null))) ? "" : g.ticket ? [g.prompt, g.skill].filter(Boolean).join("　") : g.paused ? "已暂停" : waiting;
	ui.arena.dataset.ticket = String(g.ticket || "");
	if (lastTurn !== g.turn) {
		lastTurn = g.turn;
		_status.currentPhase = g.turn ? player(g.turn) : undefined;
	}
	phaseLine.textContent = g.report ? "" : (state.watch ? (state.view ? state.view + "号视角" : "全身份观战") + "　" : "") + state.format.name + "　" + (g.round ? "第" + g.round + "轮　" + (g.phaseName ? g.phaseName + "阶段　" : "") + "牌堆 " + g.left : "选将中");
	events(g);
	showDirection(g);
	settleCards(g);
	showJudgment(g.judgment);
}
let intro;
function closeIntro() {
	if (intro?.isConnected && !intro.classList.contains("removing")) intro._close();
	intro = null;
}
// 技能、装备、判定牌和资料入口均由本体生成。补充联机座位和本视角可见的标记。
function openIntro(node, event) {
	closeIntro();
	const dialog = ui.click.intro.call(node, event);
	// 捕获阶段拦截了点击，补上本体原本在冒泡阶段执行的收尾，避免吞掉下一次选牌。
	if (_status.clicked) ui.click.window();
	if (!dialog) return;
	intro = dialog;
	const onclose = dialog._onclose;
	dialog._onclose = () => {
		if (intro === dialog) intro = null;
		onclose?.call(dialog);
	};
	if (node.dataset.tairan) {
		dialog.addText(node.dataset.tairan);
		lib.placePoppedDialog(dialog, event);
		return;
	}
	const n = bySeat(node);
	dialog.pdSeat = n;
	if (!n) return;
	const s = state.roster[n - 1];
	const g = state.game;
	const p = g.board[n - 1];
	const role = g.all?.[n - 1]?.role || p.role || (n === layoutSeat ? g.role : "");
	const seat = ui.create.div(".text.center");
	seat.textContent = [n + "号 " + s.name, state.format.roles[role], s.bot && (state.native ? "无名杀 AI" : s.persona)].filter(Boolean).join(" · ");
	dialog.content.firstElementChild?.after(seat);
	if (p.marks.length) ui.create.div(".text", dialog.content).textContent = "标记　" + p.marks.join("、");
	if (g.all?.[n - 1]?.hand.length) {
		dialog.addText("手牌");
		dialog.addSmall(g.all[n - 1].hand.map(c => makeCard(c)));
	}
	// 自动发动与点击发动由房主引擎裁决，客户端不能直接执行本机技能。
	for (const button of dialog.querySelectorAll(".underlinenode, .skillbutton")) button.remove();
	const action = (label, type, data) => {
		const button = ui.create.div(".menubutton.pointerdiv", dialog.content);
		button.textContent = label;
		button.listen(e => {
			e.stopPropagation();
			notify(type, data);
			closeIntro();
		});
	};
	if (!state.watch && state.seat !== n && !g.report) {
		dialog.addText("发送交互表情");
		["鲜花", "鸡蛋", "酒杯", "拖鞋"].forEach((label, index) => action(index + 1 + " " + label, "emotion", { to: n, index }));
	}
	if (state.canMute && s.bot) action(s.mute ? "取消静音" : "静音", "mute", { i: n - 1 });
	lib.placePoppedDialog(dialog, event);
}
function inspectPlayer(event) {
	// 标记身份优先于目标点选。交给原生菜单改徽标，不上报给牌局。
	const badge = event.target.closest(".player[data-pd-seat] > .identity");
	if (badge) {
		event.stopImmediatePropagation();
		if (state.format.id === "identity" && !badge.parentNode.identityShown) ui.click.identity.call(badge, event);
		return;
	}
	const preview = event.target.closest("[data-preview]");
	if (preview) {
		event.stopImmediatePropagation();
		openIntro(preview, event);
		return;
	}
	if (event.target.closest("[data-choice]")) return;
	if (event.target.closest(".player") && !event.target.closest(".dialog")) {
		event.stopImmediatePropagation();
		const n = bySeat(event.target);
		if (n) openIntro(player(n), event);
	}
}
function showPile({ left, cards }) {
	// 弃牌堆是公开区，独立查看时不能清空正在等待玩家提交的选项。
	const view = document.createElement("dialog");
	view.className = "pd-pile";
	const title = document.createElement("div");
	title.textContent = "牌堆剩余 " + left + " 张　·　弃牌堆 " + cards.length + " 张";
	const close = document.createElement("button");
	close.textContent = "关闭";
	close.onclick = () => view.close();
	title.append(close);
	view.append(title);
	const faces = document.createElement("section");
	for (const c of cards.slice().reverse()) makeCard(c, faces);
	view.append(faces);
	view.onclose = () => view.remove();
	view.onclick = e => {
		if (e.target === view) view.close();
	};
	document.body.append(view);
	view.showModal();
}
let cursor;
function throwAtCursor(index) {
	if (!state || state.watch || state.game.report || document.querySelector(".pd-pile[open]")) return;
	const under = cursor && document.elementsFromPoint(cursor.x, cursor.y).find(el => bySeat(el));
	const n = intro?.isConnected ? intro.pdSeat : bySeat(under || document.querySelector(".player[data-pd-seat]:hover"));
	if (n && n !== state.seat) notify("emotion", { to: n, index });
}
function keyboard(e) {
	if (document.querySelector(".pd-pile[open]")) return;
	if (!state) return;
	if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.isComposing || e.target.closest?.("input,textarea,[contenteditable],.pd-skill-options button")) return;
	const digit = e.code?.match(/^(?:Numpad|Digit)([1-4])$/)?.[1] || e.key;
	if (e.key === "Escape" && intro?.isConnected) closeIntro();
	else if (e.key === "Escape") notify("fold");
	else if (e.key === "Enter") {
		e.preventDefault();
		notify("chat", { focus: true });
	} else if (e.key.toLowerCase() === "a" && !state.watch) notify("command", { cmd: "auto" });
	else if (/^[1-4]$/.test(digit) && !state.watch) {
		e.preventDefault();
		e.stopImmediatePropagation();
		throwAtCursor(Number(digit) - 1);
	}
}
function setup() {
	lib.config.right_click = "off";
	lib.config.show_group = true;
	lib.config.show_sex = true;
	lib.config.card_animation_info = false;
	lib.config.link_style2 = "chain";
	lib.config.jiu_effect = true;
	lib.config.animation = true;
	game.online = true;
	game.ws = {
		send(wire) {
			const [method, result] = JSON.parse(wire);
			if (method !== "result" || !currentTicket || result?.ticket !== currentTicket || !Number.isInteger(result.index)) return;
			notify("result", { ticket: currentTicket, index: result.index });
		},
	};
	lib.configOL = { mode: lib.config.mode, number: size };
	lib.playerOL = {};
	lib.cardOL = {};
	lib.vcardOL = {};
	ui.create.players(size);
	ui.create.me();
	game.finishCards();
	players = game.players.slice();
	// 对局设置交给外层房间，跳过不适用的本地武将包菜单。
	ui.create.menu = () => {};
	lib.init.onfree();
	ui.system.show();
	ui.auto?.hide();
	ui.roundmenu?.hide();
	window.onkeydown = null;
	window.addEventListener("keydown", keyboard, true);
	window.addEventListener(
		"pointermove",
		e => {
			cursor = { x: e.clientX, y: e.clientY };
		},
		true
	);
	document.documentElement.addEventListener("pointerleave", () => {
		cursor = null;
	});
	window.addEventListener("resize", () => requestAnimationFrame(() => ui.updatehl()));
	statusLine = ui.create.div(".pd-status", ui.arena);
	skillLine = ui.create.div(".pd-skill", ui.create.div(".pd-notices", ui.arena));
	directionLine = ui.create.div(".pd-direction", skillLine.parentNode);
	phaseLine = ui.create.div(".pd-phase", ui.window);
	window.addEventListener("click", inspectPlayer, true);
	window.addEventListener(
		"contextmenu",
		e => {
			const candidate = e.target.closest(".pd-draft [data-choice], .pd-draft [data-preview], .handcards .card[data-tairan]");
			const n = bySeat(e.target);
			if (!candidate && !n) return;
			e.preventDefault();
			e.stopImmediatePropagation();
			openIntro(candidate || player(n), e);
		},
		true
	);
	window.addEventListener("message", e => {
		if (e.source !== parent || e.origin !== location.origin) return;
		if (e.data.type === "reconnect") {
			closeIntro();
			cancelChoice();
			currentTicket = undefined;
		}
		if (e.data.type === "state") {
			const first = !state;
			try {
				render(e.data);
				if (first) notify("painted");
			} catch (err) {
				console.error(err);
				notify("problem", { text: String(err) });
			}
		}
		if (e.data.type === "shortcut" && document.documentElement.matches(":hover")) throwAtCursor(e.data.index);
		if (e.data.type === "pile" && state) showPile(e.data);
		if (e.data.type === "emotion" && state) {
			const { to, from, index } = e.data;
			player(from).$throwEmotion(player(to), names[index]);
		}
	});
	notify("ready");
}
const size = [2, 3, 4, 8].includes(Number(location.hash.slice(1))) ? Number(location.hash.slice(1)) : 8;
const mode = { 2: "single", 3: "doudizhu", 4: "versus", 8: "identity" }[size];
lib.configprefix = "pd_online_" + mode + "_";
lib.onprepare.push(() => {
	lib.config.mode = mode;
	lib.config.mode_config[mode] = { ...lib.config.mode_config.global, ...lib.config.mode_config[mode] };
});
// 原生客户端的 10 秒重置提示在远程载入时会遮住仍可操作的房间。
lib.init.reset = () => notify("slow");
game.checkFile = (file, cb) => cb(-1);
game.getFileList = (path, cb) => cb([], []);
lib.arenaReady.push(() => {
	lib.config.version = lib.version;
	lib.init.start = async (event, trigger, player) => {
		setup();
		await game.createEvent("game", false).setContent(lib.init.startOnline);
	};
});
boot().catch(error => {
	console.error(error);
	notify("problem", { text: String(error) });
});
