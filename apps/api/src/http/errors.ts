/**
 * Error envelope (PLAN.md §9.1). Every API error returns:
 *   { error: { code, message, fields? } }
 * with a stable string code; HTTP status carries the class.
 */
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
