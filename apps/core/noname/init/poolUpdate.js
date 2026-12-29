// 只升级完整沿用旧默认名单的存档。按发布日期追加差异，支持跨版本直接更新。
const revisions = [
	{
		added: [
			["ol_xunyu", "re_liufeng", "re_jianyong"],
			["caoxi", "wangguan", "xizhicai", "sunhong", "quhuang", "zhaoyǎn", "ol_mengda", "sp_menghuo", "caoshuang"],
			["weiguan", "xuangongzhu", "duyu", "jin_simazhao", "jin_simashi", "zhongyan"],
			["clan_xunchen", "clan_zhongyu", "clan_yangbiao", "clan_yangci", "clan_wangyun"],
			["re_chunyuqiong", "dc_zhaotongzhaoguang", "re_dengzhi"],
			["caomao", "huanfan"],
			["zhangyì", "re_zhonghui", "re_liru"],
			["jsrg_liubei", "jsrg_machao", "jsrg_zhaoyun"],
		].flat(),
		removed: ["xunyu", "xin_liru"],
	},
	{
		added: ["ol_yuanshao", "dc_caozhi", "re_masu", "re_caochong", "dc_chenqun", "re_zhuhuan", "re_zhangsong", "re_wuyi", "re_guyong", "re_zhongyao", "re_zhuzhi"],
		removed: ["re_yuanshao", "caozhi", "xin_masu", "caochong", "chenqun", "zhuhuan", "zhangsong", "wuyi", "guyong", "zhongyao", "zhuzhi"],
	},
	{
		added: [],
		removed: ["liubei"],
	},
];

export const poolVersion = revisions.length + 1;

/**
 * 从当前默认名单倒推存档版本。单机保存禁将，联机保存启用的武将。
 * @param {string[]} saved 存档中的名单
 * @param {string[]} current 当前默认名单
 * @param {number} version 存档上次处理的名单版本
 * @param {boolean} banned 是否为禁将列表
 * @returns {boolean} 存档是否完整沿用该版本的默认名单
 */
export function matchesPreviousPool(saved, current, version, banned = false) {
	if (!Number.isInteger(version) || version < 1 || version >= poolVersion) return false;
	const previous = new Set(current);
	for (let index = revisions.length - 1; index >= version - 1; index--) {
		const { added, removed } = revisions[index];
		for (const id of banned ? removed : added) previous.delete(id);
		for (const id of banned ? added : removed) previous.add(id);
	}
	return saved.length === previous.size && saved.every(id => previous.delete(id));
}
