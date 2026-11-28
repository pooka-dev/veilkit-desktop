import { expect } from "vitest";

type Matcher = (received: unknown) => { pass: boolean; message: () => string };

const element = (received: unknown) => received as HTMLElement | null;

const matchers: Record<string, Matcher> = {
  toBeInTheDocument: (received) => ({
    pass: element(received)?.isConnected === true,
    message: () => "expected the element to be in the document",
  }),
  toBeDisabled: (received) => ({
    pass: (element(received) as HTMLButtonElement | null)?.disabled === true,
    message: () => "expected the element to be disabled",
  }),
  toBeChecked: (received) => ({
    pass: element(received)?.getAttribute("aria-checked") === "true",
    message: () => "expected the element to be checked",
  }),
};

expect.extend(matchers);

declare module "vitest" {
  // Type parameters must match vitest's declaration for the interfaces to merge.
  interface Matchers<R extends void | Promise<void> = void | Promise<void>, T = unknown> {
    toBeInTheDocument(): R;
    toBeDisabled(): R;
    toBeChecked(): R;
  }
}
