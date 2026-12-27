import { writeFileSync } from "node:fs";
import { banned } from "./rules.js";
import { root } from "./catalog.js";
// 仅用于预填菜单和建房时还没有加载的武将。选将时仍逐个检查白名单。
const common = banned
	.filter(r => r.pack !== "guozhan")
	.map(r => r.id)
	.sort();
const guozhan = banned
	.filter(r => r.pack === "guozhan")
	.map(r => r.id)
	.sort();
writeFileSync(new URL("noname/init/local-bans.json", root), JSON.stringify({ common, guozhan }, null, "\t") + "\n");
console.log("通用禁将", common.length, "国战专属禁将", guozhan.length);
