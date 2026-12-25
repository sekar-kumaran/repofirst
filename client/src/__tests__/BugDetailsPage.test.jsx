import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import BugDetailsPage from "../pages/BugDetailsPage.jsx";
import * as bugApi from "../api/bugApi.js";
import * as aiApi from "../api/aiApi.js";

vi.mock("../api/bugApi.js", () => ({
  getBug: vi.fn(),
  updateBug: vi.fn(),
  deleteBug: vi.fn(),
  runBug: vi.fn(),
  fetchRunScreenshotBlobUrl: vi.fn(),
}));

vi.mock("../api/aiApi.js", () => ({
  getAiStatus: vi.fn(),
  generateAiSteps: vi.fn(),
  triageBugAi: vi.fn(),
  suggestRegressionAi: vi.fn(),
  analyzeRunAi: vi.fn(),
}));

const sampleBug = {
  _id: "bug-1",
  createdBy: "u1",
  title: "Add to cart adds two units",
  description: "Clicking add-mug once adds two units.",
  targetPath: "/",
  expectedResult: "Cart count is 1",
  status: "New",
  severity: "high",
  tags: ["cart"],
  structuredSteps: [
    { action: "goto", value: "/" },
    { action: "click", selector: '[data-testid="add-mug"]' },
    { action: "expectText", selector: '[data-testid="cart-count"]', expected: "1" },
  ],
  runs: [],
};

function renderDetails(userProp = { id: "u1", email: "rep@example.com", role: "reporter" }) {
  return render(
    <MemoryRouter initialEntries={["/bugs/bug-1"]}>
      <Routes>
        <Route
          path="/bugs/:bugId"
          element={
            <BugDetailsPage
              user={userProp}
              aiStatus={{ activeProvider: "heuristic-fallback", fallbackMode: true }}
            />
          }
        />
        <Route path="/bugs" element={<div>Back to bug list</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("BugDetailsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    bugApi.getBug.mockResolvedValue(sampleBug);
    aiApi.getAiStatus.mockResolvedValue({ activeProvider: "heuristic-fallback", fallbackMode: true });
  });

  it("renders Run reproduction button and locks Reproduced and Verified fixed from manual selection", async () => {
    renderDetails();

    expect(await screen.findByRole("heading", { name: "Add to cart adds two units" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run reproduction" })).toBeEnabled();

    const statusSelect = screen.getByLabelText("Status");
    const optionValues = within(statusSelect)
      .getAllByRole("option")
      .map((opt) => opt.value);

    expect(optionValues).toContain("New");
    expect(optionValues).toContain("Not reproduced");
    expect(optionValues).toContain("Needs info");
    expect(optionValues).not.toContain("Reproduced");
    expect(optionValues).not.toContain("Verified fixed");
  });

  it("runs reproduction and displays updated status notice", async () => {
    const user = userEvent.setup();
    bugApi.runBug.mockResolvedValueOnce({
      bug: {
        ...sampleBug,
        status: "Reproduced",
        runs: [
          {
            _id: "r1",
            outcome: "reproduced",
            statusBefore: "New",
            statusAfter: "Reproduced",
            evidence: "Expected 1, found 2",
            stepResults: [],
            durationMs: 120,
            ranAt: new Date().toISOString(),
          },
        ],
      },
      run: { outcome: "reproduced", statusAfter: "Reproduced" },
    });

    renderDetails();
    await screen.findByRole("button", { name: "Run reproduction" });
    await user.click(screen.getByRole("button", { name: "Run reproduction" }));

    expect(bugApi.runBug).toHaveBeenCalledWith("bug-1");
    expect(await screen.findByRole("status")).toHaveTextContent(/Reproduced/);
  });

  it("supports inline editing and saving bug updates", async () => {
    const user = userEvent.setup();
    bugApi.updateBug.mockResolvedValueOnce({
      ...sampleBug,
      title: "Add to cart adds 2 units (updated)",
    });

    renderDetails();
    await screen.findByRole("button", { name: "Edit bug" });
    await user.click(screen.getByRole("button", { name: "Edit bug" }));

    const titleInput = screen.getByLabelText("Title");
    await user.clear(titleInput);
    await user.type(titleInput, "Add to cart adds 2 units (updated)");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => {
      expect(bugApi.updateBug).toHaveBeenCalledWith(
        "bug-1",
        expect.objectContaining({ title: "Add to cart adds 2 units (updated)" }),
      );
    });
    expect(
      await screen.findByRole("heading", { name: "Add to cart adds 2 units (updated)" }),
    ).toBeInTheDocument();
  });
});
