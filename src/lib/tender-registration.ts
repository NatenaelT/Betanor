export const tenderCategories = ["Goods", "Works", "Consultancy", "Non-consultancy Services", "IT & Technology", "Other"] as const;

export const tenderStatuses = [
  ["DRAFT", "Draft"],
  ["GO_NO_GO", "Go / No-Go review"],
  ["IN_PROGRESS", "In progress"],
  ["READY_FOR_SUBMISSION", "Ready for submission"],
  ["SUBMITTED", "Submitted"],
  ["UNDER_EVALUATION", "Under evaluation"],
  ["AWARDED", "Awarded"],
  ["LOST", "Lost"],
  ["CANCELLED", "Cancelled"],
] as const;
