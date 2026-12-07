import { createContext, useContext, type ReactNode } from "react";
import ReactDOM, { createPortal as createReactPortal } from "react-dom";

export * from "react-dom";
export const PortalHost = createContext<HTMLElement | null>(null);

function BlockPortal({ children, target }: {
  children: ReactNode;
  target: Element | DocumentFragment;
}) {
  const host = useContext(PortalHost);
  return createReactPortal(children, host ?? target);
}

// Keep third-party overlays inside the block's theme and lifecycle.
export function createPortal(
  children: ReactNode,
  target: Element | DocumentFragment,
  key?: string | number | null,
) {
  if (target !== target.ownerDocument?.body) return createReactPortal(children, target, key);
  return <BlockPortal target={target} key={key}>{children}</BlockPortal>;
}

export default { ...ReactDOM, createPortal };
