/** One JSON line per event, which CloudWatch can search. Never pass request bodies or error reports here. */
export function log(event: string, details: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ event, ...details }));
}

export const messageOf = (error: unknown): string => {
  const cause = error instanceof Error && error.cause instanceof Error ? `: ${error.cause.message}` : '';
  return (error instanceof Error ? error.message.split('\n', 1)[0] + cause : String(error)).slice(0, 300);
};
