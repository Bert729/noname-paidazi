import { available } from "./rules.js";

// 以本表八人身份局为范围，同档内按原表顺序展示。
const tiers = new Map([
	[0, "ol_lusu re_xunyou re_jiaxu zhaoyǎn jsrg_zhaoyun"],
	[0.5, "shen_luxun duanwei re_bulianshi re_chengong re_liuchen re_sunxiu chenlin caopi re_huanggai bert_zhaoyun tao_wangjun tao_zhangyu xizhicai jin_simazhao clan_xunchen clan_yangbiao clan_yangci re_liru jsrg_liubei ol_yuanshao"],
	[1, "re_liubei re_sunquan ol_liushan caorui re_diaochan re_lidian re_guojia re_sunshangxiang re_huangzhong ol_zhurong re_fazheng re_jushou liuxie maliang zhugejin luzhi caoxing shen_zhouyu guanyinping shen_zhaoyun bert_guanyu xin_lingtong tao_lvju ol_xunyu sunhong sp_menghuo xuangongzhu jin_simashi clan_zhongyu clan_wangyun re_chunyuqiong dc_zhaotongzhaoguang re_dengzhi caomao huanfan re_zhangsong re_guyong"],
	[1.5, "re_caocao re_sunce re_zhangjiao re_guanyu re_zhaoyun re_lvmeng re_luxun caoren wangji haozhao luji yuanshu zhugezhan ol_xiahouyuan re_taishici ol_sp_zhugeliang ol_xuhuang xin_handang liufeng re_zhuran re_gongsunyuan qinmi caoang dongyun xf_yiji panjun shamoke quyi sp_liuqi yj_qiaozhou mayunlu zhangxingcai zhugeke liuhong sp_machao ol_dingyuan re_wenpin shen_liubei shen_lvmeng shen_lvbu tao_sunce tao_guohuai re_liufeng re_jianyong caoxi wangguan quhuang caoshuang duyu zhongyan zhangyì jsrg_machao re_masu dc_chenqun"],
	[2, "re_zhenji re_huaxiong ol_pangtong ol_dianwei ol_sunjian ol_dengai re_guanping re_guotufengji xushi buzhi beimihu re_panfeng jianggan sp_zhaoyun cenhun ol_mengda weiguan dc_caozhi re_caochong re_zhuhuan re_wuyi re_zhongyao"],
	[2.5, "wangping jikang re_lvbu re_xiahoudun sunliang ol_dongzhuo zhangzhang ol_jiangwei lingcao zhoufang yanrou re_zhonghui re_zhuzhi"],
	[3, "sp_jiangwei"],
	[4, "luxun"],
]);
const notes = {
	ol_yuanshao: "乱击能少选一个目标，连续放【万箭齐发】时可以保护最危险的队友。主公位还能消耗「裔」补牌，但同时有多名队友残血时仍要慎放。",
	dc_caozhi: "落英能捡到多人弃置的梅花牌。酒诗让你喝酒后到下个回合结束都能多出一张【杀】，但靠翻面喝酒时，若没人打你帮你翻回来，就会错过下个回合。",
	re_masu: "散谣能同时打多名体力并列最高的敌人，再用制蛮把其中的伤害换成拆牌。首轮满血目标多，后期只有一人体力最高时，选择会少很多。",
	re_caochong: "称象凑到十三点能复原武将牌，适合在仁心翻面保护队友后再争取行动机会。仁心要留装备，称象又要挨打，敌方可以绕过你先压其他人。",
	dc_chenqun: "品第可以选自己，先用一张牌让敌人弃牌，再把后面的两三张摸牌留给自己或队友。指定受伤角色会切换自己的连环状态，横置时还能靠法恩补牌。",
	re_zhuhuan: "手牌最多时能一起跳过判定和摸牌，避开【乐不思蜀】并为平寇多攒一个目标。少选目标还可拆装备，但如果为了打伤害连出牌阶段也跳过，手里的好牌就派不上用场。",
	re_zhangsong: "献图给两张牌后，队友只需在出牌阶段造成伤害，你就能保住体力。选即将集火的队友送【杀】或伤害锦囊，自己的回合再用强识补牌。",
	re_wuyi: "先用装备和锦囊缩短距离，接近全场后再给单目标牌追加目标、强命或摸牌。摸牌在伤害结算开始时触发，但八人局前期往往要先用掉好几张牌才够得到全场。",
	re_guyong: "慎行每个出牌阶段第一次直接摸牌，第二次弃一摸一。留同色手牌到结束阶段，秉壹就能给多名队友补牌。手牌颜色难凑时，要权衡弃牌和分牌人数。",
	re_zhongyao: "活墨只限制自己转化过的牌名，先用手里的【桃】后仍能再转化一张救人。要预留黑色非基本牌，也要留意放到牌堆顶的牌会被谁摸走。",
	re_zhuzhi: "安国适合救手牌少、体力低的队友。若两人合计拿齐摸牌、回复和装备三项收益，还能重铸手里的闲牌。八人局各项最低值经常分散在不同角色身上。",
	bert_zhaoyun: "每个回合都能用龙胆争取一次基本牌。涯角让你看过双方点数再换牌，还能安排下两张摸牌。起手点数低或无人可拼时要留好防御牌。",
	bert_guanyu: "红牌出杀后可接黑牌决斗或火攻。义绝能用体力换一次跨距离追击，也能通过回复伤者切回需要的武圣状态。连续卖血时要留意下家的威胁。",
	cenhun: "极奢能降低本回合手牌上限来补牌，适合当回合打出大量手牌。空手横置角色前，要防范链祸带来的火焰伤害。",
	ol_lusu: "好施补队友牌，缔盟能直接交换两人的手牌。敌方刚蓄好爆发牌、己方有人空手时，收益尤其大。",
	re_xunyou: "奇策能把零散手牌换成最需要的锦囊。残局找伤害，前期找群体锦囊或拆关键牌，身份适应性好。",
	re_jiaxu: "完杀能截断救援，乱武在多人局里容易制造连续击杀。等队友有防御牌再发动，能少伤自己人。",
	shen_luxun: "军略可以在攻防两端积累，摧克和绽火能把一次机会转成大范围拆牌和伤害。",
	caopi: "只评主公位。放逐能打断敌方核心的下轮行动，行殇在首名阵亡者出现后补充资源。要防止敌人不碰主公、先清忠臣。",
	sunliang: "只评主公位。溃诛能借弃牌调整局面，立军的收益取决于场上的吴势力队友。",
	re_bulianshi: "安恤能同时拆对面的牌、补队友的牌，自己也常能摸牌。追忆使对手处理你时还要考虑后续收益。",
	re_huanggai: "苦肉与诈降把体力换成当回合的爆发。先看距离和后续出杀机会，再决定是否压低体力。",
	re_zhaoyun: "龙胆扩大有效手牌范围，涯角让回合外响应有机会补牌。防守稳，通常要队友负责破局。",
	re_huangzhong: "烈弓可借点数解决距离，并按手牌和体力触发强命、加伤。此处使用只有烈弓的版本。",
	shen_zhaoyun: "绝境配合龙魂，能用较少手牌完成防御和救援。主动压制依赖花色与距离。",
	sp_zhaoyun: "切换自界赵云。冲阵能削减对手手牌，适合对方需要频繁出杀、出闪的局面。",
	sp_jiangwei: "切换自界姜维。困奋能补牌但持续消耗体力，需要队友保护或提前安排觉醒。",
	luxun: "切换自界陆逊。连营需要打空手牌，能否连续过牌受手牌结构影响很大。",
	xin_lingtong: "勇进把敌方装备挪给队友，再移走自己的装备，就能接旋风拆牌并补伤害。坐后位时场上装备多，第一轮就有机会打掉关键防具。",
	tao_wangjun: "先穿装备，再用直下把它弃掉，筑舰能在进出装备区时各补一张。火杀能越过前排追击残血，遇到铁索连环更容易打满三点火伤，把弃牌阶段换成摸牌或出牌。",
	tao_zhangyu: "用图谶把能马上出的牌交给队友，再安排牌顶颜色，知喻就有机会连续补牌。也能留一张异色牌让敌人直接掉血，绕开受伤技，代价是知喻要等到自己回合才恢复。",
	tao_sunce: "先打空手牌再伤到手牌多的敌人，弄潮能一次补回数张。觉醒前对手也能用最后一张手牌进攻逼你弃牌，攒够「潮」后才能反过来压低对方手牌。",
	tao_guohuai: "精策扣下基本牌容易对上首张【杀】，但猜错会白丢一张。御绥能在结束阶段稳定补手牌并凑缺的花色，集齐四色后可以分别对两名敌人补刀。",
	tao_lvju: "用同色牌换回结算过的【杀】，就能攒下不占手牌上限的追击牌。先用赴节决斗，再连续出杀，既能补牌又能加伤。若被反击，累积的加伤也可能落到自己身上。",
	ol_xunyu: "驱虎赢了能借敌人的攻击范围补刀，输了也能靠节命给空手队友补牌。阵亡时还有一次节命，但残血时主动拼点也可能让己方少一个行动回合。",
	re_liufeng: "准备阶段就能取走两人的牌，适合拆防具、断距离或拿走最后一张手牌。逆多于体力时能拿来出杀，但附近敌人也能花两张逆杀你，先看座次再决定取几张。",
	re_jianyong: "大点数起手时，巧说配合纵适可以连续拼点，顺便拿走对方的牌。一张【过河拆桥】能拆两人，拼输却会直接结束出牌阶段，救命牌要先用。",
	caoxi: "手上有多张【杀】时，先出装备和锦囊，用刚述补距离和次数就能集中进攻。若把收益全押在下轮摸牌上，回合外出【闪】抵消【杀】就会清空积累。",
	wangguan: "黑牌充足时，谬焰能跨距离火攻并拿走展示过的手牌，适合追击横置目标。缺少对应花色就容易耗牌落空，阴面失手还会停用到本轮结束。",
	xizhicai: "先辅选经常受伤又有回复能力的角色，筹策配合天妒就能反复拿判定牌、拆牌或补牌。两人一起吃到群体伤害时也会连掉体力，三血开局尤其怕集火。",
	sunhong: "谮润能把摸牌换成拿对手的手牌或装备，优先拆掉关键武器，即使对方选择补牌也难立刻恢复距离。手牌用尽后再找装备多的角色发动险诐，可以接着出牌。",
	quhuang: "队友打出最后一张【闪】时，切谏能让双方各补一张，还能顺手清掉延时锦囊。队友习惯留牌时触发少，自己的装备被拆又可能遭遇泥首换走整手牌。",
	zhaoyǎn: "同协把三人的【杀】集中到同一个目标，远位队友也能接着追击。反贼容易合力压主公，忠臣又能替主公挡下致命伤害。首轮身份没看清时，宁可少选一人。",
	ol_mengda: "同势力角色单摸一张牌时，苟得可以补一刀或拆一张手牌。普通摸两张并不能触发这一项，同势力角色少、又缺少单摸技能时，整轮可能出手很少。",
	sp_menghuo: "蛮王弃牌能补牌回血，叛侵还能把这些弃牌变成【南蛮入侵】。八人局第一轮能逼出许多【杀】，但也会消耗队友的防牌，主公残血时忠臣尤其要慎用。",
	caoshuang: "打出伤害后，擅专能拿目标的红牌当【乐不思蜀】，压住即将行动的敌人。没打中还能在结束阶段补牌。托孤要等有人阵亡，拿到什么技能也由对方决定。",
	weiguan: "把手牌数留在比体力多一张的位置，回合外打出【闪】就能靠忠允补牌或拆牌。神品能改关键判定，但要备好反色牌，面对直接爆发不容易调好手牌数。",
	xuangongzhu: "齐眉选手牌数接近、回合外常出牌的队友，双方能在多人的回合里互相补牌。追姬可以主动调节体力和手牌，若下家准备集火，摸两张后失去体力就很危险。",
	duyu: "三陈先找手牌多、装备齐的队友，便于各弃一张基本牌、锦囊和装备，再帮下一人换牌。首轮发动三次，下一轮就能觉醒，用破竹连续进攻。",
	jin_simazhao: "筹伐若展示出装备牌或锦囊，就能把目标手里的【闪】和【桃】变成【杀】，方便全队追击。昭然再按花色补牌或拆牌，代价是对手也看得见你留了什么。",
	jin_simashi: "夷灭能把一次普通伤害放大到让满血敌人濒死，适合等敌方缺桃时出手。若有人救回目标，后续还会返还体力。泰然补的体力也要在下个出牌阶段偿还。",
	zhongyan: "博览每次给三个技能可选，能根据场面找拆牌或补牌手段。队友还可以卖血借技能，但选项随机，遇到急需救场的回合未必拿得到合适的技能。",
	clan_xunchen: "三恇优先找受伤、场上有牌又握着大量手牌的敌人，一次就能让他交出三张。对方能拿走你刚用过的牌，尽量别把【桃】这类救命牌送回去。",
	clan_zhongyu: "把【无中生有】排在第四张用，捷谏还能让自己多摸四张。保族提供一次自救，能撑过首轮集火。手里只有指向敌人的牌时，凑对字数也很难给己方补牌。",
	clan_yangbiao: "间难让你一进出牌阶段就多摸两张。先用完这两张，再逼敌人打出最后一张防牌，就有机会接连让敌方弃两张、己方摸两张，首轮就能拉开牌差。",
	clan_yangci: "切议先看牌顶，再选同色或同类的牌出，容易边打边补。尽量在回合内用齐四种花色，谏直就能放心多判几张分给队友。缺花色时要防雷伤。",
	clan_wangyun: "先用铭戒标记敌方核心，再对别人用【杀】或拆牌锦囊，能把他也列为目标。等他回合结束还有机会再用黑桃牌和被抵消的牌，选快要行动的人见效更快。",
	re_chunyuqiong: "开局三粮，第一次弃牌阶段就能借粮营给三名队友各送一张，尤其适合四反阵容。坐前位时身份难认，拖到残局又缺分牌对象，最怕中途被火攻烧粮。",
	dc_zhaotongzhaoguang: "翊赞能随时凑出【桃】或【闪】，自己回合发动还有青刃补牌。第三次后在回合结束时觉醒，基本牌就能一换一。首轮若连续救人，手牌会消耗得很快。",
	re_dengzhi: "简亮通常能给己方添两张牌，满血时危盟还能换走一人至多三张手牌。还牌点数之和更小时还能再拆一张，适合在队友进攻前先削弱目标。",
	caomao: "忿肆能在准备阶段直接伤到远位敌人，对方反杀命中又能触发潜龙。压到一血有机会用决讨连续进攻，但必须活到出牌阶段开始，手里要留好保命牌。",
	huanfan: "谏诤能看清敌人手里的防牌，还能先拿走并用掉一张关键牌，让队友知道该打谁。受伤后腹谋能挪走队友的延时锦囊，或让空手队友重新摸两张。",
	zhangyì: "自己回合用【杀】后，执义能在结束阶段再补一刀。别人的回合打出【闪】也能在其结束阶段补牌。多人局触发机会多，缺点是没法主动拉近距离。",
	re_zhonghui: "出牌阶段结束时留够手牌能主动攒权，觉醒后排异可以补牌或打伤害。若没人打你，想攒满三权就得少出牌，前两轮很难帮队友争到先手。",
	re_liru: "灭计先拿锦囊或逼弃牌，结束阶段再用绝策补伤害，敌人留着手牌也能成为目标。焚城能逼全场交牌，发动前要看座次，别把高额弃牌要求传给残血队友。",
	jsrg_liubei: "积善能用一点体力挡下整次酒杀伤害，还让双方摸牌。空武器栏时振鞘让【杀】结算两次，若打出伤害，还有机会让之前保护过的低血量队友回一点体力。",
	jsrg_machao: "马术让首轮更容易够到关键目标。追命可以照着对手装备的颜色来猜，逼他弃掉装备或冒险吃一刀加伤且无法响应的【杀】。没猜中时就很难连续进攻。",
	jsrg_zhaoyun: "龙临能在不同敌人的出牌阶段反复拦【杀】，镇胆又能把非基本手牌当【杀】接【决斗】，或当【桃】救人。撑到轮末最多能补五张，若过早受伤，这轮就会提前失去转化能力。",
};
const ratings = new Map();
for (const [value, ids] of tiers) {
	for (const id of ids.split(" ")) {
		if (ratings.has(id)) throw new Error("重复评级 " + id);
		ratings.set(id, value);
	}
}
for (const r of available) {
	// 新编号先同步到名单，按军八表现单独定档，避免套用同名旧将的评级。
	r.tier = ratings.get(r.id) ?? "待评级";
	if (!ratings.has(r.id)) console.warn("需评定新加入的武将 " + r.id);
	r.note = notes[r.id] || "";
}
export { available };
