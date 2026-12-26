export function githubRepositoryPath(url?: string): string | null {
  const path = url?.trim().match(/^(?:(?:https?|git):\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)(.+)$/i)?.[1];
  const match = /^([a-z0-9_-]+)\/([a-z0-9_.-]+)\/?$/i.exec(path ?? "");
  if (!match) return null;

  const [, owner, name] = match;
  const repository = name.replace(/\.git$/i, "");
  if (!repository || repository === "." || repository === "..") return null;
  return `${owner}/${repository}`;
}
