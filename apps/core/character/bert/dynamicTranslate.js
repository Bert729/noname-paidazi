const dynamicTranslates = {
	bert_wusheng(player) {
		const black = player.storage.bert_wusheng;
		const redText = "阳：你可以将一张红色牌当【杀】使用或打出。";
		const blackText = "阴：你可以将一张黑色牌当任意单目标伤害类锦囊牌使用。";
		return "转换技。" + (black ? redText + '<span class="bluetext">' + blackText + "</span>" : '<span class="bluetext">' + redText + "</span>" + blackText) + "每次发动后切换状态。";
	},
};
export default dynamicTranslates;
