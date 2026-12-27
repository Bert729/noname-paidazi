import { lib, game, get, ui, _status } from "noname";

export default {
	bert_wusheng: {
		zhuanhuanji: true,
		mark: true,
		marktext: "☯",
		intro: {
			content(storage) {
				return storage ? "阴：黑色牌可当单目标伤害锦囊使用" : "阳：红色牌可当【杀】使用或打出";
			},
		},
		enable: ["chooseToUse", "chooseToRespond"],
		position: "hes",
		viewAs: { name: "sha" },
		viewAsFilter(player) {
			return !player.storage.bert_wusheng && player.hasCard({ color: "red" }, "hes");
		},
		filterCard(card, player) {
			return get.color(card, player) === "red";
		},
		prompt: "将一张红色牌当【杀】使用或打出，随后切换为阴",
		check(card) {
			if (get.event().name === "chooseToRespond") return 1 / Math.max(0.1, get.value(card));
			return 6 - get.value(card);
		},
		async precontent(event, trigger, player) {
			player.changeZhuanhuanji("bert_wusheng");
		},
		ai: {
			respondSha: true,
			skillTagFilter(player) {
				return lib.skill.bert_wusheng.viewAsFilter(player);
			},
		},
		group: "bert_wusheng_black",
		subSkill: {
			black: {
				enable: "chooseToUse",
				isTrick(name) {
					const info = lib.card[name];
					if (!info || info.type !== "trick" || info.notarget || info.multitarget || info.singleCard || !get.is.damageCard({ name })) return false;
					const range = get.select(info.selectTarget);
					return range[0] === 1 && range[1] === 1;
				},
				hiddenCard(player, name) {
					return !!player.storage.bert_wusheng && lib.inpile.includes(name) && lib.skill.bert_wusheng_black.isTrick(name) && player.hasCard({ color: "black" }, "hes");
				},
				choices(event, player) {
					return get.inpileVCardList(([, , name]) => lib.skill.bert_wusheng_black.isTrick(name) && event.filterCard(get.autoViewAs({ name }, "unsure"), player, event));
				},
				filter(event, player) {
					return player.storage.bert_wusheng && player.hasCard({ color: "black" }, "hes") && lib.skill.bert_wusheng_black.choices(event, player).length > 0;
				},
				chooseButton: {
					dialog(event, player) {
						return ui.create.dialog("武圣 · 阴", [lib.skill.bert_wusheng_black.choices(event, player), "vcard"], "hidden");
					},
					check(button) {
						return _status.event.player.getUseValue({ name: button.link[2] });
					},
					backup(links) {
						return {
							viewAs: { name: links[0][2] },
							position: "hes",
							filterCard(card, player) {
								return get.color(card, player) === "black";
							},
							check(card) {
								return 7 - get.value(card);
							},
							async precontent(event, trigger, player) {
								player.changeZhuanhuanji("bert_wusheng");
							},
						};
					},
					prompt(links) {
						return "将一张黑色牌当【" + get.translation(links[0][2]) + "】使用，随后切换为阳";
					},
				},
				ai: { order: 7, result: { player: 1 } },
			},
		},
	},
	bert_yijue: {
		trigger: { source: "damageBegin1" },
		async cost(event, trigger, player) {
			const target = trigger.player;
			const friendly = get.attitude(player, target) > 0;
			const choice = friendly && target.isDamaged() ? 0 : !friendly && player.hp > 2 && player.countCards("h", "sha") > 0 && _status.currentPhase === player && !player.hasSkill("bert_yijue_next") ? 1 : 2;
			const result = await player
				.chooseControl({
					prompt: "义绝：即将对" + get.translation(target) + "造成伤害",
					controls: ["回复并切换", "失去体力", "cancel2"],
					choiceList: ["令其回复1点体力，然后额外切换一次武圣状态", "你失去1点体力，使用的下一张牌无距离和次数限制"],
					choice,
					ai() {
						return _status.event.choice;
					},
				})
				.forResult();
			if (result.index === 0 || result.index === 1) {
				event.result = { bool: true, cost_data: result.index, targets: result.index === 0 ? [target] : [] };
			} else {
				event.result = { bool: false };
			}
		},
		async content(event, trigger, player) {
			if (event.cost_data === 0) {
				await trigger.player.recover(1);
				player.changeZhuanhuanji("bert_wusheng");
			} else {
				await player.loseHp(1);
				if (player.isIn()) player.addSkill("bert_yijue_next");
			}
		},
		subSkill: {
			next: {
				charlotte: true,
				mark: true,
				marktext: "义",
				intro: { content: "使用的下一张牌无距离和次数限制" },
				mod: {
					targetInRange() {
						return true;
					},
					cardUsable() {
						return Infinity;
					},
				},
				trigger: { player: "useCard1" },
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					player.removeSkill("bert_yijue_next");
					if (trigger.addCount === false) return;
					trigger.addCount = false;
					const stat = player.getStat("card");
					if (stat[trigger.card.name] > 0) stat[trigger.card.name]--;
				},
			},
		},
	},
	bert_longdan: {
		enable: ["chooseToUse", "chooseToRespond"],
		canStartCompare(player) {
			return !player.hasSkill("bert_longdan_used") && game.hasPlayer(target => player.canCompare(target));
		},
		choices(event, player) {
			return get.inpileVCardList(([type, , name, nature]) => type === "basic" && event.filterCard(get.autoViewAs({ name, nature, isCard: true }), player, event));
		},
		filter(event, player) {
			return lib.skill.bert_longdan.canStartCompare(player) && lib.skill.bert_longdan.choices(event, player).length > 0;
		},
		hiddenCard(player, name) {
			return get.type(name) === "basic" && lib.inpile.includes(name) && lib.skill.bert_longdan.canStartCompare(player);
		},
		chooseButton: {
			dialog(event, player) {
				const cards = lib.skill.bert_longdan.choices(event, player);
				const dialog = ui.create.dialog("龙胆 · 选择拼赢后使用或打出的基本牌", [cards, "vcard"], "hidden");
				// 已主动点了龙胆，只有一种合法牌时直接进入下一步。
				dialog.direct = cards.length === 1;
				return dialog;
			},
			check(button) {
				const card = { name: button.link[2], nature: button.link[3] };
				if (card.name === "shan" || card.name === "tao") return 10;
				if (_status.event.getParent().type !== "phase") return 6;
				return _status.event.player.getUseValue(card);
			},
			backup(links) {
				return {
					viewAs: { name: links[0][2], nature: links[0][3], isCard: true },
					filterCard: () => false,
					selectCard: -1,
					log: false,
					async precontent(event, trigger, player) {
						const candidates = game.filterPlayer(target => player.canCompare(target));
						let opponent = candidates[0];
						if (candidates.length > 1) {
							const choice = await player
								.chooseTarget({
									prompt: "龙胆 · 选择拼点对手",
									prompt2: "拼赢后视为使用或打出" + get.translation(event.result.card),
									forced: true,
									filterTarget(card, player, target) {
										return player.canCompare(target);
									},
									ai(target) {
										return -get.attitude(get.player(), target) / Math.sqrt(target.countCards("h"));
									},
								})
								.set("promptbar", "none")
								.forResult();
							opponent = choice.targets?.[0];
						}
						if (!opponent || !player.canCompare(opponent)) {
							event.result.cancel = true;
							return;
						}
						player.logSkill("bert_longdan", [opponent]);
						// 每回合只允许尝试一次，拼点失败也消耗次数。
						player.addTempSkill("bert_longdan_used", { global: "phaseAfter" });
						const result = await player.chooseToCompare(opponent).set("overlapRevealDelay", true).forResult();
						if (!result?.bool || !player.isIn()) event.result.cancel = true;
						if (!player.isIn() || !result?.player || !result.target || result.num1 === result.num2) return;
						const smaller = result.num1 < result.num2 ? result.player : result.target;
						if (!["o", "d"].includes(get.position(smaller, true))) return;
						const gift = await player
							.chooseTarget({
								prompt: "龙胆 · 将" + get.translation(smaller) + "交给谁？",
								prompt2: "可选自己，取消则不送牌",
								filterTarget: () => true,
								ai(target) {
									return get.attitude(get.player(), target) / (1 + target.countCards("h"));
								},
							})
							.set("promptbar", "none")
							.forResult();
						if (gift.bool && ["o", "d"].includes(get.position(smaller, true))) {
							player.line(gift.targets[0], "green");
							await gift.targets[0].gain({ cards: [smaller], animate: "gain2" });
						}
					},
				};
			},
			prompt(links) {
				return "龙胆：拼点赢后视为使用或打出【" + get.translation({ name: links[0][2], nature: links[0][3] }) + "】";
			},
		},
		ai: {
			order: 5,
			respondSha: true,
			respondShan: true,
			save: true,
			skillTagFilter(player) {
				return lib.skill.bert_longdan.canStartCompare(player);
			},
			result: { player: 1 },
		},
		subSkill: {
			used: {
				charlotte: true,
				mark: true,
				marktext: "胆",
				intro: { content: "本回合已发动过〖龙胆〗" },
			},
		},
	},
	bert_yajiao: {
		trigger: { global: "compare" },
		firstDo: true,
		forced: true,
		filter(event, player) {
			// 多人拼点会对每一对角色触发 compare，同一张亮出的牌只结算一次。
			return (event.player === player || event.target === player) && !event.bert_yajiao?.includes(player);
		},
		async content(event, trigger, player) {
			(trigger.bert_yajiao ??= []).push(player);
			const first = trigger.player === player;
			const old = first ? trigger.card1 : trigger.card2;
			await player.draw(2);
			if (!old || !["o", "d"].includes(get.position(old, true)) || !player.countCards("he")) return;
			const mine = first ? trigger.num1 : trigger.num2;
			const theirs = first ? trigger.num2 : trigger.num1;
			const score = Number.isFinite(theirs) ? "你 " + mine + " 点　对方 " + theirs + " 点" : "你 " + mine + " 点";
			const result = await player
				.chooseCard({
					position: "he",
					prompt: "涯角 · " + score,
					prompt2: "点一张牌替换" + get.translation(old) + "，取消则保留",
					ai(card) {
						const evt = _status.event.getTrigger();
						const current = evt.player === get.player() ? evt.num1 : evt.num2;
						const other = evt.player === get.player() ? evt.num2 : evt.num1;
						const number = get.number(card, get.player());
						if (number > (other ?? current) && !(current > other)) return 20 - get.value(card);
						return 0;
					},
				})
				.forResult();
			if (!result.bool) return;
			const card = result.cards[0];
			const number = get.number(card, player);
			// 新牌跟原拼点一起进入弃牌堆，避免在本技能结束时提前离开处理区。
			await player.lose({ cards: [card], position: ui.ordering, visible: true }).set("relatedEvent", trigger);
			if (get.position(card, true) !== "o") return;
			await player.gain({ cards: [old], animate: "gain2" });
			await player.showCards([card], get.translation(player) + "发动涯角，改为" + number + "点").set("delay_time", 1.2);
			if (first) {
				trigger.card1 = card;
				trigger.num1 = number;
				if (trigger.cardlist) trigger.result.player = card;
			} else {
				trigger.card2 = card;
				trigger.num2 = number;
				if (trigger.cardlist) {
					trigger.cardlist[trigger.iwhile] = card;
					trigger.result.targets[trigger.iwhile] = card;
				}
			}
		},
		group: "bert_yajiao_return",
		subSkill: {
			return: {
				trigger: { global: "chooseToCompareAfter" },
				forced: true,
				popup: false,
				filter(event, player) {
					return event.bert_yajiao?.includes(player) && player.countCards("h") > 0;
				},
				async content(event, trigger, player) {
					const hand = player.getCards("h");
					let cards = hand;
					if (hand.length >= 2) {
						// 两张时只需指定最上方的一张，避免强制全选丢失排序权。
						const onlyTwo = hand.length === 2;
						const result = await player
							.chooseCard({
								position: "h",
								selectCard: onlyTwo ? 1 : 2,
								prompt: onlyTwo ? "涯角 · 点选最上方的牌" : "涯角 · 依次点两张手牌放回牌堆顶",
								prompt2: onlyTwo ? "另一张排在它下面" : "先点的在最上方，点回第一张可重选",
								forced: true,
								ai(card) {
									return 20 - get.value(card);
								},
							})
							.set("forceAuto", true)
							.set("custom", {
								replace: {},
								add: {
									card() {
										const bar = _status.event.promptbar;
										if (!bar) return;
										const [top, second] = ui.selected.cards;
										bar.textContent = top ? "牌堆顶　" + get.translation(top) + (second ? " → " + get.translation(second) : "") : "请选择手牌";
									},
								},
							})
							.forResult();
						const picked = result?.cards ?? [];
						cards = picked.concat(hand.filter(card => !picked.includes(card))).slice(0, 2);
					}
					await player.lose({ cards, position: ui.cardPile, insert_card: true });
					game.log(player, "将" + get.cnNumber(cards.length) + "张手牌置于牌堆顶");
				},
			},
		},
	},
};
