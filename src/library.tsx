import { createContext, useContext, useId, useLayoutEffect, useRef } from "react";
import {
  defineAction, defineComponent, useFormName, useFormValidation, useTriggerAction,
  type ActionPlan,
} from "@openuidev/react-lang";
import { openuiLibrary } from "@openuidev/react-ui/genui-lib";
import { Button as ButtonView } from "@openuidev/react-ui/Button";
import { z } from "zod/v4";

export const BRIDGE_ACTION = "Obsidian";
export const LEGACY_ACTION = "ObsidianLegacy";

export const CaptureAction = createContext((label: string, trigger: () => void) => trigger());

const bridgeAction = defineAction({
  name: BRIDGE_ACTION,
  description: "Dispatch an action to Obsidian workspace listeners",
  params: z.object({ type: z.string().min(1), params: z.record(z.string(), z.unknown()).optional() }),
});

const legacyAction = defineAction({
  name: LEGACY_ACTION,
  description: "Compatibility action for older OpenUI button strings",
  params: z.object({ raw: z.string() }),
});

function isSubmit(step: ActionPlan["steps"][number], primary: boolean): boolean {
  if (step.type === "continue_conversation") return primary;
  if (step.type !== "custom_action") return false;
  if (step.name === BRIDGE_ACTION) return step.params.type === "submit";
  if (step.name === LEGACY_ACTION) return String(step.params.raw).startsWith("submit:");
  return primary;
}

const button = defineComponent({
  name: "Button",
  props: openuiLibrary.components.Button.props,
  description: "Clickable button",
  component: ({ props }) => {
    const formName = useFormName();
    const validation = useFormValidation();
    const trigger = useTriggerAction();
    const capture = useContext(CaptureAction);
    const variant = props.variant ?? "primary";
    const action = props.action as ActionPlan | undefined;
    const plan = Array.isArray(action?.steps)
      ? { steps: action.steps.filter(step => step.type !== "run") } : undefined;
    const submit = Boolean(formName) && (plan
      ? plan.steps.some(step => isSubmit(step, variant === "primary")) : variant === "primary");
    const label = String(props.label);
    return (
      <ButtonView
        type="button"
        variant={variant}
        size={props.size ?? "medium"}
        buttonType={props.type}
        data-openui-submit={submit ? "" : undefined}
        onClick={() => {
          if (submit && validation && !validation.validateForm()) return;
          capture(label, () => { void trigger(label, formName, plan ?? action); });
        }}
      >
        {label}
      </ButtonView>
    );
  },
});

// Keep upstream field behavior while associating each label with its own rendered
// control. Upstream uses field names as IDs, which repeat across blocks and notes.
const upstreamControl = openuiLibrary.components.FormControl;
const formControl = defineComponent({
  ...upstreamControl,
  component: (props) => {
    const container = useRef<HTMLDivElement>(null);
    const id = useId();
    useLayoutEffect(() => {
      const wrapper = container.current;
      if (!wrapper) return;
      const associate = () => {
        const label = wrapper.querySelector("label");
        const controls = wrapper.querySelectorAll<HTMLElement>(
          'input:not([type="hidden"]), textarea, button[role="combobox"]',
        );
        if (!label || controls.length !== 1) return;
        const control = controls[0];
        control.id = id;
        label.htmlFor = id;
        const hint = wrapper.querySelector<HTMLElement>(".openui-hint");
        if (hint) {
          hint.id = `${id}-hint`;
          control.setAttribute("aria-describedby", hint.id);
        } else {
          control.removeAttribute("aria-describedby");
        }
        control.setAttribute("aria-invalid", String(Boolean(hint?.classList.contains("openui-hint-error"))));
      };
      associate();
      const observer = new MutationObserver(associate);
      observer.observe(wrapper, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
      return () => observer.disconnect();
    }, [id]);
    return <div className="openui-renderer-field" ref={container}><upstreamControl.component {...props} /></div>;
  },
});

export const obsidianLibrary = openuiLibrary.extend!({
  components: { override: [button, formControl] },
  actions: { add: [bridgeAction, legacyAction] },
});
