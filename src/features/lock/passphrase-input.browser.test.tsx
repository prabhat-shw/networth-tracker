// PassphraseInput (#375): show/hide toggle that keeps focus, the cursor and the label.
import { describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { PassphraseInput } from "./passphrase-input";

function Form({ onSubmit = () => {} }: { onSubmit?: () => void }) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <label htmlFor="p">Passphrase</label>
      <PassphraseInput
        id="p"
        name="passphrase"
        autoComplete="current-password"
      />
      <button type="submit">Unlock</button>
    </form>
  );
}

describe("PassphraseInput", () => {
  it("is hidden by default, and only the field matches the label", async () => {
    const screen = await render(<Form />);
    const field = screen.getByLabelText("Passphrase");
    await expect.element(field).toHaveAttribute("type", "password");
    await expect
      .element(field)
      .toHaveAttribute("autocomplete", "current-password");
    expect(screen.getByLabelText("Passphrase").elements()).toHaveLength(1);
    await expect
      .element(screen.getByRole("button", { name: "Show passphrase" }))
      .toHaveAttribute("aria-pressed", "false");
  });

  it("shows and hides, keeping focus and the cursor in the field", async () => {
    const screen = await render(<Form />);
    const field = screen.getByLabelText("Passphrase");
    await field.fill("correct horse battery");
    const input = field.element() as HTMLInputElement;
    input.focus();
    input.setSelectionRange(3, 3);

    await screen.getByRole("button", { name: "Show passphrase" }).click();
    await expect.element(field).toHaveAttribute("type", "text");
    await expect
      .element(screen.getByRole("button", { name: "Hide passphrase" }))
      .toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(3);
    expect(input.value).toBe("correct horse battery");

    await screen.getByRole("button", { name: "Hide passphrase" }).click();
    await expect.element(field).toHaveAttribute("type", "password");
    await expect.poll(() => document.activeElement).toBe(input);
  });

  it("hides again after the form submits", async () => {
    let submitted = 0;
    const screen = await render(<Form onSubmit={() => submitted++} />);
    await screen.getByLabelText("Passphrase").fill("words");
    await screen.getByRole("button", { name: "Show passphrase" }).click();
    await expect
      .element(screen.getByLabelText("Passphrase"))
      .toHaveAttribute("type", "text");
    await userEvent.keyboard("{Enter}");
    expect(submitted).toBe(1);
    await expect
      .element(screen.getByLabelText("Passphrase"))
      .toHaveAttribute("type", "password");
  });

  it("names the button by its noun", async () => {
    const screen = await render(
      <>
        <label htmlFor="pdf">PDF password</label>
        <PassphraseInput id="pdf" noun="password" />
      </>,
    );
    await expect
      .element(screen.getByRole("button", { name: "Show password" }))
      .toBeVisible();
  });
});
