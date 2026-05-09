import { describe, expect, test } from "vitest";
import { buildSystemPrompt } from "../src/core/system-prompt.js";

describe("buildSystemPrompt", () => {
	describe("empty tools", () => {
		test("shows (none) for empty tools list", () => {
			const prompt = buildSystemPrompt({
				selectedTools: [],
				contextFiles: [],
				skills: [],
				cwd: process.cwd(),
			});

			expect(prompt).toContain("Available tools:\n(none)");
		});

		test("shows file paths guideline even with no tools", () => {
			const prompt = buildSystemPrompt({
				selectedTools: [],
				contextFiles: [],
				skills: [],
				cwd: process.cwd(),
			});

			expect(prompt).toContain("Show file paths clearly");
		});
	});

	describe("default tools", () => {
		test("includes all default tools when snippets are provided", () => {
			const prompt = buildSystemPrompt({
				toolSnippets: {
					read: "Read file contents",
					bash: "Execute bash commands",
					edit: "Make surgical edits",
					write: "Create or overwrite files",
				},
				contextFiles: [],
				skills: [],
				cwd: process.cwd(),
			});

			expect(prompt).toContain("- read:");
			expect(prompt).toContain("- bash:");
			expect(prompt).toContain("- edit:");
			expect(prompt).toContain("- write:");
		});
	});

	describe("custom tool snippets", () => {
		test("includes custom tools in available tools section when promptSnippet is provided", () => {
			const prompt = buildSystemPrompt({
				selectedTools: ["read", "dynamic_tool"],
				toolSnippets: {
					dynamic_tool: "Run dynamic test behavior",
				},
				contextFiles: [],
				skills: [],
				cwd: process.cwd(),
			});

			expect(prompt).toContain("- dynamic_tool: Run dynamic test behavior");
		});

		test("omits custom tools from available tools section when promptSnippet is not provided", () => {
			const prompt = buildSystemPrompt({
				selectedTools: ["read", "dynamic_tool"],
				contextFiles: [],
				skills: [],
				cwd: process.cwd(),
			});

			expect(prompt).not.toContain("dynamic_tool");
		});
	});

	describe("prompt guidelines", () => {
		test("appends promptGuidelines to default guidelines", () => {
			const prompt = buildSystemPrompt({
				selectedTools: ["read", "dynamic_tool"],
				promptGuidelines: ["Use dynamic_tool for project summaries."],
				contextFiles: [],
				skills: [],
				cwd: process.cwd(),
			});

			expect(prompt).toContain("- Use dynamic_tool for project summaries.");
		});

		test("deduplicates and trims promptGuidelines", () => {
			const prompt = buildSystemPrompt({
				selectedTools: ["read", "dynamic_tool"],
				promptGuidelines: ["Use dynamic_tool for summaries.", "  Use dynamic_tool for summaries.  ", "   "],
				contextFiles: [],
				skills: [],
				cwd: process.cwd(),
			});

			expect(prompt.match(/- Use dynamic_tool for summaries\./g)).toHaveLength(1);
		});
	});

	describe("cache stability", () => {
		// The system prompt is wrapped in a cache_control-marked block by the
		// Anthropic provider. Anthropic prompt caching is exact-match on that
		// block, so any per-turn or per-day variation inside it forces a full
		// re-prefill on the next request.

		test("does not include the current date (would invalidate cache at midnight)", () => {
			const prompt = buildSystemPrompt({
				toolSnippets: { read: "Read file contents" },
				contextFiles: [],
				skills: [],
				cwd: "/tmp/example",
			});

			const today = new Date();
			const yyyy = today.getFullYear();
			expect(prompt).not.toMatch(/Current date:/);
			// Defensive: also ensure the rendered year doesn't appear in any
			// other date-shaped substring inside the prompt.
			expect(prompt).not.toMatch(new RegExp(`${yyyy}-\\d{2}-\\d{2}`));
		});

		test("output is byte-stable across calls on different days", async () => {
			const RealDate = Date;
			const callOnDay = (iso: string): string => {
				const fixed = new RealDate(`${iso}T12:00:00Z`);
				const FakeDate = new Proxy(RealDate, {
					construct(_target, args) {
						if (args.length === 0) return new RealDate(fixed.getTime());
						return new RealDate(...(args as ConstructorParameters<typeof Date>));
					},
					get(target, prop) {
						if (prop === "now") return () => fixed.getTime();
						return Reflect.get(target, prop);
					},
				});
				const original = globalThis.Date;
				globalThis.Date = FakeDate as DateConstructor;
				try {
					return buildSystemPrompt({
						toolSnippets: { read: "Read file contents" },
						contextFiles: [],
						skills: [],
						cwd: "/tmp/example",
					});
				} finally {
					globalThis.Date = original;
				}
			};

			const day1 = callOnDay("2026-05-09");
			const day2 = callOnDay("2026-05-10");
			const newYearsEve = callOnDay("2026-12-31");
			expect(day2).toBe(day1);
			expect(newYearsEve).toBe(day1);
		});

		test("still includes the working directory (stable per session)", () => {
			const prompt = buildSystemPrompt({
				toolSnippets: { read: "Read file contents" },
				contextFiles: [],
				skills: [],
				cwd: "/tmp/example",
			});
			expect(prompt).toContain("Current working directory: /tmp/example");
		});

		test("custom-prompt branch also omits the date", () => {
			const prompt = buildSystemPrompt({
				customPrompt: "You are a helpful assistant.",
				selectedTools: ["read"],
				toolSnippets: { read: "Read file contents" },
				contextFiles: [],
				skills: [],
				cwd: "/tmp/example",
			});
			expect(prompt).not.toMatch(/Current date:/);
			expect(prompt).toContain("Current working directory: /tmp/example");
		});
	});
});
