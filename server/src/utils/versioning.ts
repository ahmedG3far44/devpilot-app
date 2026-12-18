export type VersionBump = "major" | "minor" | "patch";

interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
}

export function parseVersion(version?: string): ParsedVersion {
  const clean = (version || "1.0.0").trim().replace(/^v/i, "");
  const parts = clean.split(".");
  const numbers = parts.map((part) => {
    const parsed = parseInt(part, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  });
  return {
    major: numbers[0] ?? 1,
    minor: numbers[1] ?? 0,
    patch: numbers[2] ?? 0,
  };
}

export function formatVersion(version: ParsedVersion): string {
  return `v${version.major}.${version.minor}.${version.patch}`;
}

/**
 * Derives the version bump from a commit message following Conventional
 * Commits. Anything that is not a feature or a breaking change is a patch.
 */
export function parseCommitBump(message?: string): VersionBump {
  const value = (message || "").trim();
  if (!value) return "patch";

  if (
    /^[\w-]+(\([^)]+\))?!:/.test(value) ||
    /BREAKING[ -]CHANGE/i.test(value)
  ) {
    return "major";
  }
  if (/^feat(\([^)]+\))?:/i.test(value)) {
    return "minor";
  }
  return "patch";
}

export function bumpVersion(current: string | undefined, bump: VersionBump): string {
  const version = parseVersion(current);
  switch (bump) {
    case "major":
      version.major += 1;
      version.minor = 0;
      version.patch = 0;
      break;
    case "minor":
      version.minor += 1;
      version.patch = 0;
      break;
    default:
      version.patch += 1;
      break;
  }
  return formatVersion(version);
}

export function nextVersionForCommit(
  current: string | undefined,
  message?: string,
): { version: string; bump: VersionBump } {
  const bump = parseCommitBump(message);
  return { version: bumpVersion(current, bump), bump };
}
