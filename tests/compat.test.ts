import { describe, expect, it } from "vitest";
import { normalizeOpenUI } from "../src/compat";

describe("legacy OpenUI normalization", () => {
  it("uses forward aliases, nested calls, and quoted delimiters", () => {
    const input = [
      'root = Form("a, b", controls, actions)',
      'controls = fields',
      'fields = [FormControl("Say \\"[hi]\\"]", Input("message", "hello, world", "text", rules))]',
      'rules = ["required", "minLength:2", "pattern:a,b"]',
      'actions = Buttons([Button("Submit", code)])',
      'code = "submit:a, b"',
    ].join("\n");
    const result = normalizeOpenUI(input);
    expect(result.diagnostics).toEqual([]);
    expect(result.source).toContain('Form("a, b", actions, controls)');
    expect(result.source).toContain('Input("message", "hello, world", "text", {required: true, minLength: 2, pattern: "a,b"})');
    expect(result.source).toContain('Button("Submit", @ObsidianLegacy("submit:a, b"))');
    expect(result.source.split("\n")).toHaveLength(input.split("\n").length);
  });

  it("preserves current constructs, object literals, and ambiguous references", () => {
    const input = [
      'root = Form("current", Buttons([Button("Send", @Obsidian("send", {items: ["x", "y"]}))]), fields)',
      'fields = [FormControl("Name", Input("name", null, "text", {required: true}))]',
      'unknown = Form("ambiguous", missing, missing)',
      'cycleA = cycleB',
      'cycleB = cycleA',
      'other = Form("cycle", cycleA, cycleB)',
      'bad = Button("broken",',
    ].join("\n");
    expect(normalizeOpenUI(input)).toEqual({ source: input, diagnostics: [] });
  });

  it("moves already-normalized inline children without disturbing later lines", () => {
    const input = [
      'root = Form("a", [FormControl("Name", Input("name", null, "text", ["required"]))],',
      '  Buttons([Button("Save", "submit:a")]))',
      'label = TextContent("next")',
    ].join("\n");
    const result = normalizeOpenUI(input);
    expect(result.source).toContain('Buttons([Button("Save", @ObsidianLegacy("submit:a"))]),');
    expect(result.source).toContain('{required: true}');
    expect(result.source.split("\n")[2]).toBe('label = TextContent("next")');
  });

  it("distinguishes tool syntax from quoted text and comments", () => {
    expect(normalizeOpenUI('root = TextContent("Query()") // Mutation()').diagnostics).toEqual([]);
    expect(normalizeOpenUI('q = Query("lookup", {})\nroot = Button("Run", @Run(q))').diagnostics).toHaveLength(1);
  });
});
