/**
 * Route table (spec §16.2). `handle.page` is the route pattern reported by `usePagePerf`; keep it
 * free of parameter values so slow-page reports aggregate per page.
 */
import { createBrowserRouter, type RouteObject } from 'react-router';

import { AppShell } from '@/components/layout/app-shell';
import { AdminPage } from '@/features/admin/admin-page';
import { CatalogsPage } from '@/features/admin/catalogs-page';
import { OrganizationsPage } from '@/features/admin/organizations-page';
import { ProtocolsPage } from '@/features/admin/protocols-page';
import { AiPage } from '@/features/ai/ai-page';
import { ApiKeysPage } from '@/features/api-keys/api-keys-page';
import { AuditPage } from '@/features/audit/audit-page';
import { AcceptInvitationPage } from '@/features/auth/accept-invitation-page';
import { AuthLayout } from '@/features/auth/auth-layout';
import { ForgotPasswordPage } from '@/features/auth/forgot-password-page';
import { LoginPage } from '@/features/auth/login-page';
import { MfaChallengePage } from '@/features/auth/mfa-challenge-page';
import { MfaEnrolPage } from '@/features/auth/mfa-enrol-page';
import { ProfilePage } from '@/features/auth/profile-page';
import { ResetPasswordPage } from '@/features/auth/reset-password-page';
import {
  RedirectIfAuthenticated,
  RequireAuth,
  RequirePermission,
  RequireSession,
} from '@/features/auth/session';
import { ChannelsPage } from '@/features/channels/channels-page';
import { SelectAssetsPage } from '@/features/channels/select-assets-page';
import { PatientChartPage } from '@/features/chart/patient-chart-page';
import { EmailLogPage } from '@/features/email/email-log-page';
import { IndexPage } from '@/features/emr/index-page';
import { NotFoundPage } from '@/features/errors/not-found-page';
import { RouteErrorPage } from '@/features/errors/route-error-page';
import { FilesPage } from '@/features/files/files-page';
import { InboxPage } from '@/features/inbox/inbox-page';
import { JobsPage } from '@/features/jobs/jobs-page';
import { NewPatientPage } from '@/features/patients/new-patient-page';
import { PatientsPage } from '@/features/patients/patients-page';
import { NewTenantPage } from '@/features/platform/new-tenant-page';
import { PlatformJobsPage } from '@/features/platform/platform-jobs-page';
import { TenantDetailPage } from '@/features/platform/tenant-detail-page';
import { TenantsPage } from '@/features/platform/tenants-page';
import { ReportsPage } from '@/features/reports/reports-page';
import { RoleEditPage } from '@/features/roles/role-edit-page';
import { RolesPage } from '@/features/roles/roles-page';
import { RoundPage } from '@/features/rounds/round-page';
import { RoundsPage } from '@/features/rounds/rounds-page';
import { ScreeningPatientPage } from '@/features/screening/screening-patient-page';
import { ScreeningPage } from '@/features/screening/screening-page';
import { SettingsPage } from '@/features/settings/settings-page';
import { ReviewDaysPage } from '@/features/surgery/review-days-page';
import { TranslationsReviewPage } from '@/features/translations/review-page';
import { UserDetailPage } from '@/features/users/user-detail-page';
import { UsersPage } from '@/features/users/users-page';
import { GroupMessagePage } from '@/features/whatsapp/group-message-page';
import { WhatsAppAdminPage } from '@/features/whatsapp/whatsapp-admin-page';

