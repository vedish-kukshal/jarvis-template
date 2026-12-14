import type { IncomingMessage, ServerResponse } from "node:http";

/** One card's state, as GET /api/setup/status lists it and POST /api/setup/key and /test return it. */
export interface CardState {
  id: string;
  state: "missing" | "saved" | "ok" | "failed";
  /** One plain sentence. For "ok": "Connected as <name>". */
  detail: string;
  /** Secrets masked to their last 4 characters ("…ab12"); plain settings as they are. Never a whole key. */
  masked: Record<string, string>;
  /** Optional: a button on the card, for a connect flow (a QR page, a sign-in). */
  link?: { label: string; url: string };
}

/** One line of the doctor, shared by the terminal command and the Ready checklist. */
export interface DoctorLine {
  state: "ok" | "missing" | "demo";
  text: string;
}

export declare function isLocalRequest(req: IncomingMessage): boolean;
/** Why the request is not from this computer (one plain sentence), or null when it is. */
export declare function localRequestProblem(req: IncomingMessage): string | null;
export declare function isSecretName(name: string): boolean;
export declare function mask(value: string | undefined | null): string;
export declare function publicValues(names: readonly string[], env?: NodeJS.ProcessEnv): Record<string, string>;
export declare function writeEnvLocal(path: string, values: Record<string, string>): void;
export declare function readEnvFile(path: string): Record<string, string>;
export declare function applyEnv(values: Record<string, string>, env?: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
export declare function readJsonBody(req: IncomingMessage, limit?: number): Promise<Record<string, unknown>>;
export declare function sendJson(res: ServerResponse, status: number, body: unknown): void;
export declare function serveSetupPage(req: IncomingMessage, res: ServerResponse, dir: string): boolean;
