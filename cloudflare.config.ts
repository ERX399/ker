import { defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "ker",
		compatibilityDate: "2026-05-06",
		compatibilityFlags: [
			"nodejs_compat",
		],
		entrypoint: "worker/index.js",
		observability: {
			enabled: true,
		},
	},
});
