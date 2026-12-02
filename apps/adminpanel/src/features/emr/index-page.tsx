/** `/`: clinical users land on Patients (the wireframe's main screen); others keep the dashboard. */
import { Navigate } from 'react-router';

import { useAuth } from '@/features/auth/session';
import { HomePage } from '@/features/home/home-page';

export function IndexPage() {
  const { can } = useAuth();
  if (can('patients.read')) return <Navigate to="/patients" replace />;
  return <HomePage />;
}
