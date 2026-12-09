export const queryKeys = {
  profile: {
    all: ["profile"] as const,
    me: () => ["profile", "me"] as const,
    byId: (id: string) => ["profile", id] as const,
  },
  vacancies: {
    all: ["vacancies"] as const,
    byId: (id: string) => ["vacancies", id] as const,
    byUser: (userId: string) => ["vacancies", "user", userId] as const,
    applicants: (id: string) => ["vacancies", id, "applicants"] as const,
    applied: (id: string) => ["vacancies", id, "applied"] as const,
  },
  search: {
    all: ["search"] as const,
    people: (q: string) => ["search", "people", q] as const,
    ai: (q: string) => ["search", "ai", q] as const,
    matchingVacancies: ["search", "vacancies", "matching"] as const,
    vacancies: (q: string, filters?: string | null) =>
      filters ? (["search", "vacancies", q, filters] as const) : (["search", "vacancies", q] as const),
  },
  shortlist: {
    all: ["shortlist"] as const,
  },
  billing: ["billing"] as const,
  contacts: ["contacts"] as const,
  savedSearches: ["savedSearches"] as const,
  profileViews: ["profileViews"] as const,
} as const;
