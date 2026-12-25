import { useState } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import StepEditor from "../components/StepEditor.jsx";

function ControlledEditor({ initialSteps = [], targetPath = "/" }) {
  const [steps, setSteps] = useState(initialSteps);
  return <StepEditor steps={steps} onChange={setSteps} targetPath={targetPath} />;
}

describe("StepEditor", () => {
  it("exposes strictly the 5 allowlisted actions in the select menu", () => {
    render(
      <ControlledEditor
        initialSteps={[{ action: "goto", value: "/", description: "Open home" }]}
      />,
    );

    const select = screen.getByLabelText("Step 1 action");
    const values = within(select)
      .getAllByRole("option")
      .map((opt) => opt.value);

    expect(values).toEqual(["goto", "click", "fill", "expectText", "expectVisible"]);
  });

  it("supports adding, reordering, and removing steps", async () => {
    const user = userEvent.setup();
    render(
      <ControlledEditor
        initialSteps={[
          { action: "goto", value: "/", description: "Open" },
          { action: "click", selector: '[data-testid="add-mug"]', description: "Add mug" },
        ]}
      />,
    );

    expect(screen.getByText("2 / 20")).toBeInTheDocument();

    // Add a step
    await user.click(screen.getByRole("button", { name: "+ Add step" }));
    expect(screen.getByText("3 / 20")).toBeInTheDocument();

    // Move step 2 up
    await user.click(screen.getByRole("button", { name: "Move step 2 up" }));
    expect(screen.getByLabelText("Step 1 action")).toHaveValue("click");
    expect(screen.getByLabelText("Step 2 action")).toHaveValue("goto");

    // Remove step 3
    await user.click(screen.getByRole("button", { name: "Remove step 3" }));
    expect(screen.getByText("2 / 20")).toBeInTheDocument();
  });

  it("shows live validation warnings for non-local goto paths and missing final assertion", () => {
    render(
      <ControlledEditor
        initialSteps={[{ action: "goto", value: "https://evil.example", description: "" }]}
      />,
    );

    const notices = screen.getByRole("status");
    expect(notices).toHaveTextContent(/safe local path/i);
    expect(notices).toHaveTextContent(/expectText or expectVisible/i);
  });

  it("clears validation warnings when a valid demo example is loaded", async () => {
    const user = userEvent.setup();
    render(<ControlledEditor initialSteps={[]} />);

    expect(screen.getByRole("status")).toHaveTextContent(/Add at least one step/i);

    await user.click(screen.getByRole("button", { name: "Quick-add example" }));

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByText("3 / 20")).toBeInTheDocument();
  });
});
