import { lib, game, get, ui, _status } from "noname";

export default {
	tao_zhujian: {
		trigger: {
			player: "loseAfter",
			global: ["equipAfter", "addJudgeAfter", "gainAfter", "loseAsyncAfter", "addToExpansionAfter"],
		},
		frequent: true,
		filter(event, player) {
			return (event.name === "equip" && event.player === player && event.cards?.some(card => get.position(card) === "e")) || event.getl(player)?.es?.length > 0;
		},
		prompt2: "摸一张牌",
		async content(event, trigger, player) {
			await player.draw();
		},
		group: "tao_zhujian_draw",
		subSkill: {
			draw: {
				trigger: { player: "phaseDrawBegin1" },
				filter(event, player) {
					return !event.numFixed;
				},
				prompt2: "改为亮出牌堆顶的四张牌，获得其中一个类别的所有牌",
				check(event) {
					return event.num <= 2;
				},
				async content(event, trigger, player) {
					trigger.changeToZero();
					const cards = get.cards(4);
					await game.cardsGotoOrdering(cards);
					await player.showCards(cards, "筑舰");
					const types = [...new Set(cards.map(card => get.type2(card)))];
					const groups = types.map(type => cards.filter(card => get.type2(card) === type));
					const scores = groups.map(group => get.value(group, player, "raw"));
					const { index } = await player
						.chooseControl({
							controls: types.map(type => get.translation(type) + "牌"),
							prompt: "筑舰：选择获得的牌类别",
							choiceList: groups.map(group => get.translation(group)),
							choice: scores.indexOf(Math.max(...scores)),
							ai: () => _status.event.choice,
						})
						.forResult();
					const gain = groups[index].filterInD("o");
					if (gain.length) await player.gain({ cards: gain, animate: "gain2" });
				},
			},
		},
	},
	tao_zhixia: {
		enable: "phaseUse",
		position: "he",
		filter(event, player) {
			return player.hasCard(card => lib.skill.tao_zhixia.filterCard(card, player), "he") && player.hasUseTarget({ name: "sha", nature: "fire", isCard: true }, false);
		},
		filterCard(card, player) {
			return get.type(card) === "equip" && lib.filter.cardDiscardable(card, player, "tao_zhixia");
		},
		filterTarget(card, player, target) {
			return player.canUse({ name: "sha", nature: "fire", isCard: true }, target, false);
		},
		check(card) {
			return 8 - get.value(card);
		},
		async content(event, trigger, player) {
			await player.useCard({ card: { name: "sha", nature: "fire", isCard: true }, targets: [event.target], addCount: false });
		},
		ai: {
			order: 7,
			result: {
				target(player, target) {
					return get.effect(target, { name: "sha", nature: "fire" }, player, target);
				},
			},
		},
		group: "tao_zhixia_change",
		subSkill: {
			change: {
				trigger: { source: "damageSource" },
				filter(event, player) {
					if (!event.hasNature("fire")) return false;
					const phase = event.getParent(evt => lib.phaseName.includes(evt.name), true);
					const turn = phase?.getParent("phase", true);
					if (!turn || turn.num + 1 >= turn.phaseList.length) return false;
					// 连环传导逐人结算，每个阶段只在累计伤害首次达到三点时询问。
					const damage = player.getHistory("sourceDamage", evt => evt.hasNature("fire") && evt.getParent(parent => lib.phaseName.includes(parent.name), true) === phase, event);
					const total = damage.reduce((sum, evt) => sum + evt.num, 0);
					return total >= 3 && total - event.num < 3;
				},
				async cost(event, trigger, player) {
					const turn = trigger.getParent("phase");
					const target = turn.player;
					const next = turn.phaseList[turn.num + 1].split("|")[0];
					const result = await player
						.chooseControl({
							controls: ["摸牌阶段", "出牌阶段", "cancel2"],
							prompt: "直下：将" + get.translation(target) + "的下个阶段（" + get.translation(next) + "）改为",
							choice: get.attitude(player, target) > 0 ? (target.countCards("h") > 3 ? 1 : 0) : 2,
							ai: () => _status.event.choice,
						})
						.forResult();
					event.result = { bool: result.index === 0 || result.index === 1, cost_data: result.index === 0 ? "phaseDraw" : "phaseUse" };
				},
				async content(event, trigger, player) {
					const turn = trigger.getParent("phase");
					turn.phaseList[turn.num + 1] = event.cost_data + "|tao_zhixia";
					game.log(turn.player, "的下一个阶段改为", "#y" + get.translation(event.cost_data));
				},
			},
		},
	},
	tao_tuchen: {
		trigger: { global: "phaseUseBegin" },
		round: 1,
		logTarget: "player",
		check(event, player) {
			return get.attitude(player, event.player) > 0;
		},
		async content(event, trigger, player) {
			const cards = get.cards(3);
			const target = trigger.player;
			const { links } = await player
				.chooseButton({
					createDialog: ["图谶：交给" + get.translation(target) + "一张牌", cards],
					forced: true,
					ai(button) {
						const target = _status.event.getTrigger().player;
						return get.sgn(get.attitude(get.player(), target)) * get.value(button.link, target);
					},
				})
				.forResult();
			const rest = cards.filter(card => !links.includes(card));
			await target.gain({ cards: links, animate: "draw" });
			if (rest.length === 2) {
				const result = await player
					.chooseButton({
						createDialog: ["图谶：选择放在牌堆最上方的牌", rest],
						forced: true,
						ai: button => get.value(button.link),
					})
					.forResult();
				if (result.links[0] === rest[1]) rest.reverse();
			}
			if (rest.length) await game.cardsGotoPile(rest.reverse(), "insert");
		},
	},
	tao_zhiyu: {
		trigger: { global: "useCard" },
		logTarget: "player",
		filter(event, player) {
			return event.player.isIn() && !player.hasSkill("tao_zhiyu_used");
		},
		check(event, player) {
			return get.attitude(player, event.player) < 0;
		},
		async content(event, trigger, player) {
			const cards = get.cards(1);
			await game.cardsGotoOrdering(cards);
			await player.showCards(cards, "知喻");
			if (get.color(cards[0]) === get.color(trigger.card)) {
				await trigger.player.gain({ cards, animate: "gain2" });
			} else {
				player.addTempSkill("tao_zhiyu_used", { player: "phaseBegin" });
				await trigger.player.loseHp(1);
			}
		},
		subSkill: {
			used: {
				charlotte: true,
				mark: true,
				marktext: "喻",
				intro: { content: "知喻失效至下回合开始" },
			},
		},
	},
	tao_nongchao: {
		trigger: { player: "damageBegin3", source: "damageBegin1" },
		locked(skill, player) {
			return !player?.awakenedSkills.includes("tao_qishi");
		},
		filter(event, player) {
			return event.player !== event.source && event.source?.isIn() && event.player.isIn() && event.player.countCards("h") !== event.source.countCards("h");
		},
		async cost(event, trigger, player) {
			const other = trigger.source === player ? trigger.player : trigger.source;
			if (!player.awakenedSkills.includes("tao_qishi")) {
				event.result = { bool: true, targets: [player] };
				return;
			}
			event.result = await player
				.chooseTarget({
					prompt: "弄潮：将你或" + get.translation(other) + "的手牌数调整至与另一方相同",
					prompt2: "最多摸或弃" + player.maxHp + "张手牌",
					filterTarget(card, player, target) {
						const damage = _status.event.getTrigger();
						return target === damage.player || target === damage.source;
					},
					ai(target) {
						const damage = _status.event.getTrigger();
						const other = target === damage.source ? damage.player : damage.source;
						return get.attitude(get.player(), target) * Math.sign(other.countCards("h") - target.countCards("h"));
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const target = event.targets[0];
			const other = target === trigger.source ? trigger.player : trigger.source;
			const awakened = player.awakenedSkills.includes("tao_qishi");
			const count = target.countCards("h");
			const delta = other.countCards("h") - count;
			if (delta > 0) {
				const num = Math.min(delta, awakened ? player.maxHp : 5 - count);
				if (num > 0) await target.draw(num);
			} else if (delta < 0) {
				await target.chooseToDiscard({ position: "h", forced: true, selectCard: Math.min(-delta, awakened ? player.maxHp : count) });
			}
		},
		marktext: "潮",
		intro: { name: "潮", content: "expansion", markcount: "expansion" },
		onremove(player, skill) {
			const cards = player.getExpansions(skill);
			if (cards.length) player.loseToDiscardpile({ cards });
		},
		group: "tao_nongchao_discard",
		subSkill: {
			discard: {
				trigger: { player: "loseAfter", global: "loseAsyncAfter" },
				forced: true,
				locked(skill, player) {
					return !player?.awakenedSkills.includes("tao_qishi");
				},
				filter(event, player) {
					return event.type === "discard" && event.getl(player)?.cards2?.filterInD("d").length > 0;
				},
				async content(event, trigger, player) {
					const cards = trigger.getl(player).cards2.filterInD("d");
					await player.addToExpansion({ cards, animate: "gain2", gaintag: ["tao_nongchao"] });
				},
			},
		},
	},
	tao_qishi: {
		trigger: { player: ["phaseBegin", "phaseEnd"] },
		juexingji: true,
		forced: true,
		skillAnimation: true,
		animationColor: "wood",
		filter(event, player) {
			return player.getExpansions("tao_nongchao").length > player.hp;
		},
		async content(event, trigger, player) {
			player.awakenSkill("tao_qishi");
			await player.loseMaxHp(1);
			await player.addSkills("tao_futao");
		},
		derivation: "tao_futao",
	},
	tao_futao: {
		enable: "phaseUse",
		usable: 1,
		filter(event, player) {
			return player.getExpansions("tao_nongchao").length >= Math.max(1, player.countCards("h")) && player.hasUseTarget("juedou");
		},
		chooseButton: {
			dialog(event, player) {
				return ui.create.dialog("覆涛：选择" + Math.max(1, player.countCards("h")) + "张“潮”当【决斗】使用", player.getExpansions("tao_nongchao"), "hidden");
			},
			select() {
				const num = Math.max(1, get.player().countCards("h"));
				return [num, num];
			},
			check(button) {
				return 10 - get.value(button.link);
			},
			backup(links) {
				return {
					cards: links,
					position: "x",
					selectCard: -1,
					filterCard(card) {
						return lib.skill.tao_futao_backup.cards.includes(card);
					},
					viewAs: { name: "juedou" },
				};
			},
			prompt: () => "覆涛：选择【决斗】的目标",
		},
		ai: {
			order: 4,
			result: { player: player => player.getUseValue("juedou") },
		},
	},
	tao_jingce: {
		trigger: { global: "phaseUseBegin" },
		filter(event, player) {
			return event.player !== player && player.countCards("h") > 0;
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseCard({
					position: "h",
					prompt: "精策：扣置一张手牌，预测" + get.translation(trigger.player) + "此阶段的首张牌（颜色或类别相同、未使用牌均成功）",
					ai: card => 6 - get.value(card),
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const cards = event.cards;
			// 扣置期间不公开牌面，也不将其计入“策”。结算绑定到这一次出牌阶段。
			await player.lose({ cards, position: ui.special, toStorage: true });
			trigger.insertAfter(
				async (event, trigger, player) => {
					const { cards, phase } = event;
					const first = phase.player.getHistory("useCard", evt => evt.getParent("phaseUse", true) === phase)[0];
					if (player.isIn()) await player.showCards(cards, "精策");
					if (!player.isIn() || (first && get.color(first.card) !== get.color(cards[0]) && get.type2(first.card) !== get.type2(cards[0]))) {
						await game.cardsDiscard(cards);
						return;
					}
					await player.addToExpansion({ cards, animate: "gain2", gaintag: ["tao_jingce"] });
					if (!player.isIn()) return;
					// 额外出牌阶段的使用者不一定是当前回合角色。
					const target = _status.currentPhase;
					if (target?.isIn() && target.countDiscardableCards(player, "he")) {
						const { index } = await player
							.chooseControl({
								controls: ["摸一张牌", "弃置" + get.translation(target) + "一张牌"],
								prompt: "精策：请选择一项",
								choice: get.attitude(player, target) < 0 ? 1 : 0,
								ai: () => _status.event.choice,
							})
							.forResult();
						if (index === 1) {
							await player.discardPlayerCard({ target, position: "he", forced: true });
							return;
						}
					}
					await player.draw();
				},
				{ player, cards, phase: trigger }
			);
		},
		marktext: "策",
		intro: { name: "策", content: "expansion", markcount: "expansion" },
		onremove(player, skill) {
			const cards = player.getExpansions(skill);
			if (cards.length) player.loseToDiscardpile({ cards });
		},
	},
	tao_yusui: {
		trigger: { player: "phaseJieshuBegin" },
		async cost(event, trigger, player) {
			event.result = await player.chooseBool({ prompt: "御绥：是否摸两张牌并将一张手牌加入“策”？集齐四种花色后可立即使用。", choice: true }).forResult();
		},
		async content(event, trigger, player) {
			await player.draw(2);
			if (!player.isIn()) return;
			if (player.countCards("h")) {
				const picked = await player
					.chooseCard({
						prompt: "御绥：将一张手牌加入“策”",
						position: "h",
						forced: true,
						ai(card) {
							const same = get
								.player()
								.getExpansions("tao_jingce")
								.some(c => get.suit(c) === get.suit(card));
							return (same ? 10 : 20) - get.value(card);
						},
					})
					.forResult();
				if (picked.cards?.length) await player.addToExpansion({ cards: picked.cards, source: player, animate: "give", gaintag: ["tao_jingce"] });
			}
			// 新放入的牌可以补齐最后一种花色，已有四种花色也要先完成摸牌和入策。
			const cards = player.getExpansions("tao_jingce");
			if (!player.isIn() || !lib.suit.every(suit => cards.some(card => get.suit(card) === suit))) return;
			const payment = await player
				.chooseButton({
					createDialog: ["御绥：将每种花色各一张“策”置入弃牌堆，然后摸四张牌或造成伤害（取消则保留“策”）", cards],
					selectButton: 4,
					complexSelect: true,
					filterButton(button) {
						const suit = get.suit(button.link);
						return lib.suit.includes(suit) && !ui.selected.buttons.some(b => get.suit(b.link) === suit);
					},
					ai: () => 1,
				})
				.forResult();
			if (!payment.bool) return;
			await player.loseToDiscardpile({ cards: payment.links });
			if (!player.isIn()) return;
			const result = await player
				.chooseTarget({
					prompt: "御绥：对至多两名角色各造成1点伤害，或取消并摸四张牌",
					selectTarget: [1, 2],
					ai(target) {
						const player = get.player();
						return get.damageEffect(target, player, player);
					},
				})
				.forResult();
			if (!result.bool) await player.draw(4);
			else {
				player.line(result.targets, "green");
				for (const target of result.targets.sortBySeat()) {
					if (target.isIn()) await target.damage({ source: player, num: 1 });
				}
			}
		},
	},
	tao_yuezhen: {
		trigger: { global: "useCardAfter" },
		locked: false,
		filter(event, player) {
			if (event.card.name !== "sha" || (event.player !== player && !event.targets.includes(player))) return false;
			if (!event.cards.length || event.cards.filterInD("od").length !== event.cards.length) return false;
			// 以实体牌区分本回合的各张杀，不能重复收回同一张牌。
			const first = game.getGlobalHistory("useCard", evt => evt.card.name === "sha" && evt.cards.some(card => event.cards.includes(card)))[0];
			return first === event && player.hasCard(card => get.color(card, player) === get.color(event.card) && lib.filter.cardDiscardable(card, player, "tao_yuezhen"), "he");
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseToDiscard({
					prompt: "钺镇：弃置一张同色牌，获得" + get.translation(trigger.cards),
					position: "he",
					filterCard(card, player) {
						return get.color(card, player) === get.color(_status.event.getTrigger().card);
					},
					ai: card => 6 - get.value(card),
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const cards = trigger.cards.filterInD("od");
			if (cards.length) await player.gain({ cards, animate: "gain2", gaintag: ["tao_yuezhen"] });
		},
		mod: {
			ignoredHandcard(card) {
				if (card.hasGaintag("tao_yuezhen")) return true;
			},
			cardDiscardable(card, player, name) {
				if (name === "phaseDiscard" && card.hasGaintag("tao_yuezhen")) return false;
			},
			cardUsable(card) {
				if (card.cards?.some(c => c.hasGaintag("tao_yuezhen"))) return Infinity;
			},
		},
		group: "tao_yuezhen_nocount",
		subSkill: {
			nocount: {
				inherit: "nocount",
				filter(event, player) {
					return event.addCount !== false && player.hasHistory("lose", evt => (evt.relatedEvent || evt.getParent()) === event && Object.values(evt.gaintag_map).flat().includes("tao_yuezhen"));
				},
			},
		},
	},
	tao_fujie: {
		enable: "phaseUse",
		limited: true,
		skillAnimation: true,
		animationColor: "wood",
		filterTarget(card, player, target) {
			return player.canUse("juedou", target);
		},
		async content(event, trigger, player) {
			player.awakenSkill("tao_fujie");
			await player.useCard({ card: { name: "juedou", isCard: true }, targets: [event.target] });
			if (player.isIn()) player.addTempSkill("tao_fujie_loss", "phaseAfter");
		},
		ai: {
			order: 9,
			result: { target: (player, target) => get.effect(target, { name: "juedou" }, player, target) },
		},
		subSkill: {
			loss: {
				trigger: {
					player: "loseAfter",
					global: ["equipAfter", "addJudgeAfter", "gainAfter", "loseAsyncAfter", "addToExpansionAfter"],
				},
				charlotte: true,
				forced: true,
				filter(event, player) {
					return event.getl(player)?.cards2?.some(card => get.name(card, player) === "sha");
				},
				async content(event, trigger, player) {
					await player.draw();
					player.addTempSkill("tao_fujie_damage", "phaseAfter");
					player.addMark("tao_fujie_damage", 1);
				},
			},
			damage: {
				trigger: { source: "damageBegin1", player: "damageBegin3" },
				charlotte: true,
				forced: true,
				marktext: "节",
				intro: { content: "下一次造成或受到的伤害+#" },
				onremove: true,
				async content(event, trigger, player) {
					trigger.num += player.countMark("tao_fujie_damage");
					player.removeSkill("tao_fujie_damage");
				},
			},
		},
	},
};
