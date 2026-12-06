// useModal (#233, ADR-0091): the native trap, and focus back on the opener on every close.
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { useModal } from "./use-modal";

function Probe({ startOpen = false }: { startOpen?: boolean }) {
  const { dialog, opener, open, show, hide, handleClose } = useModal({
    startOpen,
  });
  return (
    <>
      <button type="button">Before</button>
      <button ref={opener} type="button" onClick={show}>
        Open
      </button>
      <dialog ref={dialog} aria-label="Probe" onClose={handleClose}>
        {open && (
          <>
            <input aria-label="Field" />
            <button type="button" onClick={hide}>
              Done
            </button>
          </>
        )}
      </dialog>
    </>
  );
}

const active = () =>
  document.activeElement?.textContent || document.activeElement?.ariaLabel;

describe("useModal", () => {
  it("keeps Tab inside and returns focus to the opener on Escape", async () => {
    const screen = await render(<Probe />);
    const opener = screen.getByRole("button", { name: "Open" });
    await opener.click();
    await expect.element(screen.getByRole("dialog")).toBeVisible();
    // Past the last control Chrome hands focus to its own UI (the body here), then wraps back
    // into the dialog: it never reaches Before or Open behind the scrim.
    const seen = new Set<string>();
    for (let i = 0; i < 7; i++) {
      await userEvent.keyboard("{Tab}");
      const a = document.activeElement;
      if (a && a !== document.body) {
        expect(a.closest("dialog[open]")).not.toBeNull();
        seen.add(active() ?? "");
      }
    }
    expect([...seen].sort()).toEqual(["Done", "Field"]);
    await userEvent.keyboard("{Escape}");
    await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
    await expect.element(opener).toHaveFocus();
  });

  it("returns focus to the opener when a button inside unmounts first", async () => {
    const screen = await render(<Probe />);
    const opener = screen.getByRole("button", { name: "Open" });
    await opener.click();
    await screen.getByRole("button", { name: "Done" }).click();
    await expect.element(opener).toHaveFocus();
  });

  it("falls back to the page heading when the opener unmounts with focus", async () => {
    function Page() {
      const [shown, setShown] = useState(true);
      return (
        <main>
          <h1>Accounts</h1>
          <button type="button" onClick={() => setShown(false)}>
            Remove
          </button>
          {shown && <Probe />}
        </main>
      );
    }
    const screen = await render(<Page />);
    await screen.getByRole("button", { name: "Open" }).click();
    await expect.element(screen.getByRole("dialog")).toBeVisible();
    // Unmount while the dialog holds focus, as a sync that deletes the row would.
    const remove = screen.getByRole("button", { name: "Remove" });
    remove.element().dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await expect
      .element(screen.getByRole("heading", { name: "Accounts" }))
      .toHaveFocus();
  });

  it("also falls back when a busy form had dropped focus to the body", async () => {
    function Page() {
      const [shown, setShown] = useState(true);
      return (
        <main>
          <h1>Home</h1>
          <button type="button" onClick={() => setShown(false)}>
            Remove
          </button>
          {shown && <Probe />}
        </main>
      );
    }
    const screen = await render(<Page />);
    await screen.getByRole("button", { name: "Open" }).click();
    await expect.element(screen.getByRole("dialog")).toBeVisible();
    // A disabled Save button blurs: focus is on the body while the dialog is still open.
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);
    const remove = screen.getByRole("button", { name: "Remove" });
    remove.element().dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await expect
      .element(screen.getByRole("heading", { name: "Home" }))
      .toHaveFocus();
  });

  it("closes a dialog opened on mount (a deep link) to its opener", async () => {
    const screen = await render(<Probe startOpen />);
    await expect.element(screen.getByRole("dialog")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect
      .element(screen.getByRole("button", { name: "Open" }))
      .toHaveFocus();
  });
});
