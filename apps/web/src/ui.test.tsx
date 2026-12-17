import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Segmented } from "./ui";
import { Network } from "./App";

const networks: Array<{ value: Network; label: string }> = [
  { value: "mainnet", label: "Mainnet" },
  { value: "testnet", label: "Testnet" },
];

describe("Segmented (network switch)", () => {
  it("renders as a radiogroup with radio buttons", () => {
    render(<Segmented label="Network" value="mainnet" options={networks} onChange={() => {}} />);

    const group = screen.getByRole("radiogroup", { name: "Network" });
    expect(group).toBeInTheDocument();

    const mainnetRadio = screen.getByRole("radio", { name: "Mainnet" });
    const testnetRadio = screen.getByRole("radio", { name: "Testnet" });
    expect(mainnetRadio).toBeInTheDocument();
    expect(testnetRadio).toBeInTheDocument();
  });

  it("calls onChange with the selected value when clicked", () => {
    const onChange = vi.fn();
    render(<Segmented label="Network" value="mainnet" options={networks} onChange={onChange} />);

    fireEvent.click(screen.getByRole("radio", { name: "Testnet" }));

    expect(onChange).toHaveBeenCalledWith("testnet");
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("reflects the current value in aria-checked", () => {
    const { rerender } = render(<Segmented label="Network" value="mainnet" options={networks} onChange={() => {}} />);

    const mainnetRadio = screen.getByRole("radio", { name: "Mainnet" });
    const testnetRadio = screen.getByRole("radio", { name: "Testnet" });

    expect(mainnetRadio).toHaveAttribute("aria-checked", "true");
    expect(testnetRadio).toHaveAttribute("aria-checked", "false");

    rerender(<Segmented label="Network" value="testnet" options={networks} onChange={() => {}} />);

    expect(screen.getByRole("radio", { name: "Mainnet" })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("radio", { name: "Testnet" })).toHaveAttribute("aria-checked", "true");
  });

  // Keyboard navigation — pending until the fix lands
  it.todo("moves selection with ArrowRight and ArrowLeft");

  it.todo("moves selection with Home and End");

  it.todo("only the selected radio has tabindex=0");
});
