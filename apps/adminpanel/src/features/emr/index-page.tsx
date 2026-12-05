/**
 * `/`: Screening volunteers land on the Screening section; other clinical users on Patients (the
 * wireframe's main screen); everyone else keeps the dashboard.
 */
import { Navigate } from 'react-router';

import { useAuth } from '@/features/auth/session';
import { HomePage } from '@/features/home/home-page';

export function IndexPage() {
  const { me, can } = useAuth();
  if (me.roles.includes('screening') && can('screening.run'))
    return <Navigate to="/screening" replace />;
  if (can('patients.read')) return <Navigate to="/patients" replace />;
  return <HomePage />;
}
