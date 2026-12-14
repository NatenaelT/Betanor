import { z } from "zod";

export const companyIntelligenceSchema = z.object({
  legal_structure: z.string().trim().max(120),
  established: z.number().int().min(1900).max(2100),
  country: z.string().trim().min(1).max(100),
  city: z.string().trim().min(1).max(100),
  sub_city: z.string().trim().max(100),
  woreda: z.string().trim().max(30),
  general_manager: z.string().trim().max(160),
  commercial_registration: z.string().trim().max(120),
  website: z.string().url().refine(value => value.startsWith("https://"), "Use an HTTPS website"),
  email: z.string().email().max(254),
  motto: z.string().trim().max(200),
  positioning: z.string().trim().max(500),
  delivery_model: z.array(z.string().trim().min(1).max(80)).max(30),
});

export const companyIntelligenceFields = [
  ["legal_structure", "Legal structure"], ["established", "Established (year)"],
  ["country", "Country"], ["city", "City"], ["sub_city", "Sub-city"],
  ["woreda", "Woreda"], ["general_manager", "General manager"],
  ["commercial_registration", "Commercial registration"], ["website", "Website"],
  ["email", "Company email"], ["motto", "Motto"], ["positioning", "Business positioning"],
] as const;
