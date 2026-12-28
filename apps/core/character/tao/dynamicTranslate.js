import { lib } from "noname";

export default {
	tao_nongchao(player) {
		return lib.translate[player.awakenedSkills.includes("tao_qishi") ? "tao_nongchao_rewrite_info" : "tao_nongchao_info"];
	},
};
