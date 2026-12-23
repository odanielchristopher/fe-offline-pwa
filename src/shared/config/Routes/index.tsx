import { Navigate, Route, Routes as RouterRoutes } from 'react-router';

import { Companies } from '@modules/Companies';
import { Inspections } from '@modules/Inspections';
import { InspectionDetail } from '@modules/Inspections/inspection-detail';
import { Users } from '@modules/Users';
import { AppLayout } from '@shared/layouts/app-layout';

import { routes } from './routes';

export function Router() {
  return (
    <RouterRoutes>
      <Route element={<AppLayout />}>
        <Route
          path={routes.home}
          element={<Navigate to={routes.users} replace />}
        />
        <Route path={routes.users} element={<Users />} />
        <Route path={routes.companies} element={<Companies />} />
        <Route path={routes.inspections} element={<Inspections />} />
        <Route path={routes.inspection} element={<InspectionDetail />} />
        <Route path="*" element={<Navigate to={routes.users} replace />} />
      </Route>
    </RouterRoutes>
  );
}
