import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AuthPage from "../pages/AuthPage.jsx";
import * as authApi from "../api/authApi.js";
import * as httpClient from "../api/httpClient.js";

vi.mock("../api/authApi.js", () => ({
  submitAuthForm: vi.fn(),
}));

vi.mock("../api/httpClient.js", () => ({
  setStoredToken: vi.fn(),
}));

function renderAuth(mode, onAuthSuccess) {
  return render(
    <MemoryRouter initialEntries={[mode === "register" ? "/register" : "/login"]}>
      <Routes>
        <Route
          path="/login"
          element={<AuthPage mode="login" onAuthSuccess={onAuthSuccess} />}
        />
        <Route
          path="/register"
          element={<AuthPage mode="register" onAuthSuccess={onAuthSuccess} />}
        />
        <Route path="/bugs" element={<div>Bugs Destination</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("AuthPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows accessible inline validation errors for empty and malformed credentials", async () => {
    const user = userEvent.setup();
    renderAuth("register", vi.fn());

    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(screen.getByText("Email is required.")).toBeInTheDocument();
    expect(screen.getByText("Password is required.")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Email"), "not-an-email");
    await user.type(screen.getByLabelText("Password"), "short");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(screen.getByText("Enter a valid email address.")).toBeInTheDocument();
    expect(screen.getByText("Use at least 8 characters.")).toBeInTheDocument();
    expect(authApi.submitAuthForm).not.toHaveBeenCalled();
  });

  it("calls onAuthSuccess immediately on login before navigating to /bugs", async () => {
    const user = userEvent.setup();
    const onAuthSuccess = vi.fn();
    const authUser = { id: "u1", email: "reporter@example.com", role: "reporter" };
    authApi.submitAuthForm.mockResolvedValueOnce({
      user: authUser,
      token: "jwt-token-123",
    });

    renderAuth("login", onAuthSuccess);

    await user.type(screen.getByLabelText("Email"), "reporter@example.com");
    await user.type(screen.getByLabelText("Password"), "StrongPass123!");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    await waitFor(() => {
      expect(screen.getByText("Bugs Destination")).toBeInTheDocument();
    });
    expect(httpClient.setStoredToken).toHaveBeenCalledWith("jwt-token-123");
    expect(onAuthSuccess).toHaveBeenCalledTimes(1);
    expect(onAuthSuccess).toHaveBeenCalledWith(authUser, "jwt-token-123");
  });

  it("calls onAuthSuccess immediately on register without requiring a page refresh", async () => {
    const user = userEvent.setup();
    const onAuthSuccess = vi.fn();
    const authUser = { id: "u2", email: "new@example.com", role: "reporter" };
    authApi.submitAuthForm.mockResolvedValueOnce({
      user: authUser,
      token: "jwt-register-456",
    });

    renderAuth("register", onAuthSuccess);

    await user.type(screen.getByLabelText("Email"), "new@example.com");
    await user.type(screen.getByLabelText("Password"), "ValidPassword123!");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() => {
      expect(screen.getByText("Bugs Destination")).toBeInTheDocument();
    });
    expect(authApi.submitAuthForm).toHaveBeenCalledWith("register", {
      email: "new@example.com",
      password: "ValidPassword123!",
    });
    expect(onAuthSuccess).toHaveBeenCalledWith(authUser, "jwt-register-456");
  });

  it("surfaces server auth errors in an alert", async () => {
    const user = userEvent.setup();
    authApi.submitAuthForm.mockRejectedValueOnce(new Error("Invalid email or password"));

    renderAuth("login", vi.fn());

    await user.type(screen.getByLabelText("Email"), "reporter@example.com");
    await user.type(screen.getByLabelText("Password"), "wrong-password");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid email or password");
  });
});
