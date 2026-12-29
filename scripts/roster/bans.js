import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { banned } from "./rules.js";
import { root } from "./catalog.js";
// 初次进入游戏及主动恢复比赛参考名单时使用，之后以玩家的禁将设置为准。
const common = banned
	.filter(r => r.pack !== "guozhan")
	.map(r => r.id)
	.sort();
const guozhan = banned
	.filter(r => r.pack === "guozhan")
	.map(r => r.id)
	.sort();
const target = new URL("noname/init/local-bans.json", root);
const json = JSON.stringify({ common, guozhan }, null, "\t") + "\n";
if (!existsSync(target) || readFileSync(target, "utf8") !== json) writeFileSync(target, json);
console.log("通用禁将", common.length, "国战专属禁将", guozhan.length);
