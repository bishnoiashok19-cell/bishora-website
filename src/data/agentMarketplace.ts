export type AgentCategory = "Healthcare" | "Sales & Marketing" | "Real Estate" | "Restaurants" | "E-commerce" | "Custom";

export type MarketplaceAgent = {
  slug: string;
  name: string;
  category: AgentCategory;
  summary: string;
  description: string;
  status: "pilot-planning" | "planned";
  bestFor: string;
  capabilities: string[];
  integrations: string[];
  demoAvailable: boolean;
};

export const agentCategories: AgentCategory[] = [
  "Healthcare", "Sales & Marketing", "Real Estate", "Restaurants", "E-commerce", "Custom",
];

export const marketplaceAgents: MarketplaceAgent[] = [
  {
    slug: "clinic-ai-agent",
    name: "Clinic AI Agent",
    category: "Healthcare",
    summary: "A clinic-focused assistant for patient enquiries, appointment workflows and staff handoff.",
    description: "A configurable clinic workspace concept designed to help staff handle routine enquiries and structured appointment workflows. Clinical decisions remain with qualified professionals.",
    status: "pilot-planning",
    bestFor: "Clinics, doctors and multi-speciality practices",
    capabilities: ["Clinic FAQs and service discovery", "Doctor and availability discovery", "Appointment request workflow", "Human handoff to clinic staff", "Tenant-specific knowledge and policies"],
    integrations: ["Website chat (planned)", "Clinic booking API foundation", "Official WhatsApp Business Platform (planned)"],
    demoAvailable: true,
  },
  {
    slug: "sales-lead-agent",
    name: "Sales & Lead Agent",
    category: "Sales & Marketing",
    summary: "Qualify incoming leads, collect requirements and route prospects to the right team.",
    description: "A planned sales assistant that can capture prospect requirements, qualify enquiries using business rules and prepare a structured handoff for a sales representative.",
    status: "planned",
    bestFor: "Agencies, service providers and B2B teams",
    capabilities: ["Lead intake and qualification", "Service and product FAQs", "Lead summary for staff", "Follow-up task preparation"],
    integrations: ["Website forms (planned)", "CRM connector (to be selected)", "Email/WhatsApp after approval"],
    demoAvailable: false,
  },
  {
    slug: "real-estate-agent",
    name: "Real Estate Agent",
    category: "Real Estate",
    summary: "Handle property enquiries, capture buyer requirements and request site visits.",
    description: "A planned property enquiry assistant. Property availability and visit confirmation would always be checked against the connected business system.",
    status: "planned",
    bestFor: "Property brokers, builders and real estate teams",
    capabilities: ["Property enquiry intake", "Budget and location preferences", "Property shortlist assistance", "Site-visit request handoff"],
    integrations: ["Property inventory (planned)", "Calendar (planned)", "Messaging after approval"],
    demoAvailable: false,
  },
  {
    slug: "restaurant-agent",
    name: "Restaurant AI Agent",
    category: "Restaurants",
    summary: "Answer menu and operating-hour questions and collect table or catering enquiries.",
    description: "A planned restaurant assistant for approved menu information, opening hours, reservation requests and staff escalation.",
    status: "planned",
    bestFor: "Restaurants, cafes and catering businesses",
    capabilities: ["Menu and FAQ answers", "Opening-hour information", "Reservation request intake", "Catering enquiry handoff"],
    integrations: ["Menu/knowledge source (planned)", "Reservation system (to be selected)", "Messaging after approval"],
    demoAvailable: false,
  },
  {
    slug: "ecommerce-support-agent",
    name: "E-commerce Support Agent",
    category: "E-commerce",
    summary: "Answer store FAQs and guide customers through order-support requests.",
    description: "A planned online-store support assistant. It will only show order details or report order status after secure store integration and customer verification.",
    status: "planned",
    bestFor: "Online stores and direct-to-consumer brands",
    capabilities: ["Product and policy FAQs", "Order-support intake", "Return request preparation", "Human support handoff"],
    integrations: ["Store platform (to be selected)", "Order API (planned)", "Email support (planned)"],
    demoAvailable: false,
  },
  {
    slug: "local-business-agent",
    name: "Local Business Agent",
    category: "Custom",
    summary: "Handle enquiries, service discovery and booking requests for local service businesses.",
    description: "A planned local-business assistant for shops, salons, repair providers and professional services. Business hours, service availability and booking confirmation must come from tenant-approved records.",
    status: "planned",
    bestFor: "Local shops, salons, home-service providers and professional businesses",
    capabilities: ["Business hours and location FAQs", "Service and price-list enquiries", "Lead and booking request intake", "Staff handoff and follow-up preparation", "Tenant-specific business knowledge"],
    integrations: ["Tenant knowledge base (planned)", "Calendar or booking system (to be selected)", "Official WhatsApp/email after approval"],
    demoAvailable: false,
  },
  {
    slug: "custom-business-agent-builder",
    name: "Custom Business Agent Builder",
    category: "Custom",
    summary: "Define a tailored agent from a business workflow, approved knowledge and selected tools.",
    description: "A planned configuration workflow for scoping custom business agents. It captures business goals, users, workflows, knowledge sources, integrations, permissions and acceptance criteria; it does not autonomously publish or enable an agent.",
    status: "planned",
    bestFor: "Businesses whose workflows do not fit a standard vertical agent",
    capabilities: ["Business discovery and requirements capture", "Workflow and role mapping", "Knowledge-source and integration planning", "Tool permission and approval design", "Custom agent scope and acceptance checklist"],
    integrations: ["Custom tenant knowledge sources (subject to review)", "Approved CRM/calendar/API connectors", "Human approval before activation"],
    demoAvailable: false,
  },
];