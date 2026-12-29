import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { root, packs } from "./catalog.js";
import { available } from "./ratings.js";
import { banned, pending } from "./rules.js";
import "./bans.js";

const portraits = new Set(readdirSync(new URL("image/character/", root)));
const aliases = { dclaoyan: "劳燕", twzhuhuan: "诛宦", twzhenglve: "政略", dualside: "双面", gz_pd_mashu: "马术", gz_mt_mashu: "马术", gz_md_mashu: "马术" };
const labels = { wei: "魏", shu: "蜀", wu: "吴", qun: "群", jin: "晋", shen: "神", devil: "魔", western: "西", ye: "野", key: "键" };
const records = [...available, ...banned].map(r => {
	const portrait = [r.img?.split("/").pop(), r.id + ".jpg", r.id + ".png", r.id.startsWith("gz_") ? r.id.slice(3) + ".jpg" : ""].find(f => portraits.has(f));
	return [r.id, r.name, r.scope, r.tier ?? r.reason, packs[r.pack] || "国战专属", r.set, labels[r.group] || r.group, r.skillNames.map(s => aliases[s] || s).join(" · "), r.note, portrait || "", r.label || "", r.source || ""];
});
const template = readFileSync(new URL("tiers.html", import.meta.url), "utf8");
const html = template.replace("/*PENDING*/[]", () => JSON.stringify(pending)).replace("/*RECORDS*/[]", () => JSON.stringify(records).replaceAll("<", "\\u003c"));
for (const file of ["docs/tiers.html", "dist/docs/tiers.html"]) {
	const target = new URL("../../" + file, root);
	if (existsSync(new URL(".", target)) && (!existsSync(target) || readFileSync(target, "utf8") !== html)) writeFileSync(target, html);
}
console.log("已启用", available.length, "禁用", banned.length, "待确认", pending);
