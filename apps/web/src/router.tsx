import { Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "@/components/Layout/Layout";
import {
  RequireAuth,
  RequireConsent,
  RequireOnboarded,
} from "@/components/RequireAuth/RequireAuth";

import { TabPager } from "@/components/TabPager/TabPager";
import { Requests } from "@/pages/Requests/Requests";
import { Profile } from "@/pages/Profile/Profile";
import { EditProfile } from "@/pages/EditProfile/EditProfile";
import { Settings } from "@/pages/Settings/Settings";
import { Resume } from "@/pages/Resume/Resume";
import { VacancyDetail } from "@/pages/VacancyDetail/VacancyDetail";
import { CreateVacancy } from "@/pages/CreateVacancy/CreateVacancy";
import { EditVacancy } from "@/pages/CreateVacancy/EditVacancy";
import { Onboarding } from "@/pages/Onboarding/Onboarding";
import { Plans } from "@/pages/Plans/Plans";
import { SavedSearches } from "@/pages/SavedSearches/SavedSearches";
import { CandidateAnalysis } from "@/pages/AiReport/CandidateAnalysis";
import { Compare } from "@/pages/AiReport/Compare";
import { ProfileReview } from "@/pages/AiReport/ProfileReview";
import { Consent } from "@/pages/Consent/Consent";
import { ApplicantAnswers } from "@/pages/ApplicantAnswers/ApplicantAnswers";
import { Legal } from "@/pages/Legal/Legal";
import { HrRoot } from "@/hr/HrRoot";
import { HrEditVacancy, HrNewVacancy, HrPlans } from "@/hr/HrPage";
import { HrVacancies } from "@/hr/HrVacancies";
import { HrVacancy } from "@/hr/HrVacancy";
import { HrSearch } from "@/hr/HrSearch";
import { HrShortlist } from "@/hr/HrShortlist";
import { AccountDeleted } from "@/pages/Legal/AccountDeleted";

export function AppRoutes() {
  return (
    <Routes>
      {/* Employers' browser workspace: its own shell and sign-in, no mobile chrome */}
      <Route path="/hr" element={<HrRoot />}>
        <Route index element={<HrVacancies />} />
        <Route path="vacancies/new" element={<HrNewVacancy />} />
        <Route path="vacancies/:id" element={<HrVacancy />} />
        <Route path="vacancies/:id/edit" element={<HrEditVacancy />} />
        <Route path="plans" element={<HrPlans />} />
        <Route path="search" element={<HrSearch />} />
        <Route path="shortlist" element={<HrShortlist />} />
        <Route path="*" element={<Navigate to="/hr" replace />} />
      </Route>
      <Route element={<Layout />}>
        {/* Public: BotFather and the bot link to the documents */}
        <Route path="/legal/:doc" element={<Legal />} />
        <Route path="/goodbye" element={<AccountDeleted />} />
        <Route element={<RequireAuth />}>
          <Route path="/consent" element={<Consent />} />
          <Route element={<RequireConsent />}>
            <Route path="/onboarding" element={<Onboarding />} />
            <Route element={<RequireOnboarded />}>
              {/* The tab bar's screens are one element, a pager that keeps all four mounted; the path says which is shown */}
              <Route element={<TabPager />}>
                <Route path="/" element={null} />
                <Route path="/jobs" element={null} />
                <Route path="/shortlist" element={null} />
                <Route path="/profile" element={null} />
              </Route>
              <Route path="/requests" element={<Requests />} />
              <Route path="/profile/edit" element={<EditProfile />} />
              <Route path="/profile/settings" element={<Settings />} />
              <Route path="/profile/review" element={<ProfileReview />} />
              <Route path="/plans" element={<Plans />} />
              <Route path="/saved-searches" element={<SavedSearches />} />
              <Route path="/compare" element={<Compare />} />
              <Route path="/user/:id" element={<Profile />} />
              <Route path="/user/:id/resume" element={<Resume />} />
              <Route
                path="/user/:id/analysis"
                element={<CandidateAnalysis />}
              />
              <Route path="/vacancy/new" element={<CreateVacancy />} />
              <Route path="/vacancy/:id" element={<VacancyDetail />} />
              <Route path="/vacancy/:id/edit" element={<EditVacancy />} />
              <Route
                path="/vacancy/:id/applicant/:userId"
                element={<ApplicantAnswers />}
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Route>
        </Route>
      </Route>
    </Routes>
  );
}
