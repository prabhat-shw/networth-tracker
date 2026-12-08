// useInlinePanel (#240, ADR-0093): focus into an inline panel, back to its opener on close.
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { useInlinePanel } from "./use-inline-panel";

function Panel({
  step,
  field,
  onDone,
  onNext,
}: {
  step: string;
  field: boolean;
  onDone(): void;
  onNext(): void;
}) {
  const panel = useInlinePanel<HTMLDivElement>(step);
  return (
    <div ref={panel} role="dialog" aria-label="Panel">
      {field && <input aria-label="Field" data-autofocus />}
      {step === "one" ? (
        <button type="button" onClick={onNext}>
          Next
        </button>
      ) : (
        <p>Working…</p>
      )}
      <button type="button" onClick={onDone}>
        Done
      </button>
    </div>
  );
}

function Probe({ field = false, dropOpener = false }) {
  const [step, setStep] = useState<string | null>(null);
  return (
    <main>
      <h1>Page</h1>
      {!(dropOpener && step === "two") && (
        <button type="button" onClick={() => setStep("one")}>
          Open
        </button>
      )}
      <button type="button" onClick={() => setStep(null)}>
        Elsewhere
      </button>
      {step && (
        <Panel
          step={step}
          field={field}
          onNext={() => setStep("two")}
          onDone={() => setStep(null)}
        />
      )}
    </main>
  );
}

describe("useInlinePanel", () => {
  it("focuses the panel itself, never its first action, then returns to the opener", async () => {
    const screen = await render(<Probe />);
    const opener = screen.getByRole("button", { name: "Open" });
    await opener.click();
    await expect.element(screen.getByRole("dialog")).toHaveFocus();
    await userEvent.keyboard("{Tab}");
    await expect
      .element(screen.getByRole("button", { name: "Next" }))
      .toHaveFocus();
    await userEvent.keyboard("{Tab}{Enter}");
    await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
    await expect.element(opener).toHaveFocus();
  });

  it("prefers a [data-autofocus] element", async () => {
    const screen = await render(<Probe field />);
    await screen.getByRole("button", { name: "Open" }).click();
    await expect.element(screen.getByLabelText("Field")).toHaveFocus();
  });

  it("refocuses the panel when the pressed button is swapped out", async () => {
    const screen = await render(<Probe />);
    await screen.getByRole("button", { name: "Open" }).click();
    await screen.getByRole("button", { name: "Next" }).click();
    await expect.element(screen.getByText("Working…")).toBeVisible();
    await expect.element(screen.getByRole("dialog")).toHaveFocus();
  });

  it("falls back to the page heading when the opener is gone", async () => {
    const screen = await render(<Probe dropOpener />);
    await screen.getByRole("button", { name: "Open" }).click();
    await screen.getByRole("button", { name: "Next" }).click();
    await screen.getByRole("button", { name: "Done" }).click();
    await expect
      .element(screen.getByRole("heading", { name: "Page" }))
      .toHaveFocus();
  });

  it("leaves focus the person moved elsewhere", async () => {
    const screen = await render(<Probe />);
    await screen.getByRole("button", { name: "Open" }).click();
    // Closed from outside the panel: focus stays where the person put it.
    const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
    await elsewhere.click();
    await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 10));
    await expect.element(elsewhere).toHaveFocus();
  });
});
