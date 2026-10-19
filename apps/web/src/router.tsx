import { Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "@/components/Layout/Layout";
import { RequireAuth, RequireOnboarded } from "@/components/RequireAuth/RequireAuth";

import { Search } from "@/pages/Search/Search";
import { Jobs } from "@/pages/Jobs/Jobs";
import { Shortlist } from "@/pages/Shortlist/Shortlist";
import { Profile } from "@/pages/Profile/Profile";
import { EditProfile } from "@/pages/EditProfile/EditProfile";
import { Settings } from "@/pages/Settings/Settings";
import { Resume } from "@/pages/Resume/Resume";
import { VacancyDetail } from "@/pages/VacancyDetail/VacancyDetail";
import { CreateVacancy } from "@/pages/CreateVacancy/CreateVacancy";
import { Onboarding } from "@/pages/Onboarding/Onboarding";

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route element={<RequireAuth />}>
          <Route path="/onboarding" element={<Onboarding />} />
          <Route element={<RequireOnboarded />}>
            <Route path="/" element={<Search />} />
            <Route path="/jobs" element={<Jobs />} />
            <Route path="/shortlist" element={<Shortlist />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/profile/edit" element={<EditProfile />} />
            <Route path="/profile/settings" element={<Settings />} />
            <Route path="/user/:id" element={<Profile />} />
            <Route path="/user/:id/resume" element={<Resume />} />
            <Route path="/vacancy/new" element={<CreateVacancy />} />
            <Route path="/vacancy/:id" element={<VacancyDetail />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Route>
      </Route>
    </Routes>
  );
}
