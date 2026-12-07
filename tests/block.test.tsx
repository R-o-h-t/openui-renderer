// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { cleanup, render, screen, within, waitFor, act, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { OpenUIBlock } from "../src/block";
import type { OpenUIActionEventV1 } from "../src/api";

const example = readFileSync("examples/Contact form.md", "utf8").match(/```openui\n([\s\S]*?)\n```/)![1];
const source = { path: "Contact form.md", blockId: "example", lineStart: 2, lineEnd: 15 };
const show = (code = example, emit = vi.fn<(event: OpenUIActionEventV1) => void>(), id = source.blockId) =>
  ({ ...render(<OpenUIBlock code={code} source={{ ...source, blockId: id }} emit={emit} />), emit });

afterEach(cleanup);
beforeAll(() => {
  HTMLElement.prototype.scrollIntoView ??= () => {};
  HTMLElement.prototype.scrollTo ??= () => {};
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});

describe("OpenUI rendering and actions", () => {
  it("renders the exact contact form, validates, and submits all fields", async () => {
    const { emit } = show();
    const user = userEvent.setup();
    const submit = await screen.findByRole("button", { name: "Submit" });
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(submit.className).toContain("primary");
    expect(cancel.className).toContain("secondary");
    expect(screen.getByText("Contact Us")).toBeTruthy();
    const subject = screen.getByRole("combobox", { name: /Subject/ });
    expect(subject.textContent).toBe("Select a subject...");
    expect(screen.getByPlaceholderText("How can we help?").getAttribute("rows")).toBe("6");

    await user.click(submit);
    expect(emit).not.toHaveBeenCalled();
    expect(screen.getAllByText(/required/i).length).toBeGreaterThanOrEqual(5);

    const name = screen.getByRole("textbox", { name: /Name/ });
    const email = screen.getByRole("textbox", { name: /Email/ });
    const phone = screen.getByRole("textbox", { name: /Phone/ });
    const message = screen.getByRole("textbox", { name: /Message/ });
    fireEvent.change(name, { target: { value: "A" } });
    fireEvent.change(email, { target: { value: "bad" } });
    fireEvent.change(phone, { target: { value: "123456789012345678901" } });
    fireEvent.change(message, { target: { value: "Short" } });
    await user.click(submit);
    expect(emit).not.toHaveBeenCalled();
    expect(screen.getByText(/valid email/i)).toBeTruthy();
    expect(screen.getByText(/at least 2 characters/i)).toBeTruthy();
    expect(screen.getByText(/no more than 20 characters/i)).toBeTruthy();
    expect(screen.getByText(/at least 10 characters/i)).toBeTruthy();

    await user.click(cancel);
    expect(emit).toHaveBeenLastCalledWith(expect.objectContaining({
      action: { type: "action", raw: "action:cancel_contact", label: "Cancel", params: { id: "cancel_contact" } },
    }));

    fireEvent.change(name, { target: { value: "Ada" } });
    fireEvent.change(email, { target: { value: "ada@example.com" } });
    fireEvent.change(phone, { target: { value: "+1 555 123 4567" } });
    fireEvent.change(message, { target: { value: "Please send details." } });
    // Radix's keyboard path works without a browser pointer layout engine.
    fireEvent.keyDown(subject, { key: "Enter" });
    for (const option of ["General inquiry", "Support", "Sales", "Billing", "Feedback"]) {
      expect(await screen.findByRole("option", { name: option })).toBeTruthy();
    }
    await user.click(screen.getByRole("option", { name: "Support" }));
    fireEvent.keyDown(name, { key: "Enter" });

    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit).toHaveBeenLastCalledWith(expect.objectContaining({
      version: 1,
      source,
      action: { type: "submit", raw: "submit:contact", label: "Submit", params: { id: "contact" } },
      form: { name: "contact", values: {
        name: "Ada", email: "ada@example.com", phone: "+1 555 123 4567",
        subject: "support", message: "Please send details.",
      } },
    }));
    expect(screen.getByRole("status").textContent).toBe("Action dispatched");
    act(() => emit.mock.calls[0][0].respond({ status: "error", message: "Stale" }));
    expect(screen.getByRole("status").textContent).toBe("Action dispatched");
    act(() => emit.mock.calls[1][0].respond({ status: "success", message: "Saved by listener" }));
    expect(screen.getByRole("status").textContent).toBe("Saved by listener");
  });

  it("supports modern forms and combines explicit multi-step button actions", async () => {
    const { emit } = show([
      'root = Form("test", Buttons([send, launch]), [FormControl("Name", Input("name", null, "text", {required: true}))])',
      'send = Button("Send", @Obsidian("submit", {key: "value"}), "secondary")',
      'launch = Button("Launch", Action([@OpenUrl("https://example.com"), @ToAssistant("Follow up")]), "secondary")',
    ].join("\n"));
    const send = await screen.findByRole("button", { name: "Send" });
    fireEvent.click(send);
    expect(emit).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox", { name: /Name/ }), { target: { value: "Ada" } });
    fireEvent.click(send);
    expect(emit.mock.calls[0][0].action).toEqual({ type: "submit", label: "Send", params: { key: "value" } });
    fireEvent.click(screen.getByRole("button", { name: "Launch" }));
    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit.mock.calls[1][0].action).toEqual({
      type: "batch", label: "Launch", params: { actions: [
        { type: "open_url", label: "Launch", params: { url: "https://example.com" } },
        { type: "continue_conversation", label: "Launch", params: { message: "Follow up" } },
      ] },
    });
  });

  it("isolates labels, form values, and action status across blocks and remounts", async () => {
    const a = show();
    const b = show(example, undefined, "sibling");
    const first = await within(a.container).findByRole("textbox", { name: /Name/ });
    const second = await within(b.container).findByRole("textbox", { name: /Name/ });
    expect(first.id).not.toBe(second.id);
    fireEvent.change(first, { target: { value: "Ada" } });
    expect((second as HTMLInputElement).value).toBe("");
    fireEvent.click(within(a.container).getByRole("button", { name: "Cancel" }));
    expect(b.emit).not.toHaveBeenCalled();
    expect(within(b.container).queryByRole("status")).toBeNull();
    a.unmount();
    act(() => a.emit.mock.calls[0][0].respond({ status: "success" }));
    const reopened = show(example, undefined, "reopened");
    expect((await within(reopened.container).findByRole("textbox", { name: /Name/ }) as HTMLInputElement).value).toBe("");
  });

  it("reports bad components and disabled tools while valid siblings remain usable", async () => {
    const { emit } = show([
      'root = Stack([TextContent("Visible"), bad, button])',
      'bad = UnknownComponent("bad")',
      'query = Query("lookup", {}, {})',
      'mutation = Mutation("write", {})',
      'button = Button("Run", @Run(mutation))',
    ].join("\n"));
    expect(await screen.findByText("Visible")).toBeTruthy();
    const errors = await screen.findByRole("alert");
    await waitFor(() => expect(errors.textContent).toMatch(/UnknownComponent/));
    expect(errors.textContent).toMatch(/unavailable/);
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(emit).not.toHaveBeenCalled();
  });

  it("reports malformed source in its own block", async () => {
    show('root = Stack([');
    expect(await screen.findByRole("alert")).toBeTruthy();
  });

  it("renders a table inside the built-in tabs and switches panels", async () => {
    const user = userEvent.setup();
    show([
      'root = Stack([Tabs([one, two])])',
      'one = TabItem("results", "Results", [Table([Col("Name", ["Ada", "Grace"])])])',
      'two = TabItem("notes", "Notes", [TextContent("Other panel")])',
    ].join("\n"));
    expect(await screen.findByRole("table")).toBeTruthy();
    expect(screen.getByText("Grace")).toBeTruthy();
    await user.click(screen.getByRole("tab", { name: "Notes" }));
    expect(await screen.findByText("Other panel")).toBeTruthy();
  });
});
