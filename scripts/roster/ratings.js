import { available } from "./rules.js";

// 以本表八人身份局为范围，同档内按原表顺序展示。
const tiers = new Map([
	[0, "ol_lusu re_xunyou re_jiaxu"],
	[0.5, "shen_luxun duanwei re_bulianshi re_chengong re_liuchen re_sunxiu chenlin caopi re_huanggai bert_zhaoyun"],
	[1, "re_liubei re_sunquan ol_liushan caorui re_diaochan re_lidian re_guojia re_sunshangxiang re_yuanshao re_huangzhong ol_zhurong re_fazheng xin_masu re_jushou liuxie maliang zhugejin luzhi caoxing shen_zhouyu guanyinping shen_zhaoyun bert_guanyu"],
	[1.5, "re_caocao re_sunce re_zhangjiao re_guanyu re_zhaoyun re_lvmeng re_luxun caoren xunyu wangji haozhao luji yuanshu zhugezhan ol_xiahouyuan re_taishici ol_sp_zhugeliang ol_xuhuang xin_handang liufeng xin_liru re_zhuran re_gongsunyuan qinmi caoang dongyun xf_yiji panjun shamoke quyi sp_liuqi yj_qiaozhou mayunlu zhangxingcai zhugeke liuhong sp_machao ol_dingyuan re_wenpin shen_liubei shen_lvmeng shen_lvbu"],
	[2, "re_zhenji re_huaxiong ol_pangtong ol_dianwei ol_sunjian ol_dengai caochong re_guanping chenqun wuyi guyong re_guotufengji xushi buzhi beimihu re_panfeng jianggan sp_zhaoyun cenhun"],
	[2.5, "wangping jikang re_lvbu re_xiahoudun sunliang ol_dongzhuo zhangzhang ol_jiangwei zhangsong zhongyao lingcao zhoufang yanrou"],
	[3, "caozhi zhuhuan zhuzhi sp_jiangwei"],
	[3.5, "liubei"],
	[4, "luxun"],
	// 未经对局评估的新版本保留在将池，不沿用旧版的梯度。
	["待评级", "xin_lingtong tao_wangjun tao_zhangyu tao_sunce tao_guohuai tao_lvju"],
]);
const notes = {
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
	liubei: "切换自界刘备。仁德能集中团队资源，在手牌不多时可选择的进攻手段较少。",
	luxun: "切换自界陆逊。连营需要打空手牌，能否连续过牌受手牌结构影响很大。",
};
const ratings = new Map();
for (const [value, ids] of tiers) {
	for (const id of ids.split(" ")) {
		if (ratings.has(id)) throw new Error("重复评级 " + id);
		ratings.set(id, value);
	}
}
for (const r of available) {
	if (!ratings.has(r.id)) throw new Error("需评定新加入的武将 " + r.id);
	r.tier = ratings.get(r.id);
	r.note = notes[r.id] || "";
}
export { available };
