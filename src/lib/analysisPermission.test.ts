import { afterEach, expect, it, vi } from "vitest";
import { allowAnalysis, clearAnalysisPermissions } from "./analysisPermission";

afterEach(() => {
  clearAnalysisPermissions();
  vi.restoreAllMocks();
});

it("never grants on refusal, missing user, account switch or a different purpose", () => {
  const prompt = vi.spyOn(window, "confirm").mockReturnValue(false);
  expect(allowAnalysis(null, "gym")).toBe(false);
  expect(prompt).not.toHaveBeenCalled();
  expect(allowAnalysis("a", "scan")).toBe(false);
  expect(prompt).toHaveBeenCalledWith(
    expect.stringMatching(/OpenAI[\s\S]*body photos/)
  );
  prompt.mockReturnValueOnce(true);
  expect(allowAnalysis("a", "scan")).toBe(true);
  expect(allowAnalysis("a", "scan")).toBe(true);
  expect(allowAnalysis("b", "scan")).toBe(false);
  expect(allowAnalysis("a", "coach")).toBe(false);
  expect(allowAnalysis("a", "training")).toBe(false);
  clearAnalysisPermissions();
  expect(allowAnalysis("a", "scan")).toBe(false);
});
