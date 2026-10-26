import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { LEGAL_VERSION } from "@cadry/types";
import { RAW_USERS, VACANCIES, APPLICATIONS, type RawSeedUser } from "./seedData.js";

// Fake people with stock videos: never let them into a real database
if (process.env.NODE_ENV === "production") {
  console.error("Refusing to seed: NODE_ENV=production. The seed wipes users and adds demo profiles.");
  process.exit(1);
}

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const db = new PrismaClient({ adapter });

// Savva is the main dev account: telegramId 1 matches the mocked Telegram
// user the web app uses outside Telegram, and he starts un-onboarded so the
// video-note flow can be exercised end to end.
const SAVVA_ID = "savva-main-user-id-000";

const AVAILABILITY_ALIASES: Record<string, string> = {
  immediately: "immediate",
  "1week": "2weeks",
  "2months": "3months",
};

function splitName(full: string): [string, string | null] {
  const [first, ...rest] = full.trim().split(/\s+/);
  return [first, rest.length ? rest.join(" ") : null];
}

function uniq(list: string[]): string[] {
  const seen = new Set<string>();
  return list.filter((s) => {
    const k = s.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function mapUser(raw: RawSeedUser, i: number) {
  const isSavva = raw.id === SAVVA_ID;
  const [tgFirstName, tgLastName] = splitName(raw.name);
  const verified = !isSavva && !!raw.videoUrl;
  return {
    id: raw.id,
    telegramId: BigInt(isSavva ? 1 : 100_000 + i),
    tgUsername: raw.username,
    tgFirstName,
    tgLastName,
    tgPhotoUrl: raw.thumbnailUrl ?? null,
    language: isSavva || i % 3 === 0 ? "ru" : "en",
    onboarded: isSavva ? false : raw.onboarded,
    // Savva goes through the consent screen like a new user
    consentAt: isSavva ? null : new Date(Date.UTC(2026, 3, 1)),
    consentVersion: isSavva ? null : LEGAL_VERSION,
    verifiedAt: verified ? new Date(Date.UTC(2026, 3, 1 + (i % 28), 9 + (i % 9))) : null,
    videoNoteUrl: verified ? raw.videoUrl! : null,
    videoNoteThumbUrl: verified ? (raw.thumbnailUrl ?? null) : null,
    videoNoteDuration: verified ? 25 + ((i * 7) % 35) : null,
    name: raw.name,
    email: raw.email ?? null,
    title: raw.title,
    bio: raw.bio,
    location: raw.location,
    skills: uniq([...raw.topSkills, ...raw.skills]),
    experience: raw.experience,
    availability: AVAILABILITY_ALIASES[raw.availability] ?? raw.availability,
    thumbnailUrl: raw.thumbnailUrl ?? null,
    resumeText: raw.resumeText ?? null,
  };
}

async function main() {
  console.log("Seeding database...");

  console.log("Cleaning...");
  await db.shortlist.deleteMany();
  await db.vacancyApplication.deleteMany();
  await db.vacancy.deleteMany();
  await db.user.deleteMany();

  const users = RAW_USERS.map(mapUser);
  await db.user.createMany({ data: users });
  console.log(`Created ${users.length} users`);

  await db.vacancy.createMany({ data: VACANCIES });
  console.log(`Created ${VACANCIES.length} vacancies`);

  await db.vacancyApplication.createMany({ data: APPLICATIONS });
  const counts = new Map<string, number>();
  for (const a of APPLICATIONS) counts.set(a.vacancyId, (counts.get(a.vacancyId) ?? 0) + 1);
  for (const [vacancyId, applicationCount] of counts) {
    await db.vacancy.update({ where: { id: vacancyId }, data: { applicationCount } });
  }
  console.log(`Created ${APPLICATIONS.length} vacancy applications`);

  // Savva's shortlist — one candidate per stage
  const shortlist = [
    { candidateId: "a1b2c3d4-e5f6-4a5b-8c9d-0e1f2a3b4c5d", stage: "interview", note: "Strong React + GraphQL. Second round on Thursday." },
    { candidateId: "b8c9d0e1-f2a3-4b5c-5d6e-7f8a9b0c1d2e", stage: "contacted", note: null },
    { candidateId: "7f8a9b0c-1d2e-4030-5f6a-b7c8d9e0f1a2", stage: "new", note: null },
    { candidateId: "0a1b2c3d-4e5f-4013-8a9b-c0d1e2f3a4b5", stage: "offer", note: "Offer sent, waiting for reply." },
    { candidateId: "2c3d4e5f-6a7b-4015-0c1d-e2f3a4b5c6d7", stage: "rejected", note: "Looking for pure design roles." },
  ];
  await db.shortlist.createMany({ data: shortlist.map((s) => ({ ownerId: SAVVA_ID, ...s })) });
  console.log(`Created ${shortlist.length} shortlist entries`);

  console.log("Seed complete!");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
