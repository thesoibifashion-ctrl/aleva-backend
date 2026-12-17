export interface ValidationIssue {
  path: PropertyKey[];
  message: string;
  code?: string;
  input?: unknown;
}

export function firstValidationIssueMessage(issues: readonly ValidationIssue[], fallback: string): string {
  const issue = issues[0];
  if (!issue) return fallback;
  const path = issue.path.map(String).join('.');
  const message = issue.code === 'invalid_type'
    && (('input' in issue && issue.input === undefined) || /received undefined$/.test(issue.message))
    ? 'Required' : issue.message;
  return path ? `${path}: ${message}` : message;
}
