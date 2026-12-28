import { game } from "noname";
import character from "./character.js";
import skill from "./skill.js";
import translate from "./translate.js";
import dynamicTranslate from "./dynamicTranslate.js";
import { characterSort, characterSortTranslate } from "./sort.js";

game.import("character", function () {
	return {
		name: "tao",
		connect: true,
		character,
		characterSort: { tao: characterSort },
		characterTitle: {
			tao_wangjun: "襄阳武侯",
			tao_zhangyu: "天才过群",
			tao_sunce: "江东小霸王",
			tao_guohuai: "都乡侯",
			tao_lvju: "大节凌天",
		},
		skill,
		dynamicTranslate,
		translate: { ...translate, ...characterSortTranslate },
	};
});
