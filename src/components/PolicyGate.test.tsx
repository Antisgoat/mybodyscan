import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import PolicyGate from "./PolicyGate";

describe("PolicyGate", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it.each([
    "/privacy",
    "/terms",
    "/legal/disclaimer",
    "/support",
    "/legal/privacy",
    "/legal/terms",
  ])("allows reading %s without accepting", (pathname) => {
    const view = render(<PolicyGate pathname={pathname} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(localStorage.getItem("mbs_policy_ok_v3")).toBeNull();
    view.rerender(<PolicyGate pathname="/scan" />);
    expect(screen.getByRole("dialog")).toBeTruthy();
    view.unmount();
  });

  it("requires explicit acceptance of every policy", async () => {
    render(<PolicyGate />);

    const dialog = await screen.findByRole("dialog", {
      name: "Welcome to MyBodyScan",
    });
    const acceptButton = screen.getByRole("button", { name: "I Accept" });
    const checkboxes = screen.getAllByRole("checkbox");

    expect(dialog).toBeTruthy();
    expect(checkboxes).toHaveLength(4);
    checkboxes.forEach((checkbox) =>
      expect((checkbox as HTMLInputElement).checked).toBe(false)
    );
    expect((acceptButton as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(checkboxes[0]);
    expect((acceptButton as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(checkboxes[1]);
    expect((acceptButton as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(checkboxes[2]);
    expect((acceptButton as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(checkboxes[3]);
    expect((acceptButton as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(acceptButton);

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(window.localStorage.getItem("mbs_policy_ok_v3")).toBe("1");
  });
});
