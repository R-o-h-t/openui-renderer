# OpenUI Renderer

Put a fenced `openui` block in a Markdown note and open it in Reading View or Live Preview. In Live Preview, move the cursor outside the fence to interact with it. Copy the complete [contact form example](examples/Contact%20form.md) into a note to try it.

```openui
root = Stack([TextContent("OpenUI in Obsidian", "large-heavy"), Button("Say hello", @Obsidian("hello", {greeting: "Hello!"}))])
```

The renderer includes the official OpenUI built-in library. The contact-form format also accepts the older forms argument order, string validation rules, and string button actions. Field values last until Obsidian re-renders or closes the block.

## Workspace action bridge

Another Obsidian plugin can subscribe through `app.workspace.on`. The TypeScript contract is in [src/api.ts](src/api.ts).

```ts
this.registerEvent(this.app.workspace.on("openui-renderer:action", (event: OpenUIActionEventV1) => {
  if (event.action.type !== "submit" || event.form?.name !== "contact") return;
  // Read event.form.values after deciding how to handle the submission.
  event.respond({ status: "success", message: "Contact form received" });
}));
```

- `@Obsidian("submit", {...})` and legacy `"submit:contact"` validate the enclosing form before dispatching. The legacy action has type `submit` and `params.id` equal to `contact`. The `form.values` snapshot contains plain field values.
- Legacy `"action:cancel_contact"` dispatches type `action` with `params.id` equal to `cancel_contact`. Listeners define what Cancel does.
- `@OpenUrl` dispatches `open_url`, and `@ToAssistant` dispatches `continue_conversation`. A `Button` with several external actions dispatches one `batch` event with the ordered actions in `params.actions`. OpenUI reactive state actions remain local to the block.
- The source contains the vault-relative note path, Obsidian's zero-based section lines when available, and a block ID valid for that render. The first response to the latest action updates its inline status. Listeners can respond asynchronously while the block is mounted.
- Actions carry note-controlled data. A listener should validate the source, action type, and values before performing a write or network request. The renderer runs without an OpenUI service connection and shows a diagnostic for tool calls.

## Build and install

Run `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm test`, and `pnpm build` in this directory. The build writes `main.js` and `styles.css` beside `manifest.json`. To install in a different vault, copy those three files into its `.obsidian/plugins/openui-renderer/` folder, then enable **OpenUI Renderer** in **Settings → Community plugins**. For this vault, reload Obsidian to pick up the configured plugin.
