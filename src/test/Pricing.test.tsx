import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const h = vi.hoisted(() => ({ checkoutEnabled: false, startCheckout: vi.fn() }));
vi.mock("@/lib/checkoutSwitch", () => ({
  get CHECKOUT_ENABLED() {
    return h.checkoutEnabled;
  },
}));
vi.mock("@/lib/checkout", () => ({ startCheckout: h.startCheckout }));

import Pricing from "@/pages/Pricing";

const renderPage = () => render(<MemoryRouter><Pricing /></MemoryRouter>);

beforeEach(() => {
  h.checkoutEnabled = false;
  h.startCheckout.mockReset();
});

describe("/pricing", () => {
  it("shows the four plan headings in order", () => {
    renderPage();
    expect(screen.getAllByRole("heading", { level: 2 }).map((el) => el.textContent)).toEqual([
      "Free",
      "Monthly, $9.99/month",
      "Annual, $59.99/year",
      "Founders, $149 one time",
    ]);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Your new identity, in your own voice.");
  });

  it("switch off: exactly three disabled Opening soon buttons and an enabled Start free link to /auth", () => {
    renderPage();
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(3);
    for (const b of buttons) {
      expect(b.textContent).toBe("Opening soon");
      expect(b).toBeDisabled();
      fireEvent.click(b);
    }
    expect(h.startCheckout).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Start free" })).toHaveAttribute("href", "/auth");
    expect(screen.getByText("Paid plans open soon. Start free tonight, and when you upgrade, your recordings come with you."),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("Yearly");
  });

  it("switch on: the three buttons start checkout for monthly, annual and founders", () => {
    h.checkoutEnabled = true;
    renderPage();
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(3);
    buttons.forEach((b) => {
      expect(b).toBeEnabled();
      fireEvent.click(b);
    });
    expect(h.startCheckout.mock.calls.map((c) => c[0])).toEqual(["monthly", "annual", "founders"]);
  });
});
