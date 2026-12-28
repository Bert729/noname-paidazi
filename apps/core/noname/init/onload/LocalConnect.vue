<template>
	<Teleport to="body">
		<dialog ref="panel" class="pd-online" aria-labelledby="pd-online-title" @click.self="panel?.close()" @keydown.stop>
			<section>
				<h1 id="pd-online-title">联机</h1>
				<p class="subtitle">军争 · 斗地主 · 2v2 · 单挑</p>
				<nav>
					<a href="http://127.0.0.1:8094/" class="host" referrerpolicy="no-referrer">
						<strong>做主机</strong>
						<span>创建房间，邀请好友</span>
					</a>
					<a href="http://127.0.0.1:8096/" class="join" referrerpolicy="no-referrer">
						<strong>加入房间</strong>
						<span>粘贴房主的邀请链接</span>
					</a>
				</nav>
				<button type="button" @click="panel?.close()">返回模式选择</button>
			</section>
		</dialog>
	</Teleport>
</template>
<script setup lang="ts">
import { ref } from "vue";

const panel = ref<HTMLDialogElement>();
defineExpose({
	open() {
		panel.value?.showModal();
	},
});
</script>
<style scoped>
.pd-online {
	margin: auto;
	border: 1px solid #c29b5d;
	padding: 0;
	border-radius: 12px;
	background: #201915;
	color: #ffe5ad;
	width: min(680px, 93vw);
	max-height: 94vh;
	font:
		16px/1.5 "Microsoft YaHei",
		sans-serif;
	box-shadow: 0 18px 65px #100905bf;
}
.pd-online::backdrop {
	background: #0c0905b8;
	backdrop-filter: blur(5px);
}
.pd-online section {
	text-align: center;
	padding: clamp(12px, 3vh, 30px) clamp(12px, 3vw, 36px);
	background: radial-gradient(ellipse at top, #574632, #1f1811 75%);
}
.pd-online h1,
.pd-online strong {
	font:
		40px/1.15 xinwei,
		KaiTi,
		serif;
	letter-spacing: 0.12em;
	text-shadow: 0 2px 5px #080400;
}
.pd-online h1,
.pd-online p {
	margin: 0;
}
.pd-online .subtitle {
	color: #e3c697;
	margin: 5px 0 18px;
	letter-spacing: 3px;
}
.pd-online nav {
	display: grid;
	grid-template-columns: 1fr 1fr;
	gap: clamp(8px, 2vw, 22px);
}
.pd-online a {
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: flex-end;
	height: clamp(154px, 39vh, 302px);
	padding: 0 3px 22px;
	box-sizing: border-box;
	text-decoration: none;
	border-radius: 8px;
	border: 1px solid #bb935f;
	background:
		linear-gradient(0deg, #170d06fa 0%, #201206cb 23%, transparent 75%),
		var(--portrait) center 11% / cover;
	color: #ffe0a1;
	box-shadow: inset 0 0 20px #180d07a1;
	transition:
		transform 0.16s,
		border-color 0.16s;
}
.pd-online a.host {
	--portrait: url("/image/splash/style1/identity.jpg");
}
.pd-online a.join {
	--portrait: url("/image/splash/style1/connect.jpg");
}
.pd-online a:hover,
.pd-online a:focus-visible {
	transform: translateY(-3px);
	border-color: #ffe8ad;
}
.pd-online strong {
	font-size: clamp(22px, 4vw, 34px);
}
.pd-online span {
	font-size: clamp(12px, 2vw, 15px);
	color: #f8ebd4;
	margin-top: 5px;
}
.pd-online button {
	cursor: pointer;
	color: #f0d7ad;
	font: inherit;
	border: 1px solid #bb935f85;
	padding: 6px 22px;
	border-radius: 5px;
	background: #43301f;
	margin-top: 18px;
}
.pd-online button:hover {
	background: #5c4027;
}
@media (max-height: 450px) {
	.pd-online h1 {
		font-size: 25px;
	}
	.pd-online .subtitle {
		margin-bottom: 8px;
		font-size: 13px;
	}
	.pd-online button {
		margin-top: 8px;
	}
	.pd-online a {
		height: 40vh;
		padding-bottom: 10px;
	}
}
</style>
