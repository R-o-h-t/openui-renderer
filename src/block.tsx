import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { Renderer, type ActionEvent, type OpenUIError, type ParseResult } from "@openuidev/react-lang";
import type { OpenUIActionEventV1, OpenUIActionResponse, OpenUIBlockSource } from "./api";
import { normalizeOpenUI } from "./compat";
import { BRIDGE_ACTION, CaptureAction, LEGACY_ACTION, obsidianLibrary } from "./library";

type Props = {
  code: string;
  source: OpenUIBlockSource;
  emit(event: OpenUIActionEventV1): void;
};

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

function formValues(state: unknown): Record<string, unknown> {
  const entries = Object.entries(record(state)).map(([key, entry]) => {
    const wrapped = record(entry);
    return [key, "componentType" in wrapped && "value" in wrapped ? wrapped.value : entry];
  });
  return structuredClone(Object.fromEntries(entries));
}

function convertAction(event: ActionEvent, label?: string): OpenUIActionEventV1["action"] {
  const { type, params, humanFriendlyMessage } = event;
  const displayLabel = label || humanFriendlyMessage || type;
  if (type === LEGACY_ACTION && typeof params.raw === "string") {
    const raw = params.raw;
    const separator = raw.indexOf(":");
    return {
      type: separator < 0 ? raw : raw.slice(0, separator),
      raw, label: displayLabel,
      params: separator < 0 ? {} : { id: raw.slice(separator + 1) },
    };
  }
  if (type === BRIDGE_ACTION && typeof params.type === "string") {
    return { type: params.type, label: displayLabel, params: record(params.params) };
  }
  return {
    type,
    label: displayLabel,
    params: type === "continue_conversation" && humanFriendlyMessage
      ? { ...params, message: humanFriendlyMessage } : { ...params },
  };
}

export class BlockErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed
      ? <p className="openui-renderer-errors" role="alert">OpenUI could not render this block. Check its source.</p>
      : this.props.children;
  }
}

export function OpenUIBlock({ code, source, emit }: Props) {
  const [normalized] = useState(() => normalizeOpenUI(code));
  const [errors, setErrors] = useState<OpenUIError[]>([]);
  const [parseResult, setParseResult] = useState<ParseResult | null>(null);
  const [status, setStatus] = useState<OpenUIActionResponse & { dispatched?: boolean }>();
  const click = useRef<ActionEvent[] | undefined>(undefined);
  const generation = useRef(0);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  function dispatch(events: ActionEvent[], label?: string) {
    if (!active.current || events.length === 0) return;
    const first = events[0];
    const actions = events.map(event => convertAction(event, label));
    const current = ++generation.current;
    const formName = first.formName;
    const form = formName
      ? { name: formName, values: formValues(first.formState?.[formName]) }
      : undefined;
    let responded = false;
    setStatus({ status: "success", dispatched: true });
    try {
      emit({
        version: 1,
        eventId: `${source.blockId}:${current}`,
        action: actions.length === 1 ? actions[0] : {
          type: "batch",
          label: label || actions[0].label,
          params: { actions },
        },
        form,
        source: { ...source },
        respond(result) {
          if (!active.current || current !== generation.current || responded) return;
          responded = true;
          setStatus(result);
        },
      });
    } catch {
      if (!responded) setStatus({ status: "error", message: "An action listener failed." });
    }
  }

  function capture(label: string, trigger: () => void) {
    const events: ActionEvent[] = [];
    click.current = events;
    try {
      trigger();
    } finally {
      click.current = undefined;
      dispatch(events, label);
    }
  }

  const messages = new Set(normalized.diagnostics);
  for (const error of errors) {
    if (error.source === "query" || error.source === "mutation") continue;
    messages.add(error.statementId ? `${error.statementId}: ${error.message}` : error.message);
  }
  if (parseResult?.meta.unresolved.length) {
    messages.add(`Unresolved references: ${parseResult.meta.unresolved.join(", ")}.`);
  }
  if (parseResult?.meta.incomplete) messages.add("This OpenUI block contains an incomplete statement.");

  return (
    <CaptureAction.Provider value={capture}>
      <div onKeyDown={event => {
        const input = event.target as HTMLInputElement;
        if (event.key !== "Enter" || event.nativeEvent.isComposing || event.defaultPrevented
          || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey
          || !input.matches('input[type="text"], input[type="email"], input[type="number"], input[type="url"], input[type="password"]')) return;
        const submit = input.closest('[role="form"]')?.querySelector<HTMLButtonElement>("[data-openui-submit]");
        if (!submit) return;
        event.preventDefault();
        event.stopPropagation();
        submit.click();
      }}>
        <Renderer
          library={obsidianLibrary}
          response={normalized.source}
          onParseResult={setParseResult}
          onError={setErrors}
          onAction={(event) => {
            if (click.current) click.current.push(event);
            else dispatch([event]);
          }}
        />
      </div>
      {messages.size > 0 && (
        <div className="openui-renderer-errors" role="alert">
          <strong>OpenUI block diagnostics</strong>
          <ul>{[...messages].map(message => <li key={message}>{message}</li>)}</ul>
        </div>
      )}
      {status && (
        <p className="openui-renderer-status" data-status={status.status} role="status">
          {status.message ?? (status.dispatched ? "Action dispatched" : status.status === "success" ? "Action handled" : "Action failed")}
        </p>
      )}
    </CaptureAction.Provider>
  );
}
