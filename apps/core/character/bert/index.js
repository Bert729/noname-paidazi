import { game } from "noname";
import character from "./character.js";
import skill from "./skill.js";
import translate from "./translate.js";
import dynamicTranslate from "./dynamicTranslate.js";
import { characterSort, characterSortTranslate } from "./sort.js";

game.import("character", function () {
	return {
		name: "bert",
		connect: true,
		character,
		characterSort: { bert: characterSort },
		characterTitle: {
			bert_guanyu: "威震华夏",
			bert_zhaoyun: "常胜将军",
		},
		skill,
		dynamicTranslate,
		translate: { ...translate, ...characterSortTranslate },
	};
});
