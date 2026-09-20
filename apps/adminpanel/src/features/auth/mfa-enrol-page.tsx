/** Forced enrolment (spec §9.3): the policy requires a second factor before the panel opens. */
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate } from 'react-router';

import { AuthCard } from './auth-layout.js';
import { EnrolMethodForm } from './enrol-method.js';
import { useLogout, useMe } from './session.js';

export function MfaEnrolPage() {
  const { t } = useTranslation('auth');
  const navigate = useNavigate();
  const { data: me } = useMe();
  const logout = useLogout();

  if (me && !me.mfa.enrollmentRequired) return <Navigate to="/" replace />;

  return (
    <AuthCard
      title={t('enrol.title')}
      description={t('enrol.forced_description')}
      footer={
        <button type="button" className="underline" onClick={() => logout.mutate()}>
          {t('mfa.cancel')}
        </button>
      }
    >
      <EnrolMethodForm onDone={() => navigate('/', { replace: true })} />
    </AuthCard>
  );
}
