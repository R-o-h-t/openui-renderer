export const OPENUI_ACTION_EVENT = "openui-renderer:action";

export interface OpenUIBlockSource {
  path: string;
  lineStart?: number;
  lineEnd?: number;
  blockId: string;
}

export interface OpenUIActionResponse {
  status: "success" | "error";
  message?: string;
}

export interface OpenUIActionEventV1 {
  version: 1;
  eventId: string;
  action: {
    type: string;
    raw?: string;
    label: string;
    params: Record<string, unknown>;
  };
  form?: {
    name?: string;
    values: Record<string, unknown>;
  };
  source: OpenUIBlockSource;
  respond(result: OpenUIActionResponse): void;
}
