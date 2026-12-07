import { MarkdownRenderChild, Plugin } from "obsidian";
import { createRoot, type Root } from "react-dom/client";
import { OPENUI_ACTION_EVENT, type OpenUIBlockSource } from "./api";
import { BlockErrorBoundary, OpenUIBlock } from "./block";
import { PortalHost } from "./portal-react-dom";

class OpenUIRenderChild extends MarkdownRenderChild {
  private root?: Root;

  constructor(
    el: HTMLElement,
    private readonly mount: (root: Root, portal: HTMLElement) => void,
    private readonly onDispose: () => void,
  ) {
    super(el);
  }

  onload() {
    this.containerEl.classList.add("openui-renderer");
    const surface = this.containerEl.createDiv({ cls: "openui-renderer-surface" });
    const portal = this.containerEl.createDiv({ cls: "openui-renderer-portals" });
    this.root = createRoot(surface);
    this.mount(this.root, portal);
  }

  onunload() {
    this.root?.unmount();
    this.root = undefined;
    this.containerEl.classList.remove("openui-renderer");
    this.containerEl.replaceChildren();
    this.onDispose();
  }
}

export default class OpenUIRendererPlugin extends Plugin {
  private readonly blocks = new Set<OpenUIRenderChild>();
  private blockSequence = 0;
  private readonly instanceId = Date.now().toString(36);

  onload() {
    this.registerMarkdownCodeBlockProcessor("openui", (code, el, context) => {
      const section = context.getSectionInfo(el);
      const source: OpenUIBlockSource = {
        path: context.sourcePath,
        lineStart: section?.lineStart,
        lineEnd: section?.lineEnd,
        blockId: `${this.instanceId}:${++this.blockSequence}`,
      };
      const child = new OpenUIRenderChild(el, (root, portal) => {
        root.render(
          <PortalHost.Provider value={portal}>
            <BlockErrorBoundary>
              <OpenUIBlock code={code} source={source} emit={event => {
                this.app.workspace.trigger(OPENUI_ACTION_EVENT, event);
              }} />
            </BlockErrorBoundary>
          </PortalHost.Provider>,
        );
      }, () => this.blocks.delete(child));
      this.blocks.add(child);
      context.addChild(child);
    });
  }

  onunload() {
    for (const block of this.blocks) block.unload();
    this.blocks.clear();
  }
}
