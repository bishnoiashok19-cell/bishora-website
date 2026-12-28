import { describe, expect, it } from "vitest";
import {
  businessAgentBlueprints,
  createBusinessAgentDefinitions,
  buildVerticalInstruction,
  validateCustomAgentDraft,
} from "../src/business-agents.js";

describe("Phase 11 business agent blueprints", () => {
  it("defines all six non-clinic roadmap agents", () => {
    expect(Object.keys(businessAgentBlueprints).sort()).toEqual([
      "custom_business", "ecommerce", "local_services", "real_estate", "restaurant", "sales",
    ]);
  });


  it("exposes all six runtime definitions disabled with no executable tools", () => {
    const definitions = createBusinessAgentDefinitions();
    expect(definitions).toHaveLength(6);
    for (const definition of definitions) {
      expect(definition.enabled).toBe(false);
      expect(definition.toolIds).toEqual([]);
      expect(definition.allowedRoles.length).toBeGreaterThan(0);
    }
  });

  it("requires human approval for consequential vertical actions", () => {
    for (const blueprint of Object.values(businessAgentBlueprints)) {
      expect(blueprint.approvalGatedActions.length).toBeGreaterThan(0);
      expect(blueprint.activationRequirements).toContain("Verified tenant membership and role-based access");
    }
  });

  it("builds a safe sales instruction with no invented availability", () => {
    const prompt = buildVerticalInstruction("sales");
    expect(prompt).toContain("Never invent prices, availability");
    expect(prompt).toContain("explicit, session-bound user confirmation");
  });

  it("accepts a bounded custom builder draft", () => {
    const result = validateCustomAgentDraft({
      businessName: "Sample Services",
      businessGoal: "Capture and route service enquiries to staff.",
      targetUsers: ["Customers", "Staff"],
      workflowSteps: ["Collect service request", "Prepare staff handoff"],
      knowledgeSources: ["Approved service catalogue"],
      integrations: ["CRM"],
      allowedRoles: ["business_owner", "staff"],
      successCriteria: ["90% of enquiries receive a handoff summary"],
      dataSensitivity: "internal",
    });
    expect(result.valid).toBe(true);
    expect(result.draft?.businessName).toBe("Sample Services");
  });

  it("rejects secrets, unknown fields and production activation flags", () => {
    const result = validateCustomAgentDraft({
      businessName: "Sample Services",
      businessGoal: "Capture and route service enquiries to staff.",
      targetUsers: ["Customers"],
      workflowSteps: ["Collect service request"],
      knowledgeSources: ["Approved service catalogue"],
      integrations: ["CRM"],
      allowedRoles: ["business_owner"],
      successCriteria: ["All requests are reviewed"],
      dataSensitivity: "internal",
      apiKey: "do-not-accept",
      enabled: true,
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((error) => error.includes("Unknown fields"))).toBe(true);
  });

  it("rejects sensitive data field names in builder descriptions", () => {
    const result = validateCustomAgentDraft({
      businessName: "Sample Services",
      businessGoal: "Capture and route service enquiries to staff.",
      targetUsers: ["Customers"],
      workflowSteps: ["Collect patient medical record"],
      knowledgeSources: [],
      integrations: [],
      allowedRoles: ["business_owner"],
      successCriteria: ["All requests are reviewed"],
      dataSensitivity: "regulated",
    });
    expect(result.valid).toBe(false);
  });
});
