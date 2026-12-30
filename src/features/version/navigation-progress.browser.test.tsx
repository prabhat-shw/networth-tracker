// A tapped link shows that it is loading until the screen changes (#368).
import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { Progress } from "./navigation-progress";

// The link would leave the test page: stop it as the app router's Link does.
const stay = (e: React.MouseEvent) => e.preventDefault();

const Screen = ({ path }: { path: string }) => (
  <>
    <Progress path={path} />
    <a href="/accounts" onClick={stay}>
      Accounts
    </a>
    <a href={path} onClick={stay}>
      Here
    </a>
    <a href="https://example.com/x" onClick={stay}>
      Elsewhere
    </a>
    <a href="/goals" target="_blank" onClick={stay} rel="noopener">
      New tab
    </a>
  </>
);

describe("NavigationProgress", () => {
  it("shows from a tap on an in-app link until the screen changes", async () => {
    const screen = await render(<Screen path="/" />);
    expect(page.getByRole("status").query()).toBeNull();
    await page.getByRole("link", { name: "Accounts" }).click();
    await expect.element(page.getByRole("status")).toBeVisible();
    await expect.element(page.getByText("Loading…")).toBeInTheDocument();

    await screen.rerender(<Screen path="/accounts" />);
    await expect.poll(() => page.getByRole("status").query()).toBeNull();
  });

  it("ignores this screen, other sites and new tabs", async () => {
    await render(<Screen path="/" />);
    for (const name of ["Here", "Elsewhere", "New tab"]) {
      await page.getByRole("link", { name }).click();
      expect(page.getByRole("status").query(), name).toBeNull();
    }
  });

  it("gives up if the screen never changes", async () => {
    await render(
      <>
        <Progress path="/" giveUpMs={200} />
        <a href="/accounts" onClick={stay}>
          Accounts
        </a>
      </>,
    );
    await page.getByRole("link", { name: "Accounts" }).click();
    await expect.element(page.getByRole("status")).toBeVisible();
    await expect.poll(() => page.getByRole("status").query()).toBeNull();
  });
});