export const routes: RouteObject[] = [
  {
    element: <AuthLayout />,
    errorElement: <RouteErrorPage />,
    children: [
      {
        path: '/login',
        handle: { page: '/login' },
        element: (
          <RedirectIfAuthenticated>
            <LoginPage />
          </RedirectIfAuthenticated>
        ),
      },
      {
        path: '/forgot-password',
        handle: { page: '/forgot-password' },
        element: (
          <RedirectIfAuthenticated>
            <ForgotPasswordPage />
          </RedirectIfAuthenticated>
        ),
      },
      {
        path: '/reset-password',
        handle: { page: '/reset-password' },
        element: (
          <RedirectIfAuthenticated>
            <ResetPasswordPage />
          </RedirectIfAuthenticated>
        ),
      },
      {
        path: '/accept-invitation',
        handle: { page: '/accept-invitation' },
        element: (
          <RedirectIfAuthenticated>
            <AcceptInvitationPage />
          </RedirectIfAuthenticated>
        ),
      },
      {
        path: '/mfa',
        handle: { page: '/mfa' },
        element: (
          <RequireSession>
            <MfaChallengePage />
          </RequireSession>
        ),
      },
      {
        path: '/mfa/enrol',
        handle: { page: '/mfa/enrol' },
        element: (
          <RequireSession>
            <MfaEnrolPage />
          </RequireSession>
        ),
      },
    ],
  },
  {
    path: '/',
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    errorElement: <RouteErrorPage />,
    children: [
      { index: true, handle: { page: '/' }, element: <IndexPage /> },
      {
        path: 'patients',
        handle: { page: '/patients' },
        element: (
          <RequirePermission permission="patients.read">
            <PatientsPage />
          </RequirePermission>
        ),
      },
      {
        path: 'patients/new',
        handle: { page: '/patients/new' },
        element: (
          <RequirePermission permission="patients.write">
            <NewPatientPage />
          </RequirePermission>
        ),
      },
      {
        path: 'patients/:id',
        handle: { page: '/patients/:id' },
        element: (
          <RequirePermission permission="patients.read">
            <PatientChartPage />
          </RequirePermission>
        ),
      },
      {
        path: 'rounds',
        handle: { page: '/rounds' },
        element: (
          <RequirePermission permission="rounds.read">
            <RoundsPage />
          </RequirePermission>
        ),
      },
      {
        path: 'rounds/review-days',
        handle: { page: '/rounds/review-days' },
        element: (
          <RequirePermission permission="rounds.read">
            <ReviewDaysPage />
          </RequirePermission>
        ),
      },
      {
        path: 'rounds/:id',
        handle: { page: '/rounds/:id' },
        element: (
          <RequirePermission permission="rounds.read">
            <RoundPage />
          </RequirePermission>
        ),
      },
      {
        path: 'rounds/:id/:tab',
        handle: { page: '/rounds/:id/:tab' },
        element: (
          <RequirePermission permission="rounds.read">
            <RoundPage />
          </RequirePermission>
        ),
      },
      {
        path: 'screening',
        handle: { page: '/screening' },
        element: (
          <RequirePermission permission="screening.run">
            <ScreeningPage />
          </RequirePermission>
        ),
      },
      {
        path: 'screening/:roundId/patients/:patientId',
        handle: { page: '/screening/:roundId/patients/:patientId' },
        element: (
          <RequirePermission permission="screening.run">
            <ScreeningPatientPage />
          </RequirePermission>
        ),
      },
      {
        path: 'reports',
        handle: { page: '/reports' },
        element: (
          <RequirePermission permission="reports.read">
            <ReportsPage />
          </RequirePermission>
        ),
      },
      {
        path: 'whatsapp',
        handle: { page: '/whatsapp' },
        element: (
          <RequirePermission permission="whatsapp.send">
            <GroupMessagePage />
          </RequirePermission>
        ),
      },
      {
        path: 'admin',
        handle: { page: '/admin' },
        element: <AdminPage />,
      },
      {
        path: 'admin/organizations',
        handle: { page: '/admin/organizations' },
        element: (
          <RequirePermission permission="patients.read">
            <OrganizationsPage />
          </RequirePermission>
        ),
      },
      {
        path: 'admin/catalogs',
        handle: { page: '/admin/catalogs' },
        element: (
          <RequirePermission permission="catalogs.manage">
            <CatalogsPage />
          </RequirePermission>
        ),
      },
      {
        path: 'admin/protocols',
        handle: { page: '/admin/protocols' },
        element: (
          <RequirePermission permission="catalogs.manage">
            <ProtocolsPage />
          </RequirePermission>
        ),
      },
      {
        path: 'admin/whatsapp',
        handle: { page: '/admin/whatsapp' },
        element: (
          <RequirePermission permission="whatsapp.manage">
            <WhatsAppAdminPage />
          </RequirePermission>
        ),
      },
      { path: 'profile', handle: { page: '/profile' }, element: <ProfilePage /> },
      {
        path: 'users',
        handle: { page: '/users' },
        element: (
          <RequirePermission permission="users.read">
            <UsersPage />
          </RequirePermission>
        ),
      },
      {
        path: 'users/:id',
        handle: { page: '/users/:id' },
        element: (
          <RequirePermission permission="users.read">
            <UserDetailPage />
          </RequirePermission>
        ),
      },
      {
        path: 'roles',
        handle: { page: '/roles' },
        element: (
          <RequirePermission permission="roles.manage">
            <RolesPage />
          </RequirePermission>
        ),
      },
      {
        path: 'roles/new',
        handle: { page: '/roles/new' },
        element: (
          <RequirePermission permission="roles.manage">
            <RoleEditPage />
          </RequirePermission>
        ),
      },
      {
        path: 'roles/:id',
        handle: { page: '/roles/:id' },
        element: (
          <RequirePermission permission="roles.manage">
            <RoleEditPage />
          </RequirePermission>
        ),
      },
      {
        path: 'api-keys',
        handle: { page: '/api-keys' },
        element: (
          <RequirePermission permission="apikeys.manage">
            <ApiKeysPage />
          </RequirePermission>
        ),
      },
      {
        path: 'files',
        handle: { page: '/files' },
        element: (
          <RequirePermission permission="files.read">
            <FilesPage />
          </RequirePermission>
        ),
      },
      {
        path: 'channels',
        handle: { page: '/channels' },
        element: (
          <RequirePermission permission="channels.manage">
            <ChannelsPage />
          </RequirePermission>
        ),
      },
      {
        path: 'inbox',
        handle: { page: '/inbox' },
        element: (
          <RequirePermission permission="inbox.read">
            <InboxPage />
          </RequirePermission>
        ),
      },
      // Translations review queue (§15.4); the nav shows it only while translation is on.
      {
        path: 'translations',
        handle: { page: '/translations' },
        element: (
          <RequirePermission permission="translations.review">
            <TranslationsReviewPage />
          </RequirePermission>
        ),
      },
      {
        path: 'integrations/meta/select-assets',
        handle: { page: '/integrations/meta/select-assets' },
        element: (
          <RequireAuth>
            <SelectAssetsPage />
          </RequireAuth>
        ),
      },
      // AI (§11.7). The API refuses everything under `/v1/ai` when the platform switch or the
      // tenant switch is off, so the page is reachable but empty-handed; the nav hides it instead.
      {
        path: 'ai',
        handle: { page: '/ai' },
        element: (
          <RequirePermission permission="ai.use">
            <AiPage />
          </RequirePermission>
        ),
      },
      {
        path: 'audit',
        handle: { page: '/audit' },
        element: (
          <RequirePermission permission="audit.read">
            <AuditPage />
          </RequirePermission>
        ),
      },
      {
        path: 'email',
        handle: { page: '/email' },
        element: (
          <RequirePermission permission="email.manage">
            <EmailLogPage />
          </RequirePermission>
        ),
      },
      {
        path: 'jobs',
        handle: { page: '/jobs' },
        element: (
          <RequirePermission permission="jobs.read">
            <JobsPage />
          </RequirePermission>
        ),
      },
      {
        path: 'settings',
        handle: { page: '/settings' },
        element: (
          <RequirePermission permission="settings.read">
            <SettingsPage />
          </RequirePermission>
        ),
      },
      // Platform scope (spec §6.5–§6.7): the API only serves it to the system tenant in multi
      // mode; elsewhere the permission gate turns these into 403 pages.
      {
        path: 'platform/tenants',
        handle: { page: '/platform/tenants' },
        element: (
          <RequirePermission permission="platform.tenants.read">
            <TenantsPage />
          </RequirePermission>
        ),
      },
      {
        path: 'platform/tenants/new',
        handle: { page: '/platform/tenants/new' },
        element: (
          <RequirePermission permission="platform.tenants.provision">
            <NewTenantPage />
          </RequirePermission>
        ),
      },
      {
        path: 'platform/tenants/:id',
        handle: { page: '/platform/tenants/:id' },
        element: (
          <RequirePermission permission="platform.tenants.read">
            <TenantDetailPage />
          </RequirePermission>
        ),
      },
      {
        path: 'platform/jobs',
        handle: { page: '/platform/jobs' },
        element: (
          <RequirePermission permission="platform.jobs.manage">
            <PlatformJobsPage />
          </RequirePermission>
        ),
      },
      { path: '*', handle: { page: '/404' }, element: <NotFoundPage /> },
    ],
  },
];

export function createRouter(basename: string) {
  return createBrowserRouter(routes, { basename });
}
