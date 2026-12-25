import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AiAssistantPanel from "../components/AiAssistantPanel.jsx";
import * as aiApi from "../api/aiApi.js";

vi.mock("../api/aiApi.js", () => ({
  getAiStatus: vi.fn(),
  generateAiSteps: vi.fn(),
  triageBugAi: vi.fn(),
  suggestRegressionAi: vi.fn(),
}));

describe("AiAssistantPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    aiApi.getAiStatus.mockResolvedValue({
      activeProvider: "heuristic-fallback",
      fallbackMode: true,
    });
  });

  it("generates a preview and requires explicit human-in-the-loop Apply steps click", async () => {
    const user = userEvent.setup();
    const onApplySteps = vi.fn();
    const draftedSteps = [
      { action: "goto", value: "/", description: "Open shop" },
      { action: "click", selector: '[data-testid="add-mug"]', description: "Add mug" },
      { action: "expectText", selector: '[data-testid="cart-count"]', expected: "1" },
    ];

    aiApi.generateAiSteps.mockResolvedValueOnce({
      steps: draftedSteps,
      rationale: "Matched add-to-cart pattern.",
      confidence: 0.88,
      warnings: ["Review selectors before applying."],
      meta: { provider: "heuristic-fallback", cacheHit: false },
    });

    render(
      <MemoryRouter>
        <AiAssistantPanel
          title="Add to cart adds two units"
          description="Clicking add mug adds 2 units"
          targetPath="/"
          expectedResult="Cart count is 1"
          onApplySteps={onApplySteps}
          aiStatus={{ activeProvider: "heuristic-fallback", fallbackMode: true }}
        />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("button", { name: "Generate Playwright Steps" }));

    const preview = await screen.findByTestId("ai-generated-steps");
    expect(preview).toHaveTextContent("Matched add-to-cart pattern.");
    expect(preview).toHaveTextContent("Review selectors before applying.");
    expect(preview).toHaveTextContent("Confidence 88%");
    // Users must be able to review exact selectors/values before clicking Apply steps
    expect(preview).toHaveTextContent('[data-testid="add-mug"]');
    expect(preview).toHaveTextContent('[data-testid="cart-count"]');
    expect(preview).toHaveTextContent('"1"');

    // Human-in-the-loop: steps must NOT be applied until user clicks Apply steps
    expect(onApplySteps).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Apply steps" }));
    expect(onApplySteps).toHaveBeenCalledTimes(1);
    expect(onApplySteps).toHaveBeenCalledWith(draftedSteps);
    expect(screen.getByRole("status")).toHaveTextContent(/Applied 3 AI-generated steps/i);
  });

  it("shows a helpful error when trying to generate without title or description", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <AiAssistantPanel
          title=""
          description=""
          onApplySteps={vi.fn()}
          aiStatus={{ activeProvider: "heuristic-fallback", fallbackMode: true }}
        />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("button", { name: "Generate Playwright Steps" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Enter a bug title or description/i);
    expect(aiApi.generateAiSteps).not.toHaveBeenCalled();
  });
});
