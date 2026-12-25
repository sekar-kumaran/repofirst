import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import BugListPage from "../pages/BugListPage.jsx";
import * as bugApi from "../api/bugApi.js";

vi.mock("../api/bugApi.js", () => ({
  getBugs: vi.fn(),
  getBugStats: vi.fn(),
}));

const sampleResponse = {
  items: [
    {
      _id: "bug-1",
      title: "Login accepts invalid credentials",
      description: "Any non-empty credentials sign in.",
      status: "Reproduced",
      severity: "critical",
      targetPath: "/",
      tags: ["auth"],
      runs: [{ _id: "r1" }],
    },
    {
      _id: "bug-2",
      title: "Subtotal ignores item quantity",
      description: "Shows $12.00 instead of $24.00.",
      status: "New",
      severity: "high",
      targetPath: "/",
      tags: ["pricing"],
      runs: [],
    },
  ],
  total: 2,
  page: 1,
  totalPages: 1,
  countsByStatus: {
    New: 1,
    Reproduced: 1,
    "Not reproduced": 0,
    "Needs info": 0,
    "Verified fixed": 0,
  },
};

describe("BugListPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    bugApi.getBugs.mockResolvedValue(sampleResponse);
    bugApi.getBugStats.mockResolvedValue({
      total: 2,
      countsByStatus: sampleResponse.countsByStatus,
    });
  });

  it("renders KPI counts and bug cards from paginated API response", async () => {
    render(
      <MemoryRouter>
        <BugListPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Login accepts invalid credentials")).toBeInTheDocument();
    expect(screen.getByText("Subtotal ignores item quantity")).toBeInTheDocument();

    const kpiStrip = screen.getByLabelText("Bug status summary");
    expect(within(kpiStrip).getByText("Total bugs").closest("button")).toHaveTextContent("2");
    expect(within(kpiStrip).getByText("Reproduced").closest("button")).toHaveTextContent("1");
    expect(within(kpiStrip).getByText("New").closest("button")).toHaveTextContent("1");
  });

  it("triggers API filtering by search query and status", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <BugListPage />
      </MemoryRouter>,
    );

    await screen.findByText("Login accepts invalid credentials");

    await user.selectOptions(screen.getByLabelText("Filter by status"), "Reproduced");
    await waitFor(() => {
      expect(bugApi.getBugs).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: "Reproduced" }),
        expect.any(Object),
      );
    });

    await user.type(screen.getByLabelText("Search bugs"), "subtotal");
    await waitFor(() => {
      expect(bugApi.getBugs).toHaveBeenLastCalledWith(
        expect.objectContaining({ q: "subtotal", status: "Reproduced" }),
        expect.any(Object),
      );
    });
  });
});
