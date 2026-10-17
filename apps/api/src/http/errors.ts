/**
 * Error envelope (PLAN.md §9.1). Every API error returns:
 *   { error: { code, message, fields? } }
 * with a stable string code; HTTP status carries the class.
 */
import type { z } from "zod";

export interface ErrorBody {
  error: {
    code: string;
    message: string;
    fields?: Record<string, string[]>;
  };
}

export function envelope(code: string, message: string, fields?: Record<string, string[]>): ErrorBody {
  return fields ? { error: { code, message, fields } } : { error: { code, message } };
}

/** Zod issues → the `fields` map, keyed by dotted path (`body` for root issues). */
export function zodFields(err: z.ZodError): Record<string, string[]> {
  const fields: Record<string, string[]> = {};
  for (const issue of err.issues) {
    const key = issue.path.join(".") || "body";
    (fields[key] ??= []).push(issue.message);
  }
  return fields;
}
