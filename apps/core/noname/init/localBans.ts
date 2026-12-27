import { allowed, lordOnly } from "./identityPool.js";
import menuBans from "./local-bans.json";

const added = new Map<string, Set<string>>();

/** 只接受白名单中的精确编号，包括同一武将的不同版本。 */
export function isLocalCharacterAllowed(id: string) {
	return allowed.has(id);
}

/** 自动禁用的条目只在本次运行时合并，避免玩家下次放行时仍被旧存档拦截。 */
export function savedBanValue(key: string, value: unknown) {
	const automatic = added.get(key);
	return automatic && Array.isArray(value) ? value.filter(id => !automatic.has(id)) : value;
}

/**
 * 合并存档、尚未加载的建房菜单数据和本次实际注册的武将。
 * 只更新本机和本机建房的设置，保留其他房主下发的将池。
 */
export function applyLocalBans(settings: Record<string, any>, packs: Record<string, object>, characters: object) {
	const common = new Set(menuBans.common.filter(id => !allowed.has(id)));
	const national = new Set(menuBans.guozhan.filter(id => !allowed.has(id)));
	for (const pack of [characters, ...Object.values(packs)]) {
		for (const id of Object.keys(pack)) {
			if (allowed.has(id) || id.startsWith("gz_shibing")) continue;
			(id.startsWith("gz_") ? national : common).add(id);
		}
	}
	const nationalList = [...common, ...national];
	for (const mode of settings.all.stockmode) {
		if (mode === "connect") continue;
		const list = mode === "guozhan" ? nationalList : common;
		for (const key of [`${mode}_banned`, `connect_${mode}_banned`]) {
			const saved = savedBanValue(key, settings[key]);
			const manual = new Set<string>(Array.isArray(saved) ? saved : []);
			const automatic = new Set(list);
			for (const id of manual) automatic.delete(id);
			added.set(key, automatic);
			settings[key] = [...manual, ...automatic];
		}
	}
	settings.banned = settings[`${settings.mode}_banned`] || [];
	// “再战”直接初始化上局选将，绕过通常的候选池。
	if (Array.isArray(settings.continue_name) && settings.continue_name.some((id: string) => id && (!allowed.has(id) || lordOnly.has(id)))) {
		delete settings.continue_name;
	}
}
