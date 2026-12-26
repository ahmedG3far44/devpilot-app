import env from "../config/env";

interface DnsRecord {
  name: string;
  type: string;
}

interface CloudflareResponse<T> {
  success: boolean;
  result: T;
  result_info?: { total_pages?: number };
}

async function readCloudflare<T>(path = "") {
  const url = `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(env.CF_ZONE_ID)}${path}`;
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${env.CF_API_TOKEN}` },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Cloudflare returned HTTP ${response.status}`);
  const data: CloudflareResponse<T> = await response.json();
  if (!data.success || !data.result) throw new Error("Cloudflare response was unsuccessful");
  return data;
}

export function normalizeHostname(name: string) {
  return name.trim().toLowerCase().replace(/\.$/, "");
}

export async function readDomainZone() {
  const { result: zone } = await readCloudflare<{ name: string; status: string }>();
  const records: DnsRecord[] = [];
  let page = 1;
  let pages: number;
  do {
    const data = await readCloudflare<DnsRecord[]>(`/dns_records?per_page=100&page=${page}`);
    records.push(...data.result);
    pages = data.result_info?.total_pages ?? 1;
    page++;
  } while (page <= pages);
  return { name: normalizeHostname(zone.name), active: zone.status === "active", records };
}

export function domainInventory(
  baseDomain: string,
  zone: Awaited<ReturnType<typeof readDomainZone>> | null,
  projects: { production_url?: string }[],
) {
  const appCounts = new Map<string, number>();
  for (const project of projects) {
    if (!project.production_url) continue;
    try {
      const name = normalizeHostname(new URL(project.production_url).hostname);
      if (name && (name === baseDomain || name.endsWith(`.${baseDomain}`))) {
        appCounts.set(name, (appCounts.get(name) ?? 0) + 1);
      }
    } catch {
      continue;
    }
  }

  const zoneNodes = new Set<string>();
  const typesByHost = new Map<string, Set<string>>();
  for (const record of zone?.records ?? []) {
    const name = normalizeHostname(record.name);
    if (name !== baseDomain && !name.endsWith(`.${baseDomain}`)) continue;
    for (let node = name; node !== baseDomain; node = node.slice(node.indexOf(".") + 1)) {
      zoneNodes.add(node);
    }
    if (["A", "AAAA", "CNAME"].includes(record.type)) {
      const types = typesByHost.get(name) ?? new Set<string>();
      types.add(record.type);
      typesByHost.set(name, types);
    }
  }
  zoneNodes.add(baseDomain);

  const names = new Set([...appCounts.keys(), ...typesByHost.keys()]);
  const rows = [...names].sort().map((name) => {
    let matchingName = name;
    if (!zoneNodes.has(name)) {
      let ancestor = name;
      do {
        ancestor = ancestor.slice(ancestor.indexOf(".") + 1);
      } while (!zoneNodes.has(ancestor));
      matchingName = `*.${ancestor}`;
    }
    const recordTypes = [...(typesByHost.get(matchingName) ?? [])].sort();
    const status = !zone ? "unverified" : zone.active && recordTypes.length ? "active" : "pending";
    return { name, status, recordTypes, appCount: appCounts.get(name) ?? 0 };
  });
  const appCount = [...appCounts.values()].reduce((total, count) => total + count, 0);
  return { rows, appCount };
}
