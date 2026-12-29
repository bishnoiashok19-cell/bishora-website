import type { VerticalReadAdapter, WorkflowScope } from "../../agent-runtime/src/vertical-workflows.js";

type CatalogVertical = "real_estate" | "restaurant" | "ecommerce" | "local_services";
type CatalogRow = { id: string; recordType: string; recordJson: string; updatedAt: string };
type CatalogDb = D1Database;

const TYPES: Readonly<Record<CatalogVertical, readonly string[]>> = {
  real_estate: ["property", "business_policy"],
  restaurant: ["menu_item", "business_policy"],
  ecommerce: ["product", "business_policy"],
  local_services: ["service", "business_policy"],
};

function safeRecord(raw: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const record = value as Record<string, unknown>;
    const safe: Record<string, unknown> = {};
    for (const key of ["name", "title", "description", "location", "propertyType", "priceLabel", "category", "serviceArea", "hours", "policy", "features", "statusLabel"]) {
      const item = record[key];
      if (typeof item === "string" && item.trim()) safe[key] = item.trim().slice(0, 300);
      else if (Array.isArray(item) && item.length <= 12 && item.every(v => typeof v === "string")) safe[key] = item.map(v => String(v).slice(0, 100));
    }
    return Object.keys(safe).length ? safe : null;
  } catch {
    return null;
  }
}

class D1TenantCatalogReadAdapter implements VerticalReadAdapter {
  constructor(private readonly db: CatalogDb, private readonly vertical: CatalogVertical) {}

  async lookup(scope: WorkflowScope, query: string) {
    const allowedTypes = TYPES[this.vertical];
    const placeholders = allowedTypes.map(() => "?").join(",");
    const result = await this.db.prepare(
      `SELECT id,record_type AS recordType,record_json AS recordJson,updated_at AS updatedAt
       FROM customer_vertical_catalog_records
       WHERE tenant_id=? AND vertical=? AND status='active' AND record_type IN (${placeholders})
       ORDER BY updated_at DESC LIMIT 100`,
    ).bind(scope.tenantId, this.vertical, ...allowedTypes).all<CatalogRow>();

    const terms = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(term => term.length >= 2).slice(0, 8);
    const matches = result.results.flatMap(row => {
      const record = safeRecord(row.recordJson);
      if (!record) return [];
      const haystack = JSON.stringify(record).toLowerCase();
      if (terms.length && !terms.some(term => haystack.includes(term))) return [];
      return [{ id: row.id, type: row.recordType, record, updatedAt: row.updatedAt }];
    }).slice(0, 8);

    if (!matches.length) return null;
    const summary = matches.map(item => {
      const label = String(item.record.name ?? item.record.title ?? item.type);
      const detail = Object.entries(item.record)
        .filter(([key]) => key !== "name" && key !== "title")
        .map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(", ") : String(value)}`)
        .join("; ");
      return detail ? `${label} — ${detail}` : label;
    }).join("\n").slice(0, 4_000);
    return {
      summary,
      sources: matches.map(item => `tenant-catalog:${item.id}`),
      observedAt: matches.map(item => item.updatedAt).sort().at(-1) ?? new Date().toISOString(),
    };
  }
}

/** Read-only adapters over records explicitly maintained by each tenant in its own workspace. */
export function createD1TenantCatalogReadAdapters(db: CatalogDb): Partial<Record<CatalogVertical, VerticalReadAdapter>> {
  return {
    real_estate: new D1TenantCatalogReadAdapter(db, "real_estate"),
    restaurant: new D1TenantCatalogReadAdapter(db, "restaurant"),
    ecommerce: new D1TenantCatalogReadAdapter(db, "ecommerce"),
    local_services: new D1TenantCatalogReadAdapter(db, "local_services"),
  };
}
