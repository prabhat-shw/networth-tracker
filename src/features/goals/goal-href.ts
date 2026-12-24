/**
 * Where a goal's detail lives (#365). The id rides in the query so the service worker's one
 * copy of `/goals/view` answers for every goal offline (ADR-0131 §3).
 */
export const goalHref = (id: string) =>
  `/goals/view?id=${encodeURIComponent(id)}`;
