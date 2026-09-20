/** Roles of the tenant (spec §11.2). */
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { ErrorAlert, PageHeader } from '@/components/form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

import { rolesQuery } from './api.js';

export function RolesPage() {
  const { t } = useTranslation();
  const roles = useQuery(rolesQuery());
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('roles.title')}
        description={t('roles.description')}
        actions={
          <Button asChild>
            <Link to="/roles/new">
              <Plus />
              {t('roles.create')}
            </Link>
          </Button>
        }
      />
      <ErrorAlert error={roles.error} />
      {roles.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('roles.name')}</TableHead>
              <TableHead>{t('roles.key')}</TableHead>
              <TableHead>{t('roles.permissions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(roles.data ?? []).map((role) => (
              <TableRow key={role.id}>
                <TableCell>
                  <Link to={`/roles/${role.id}`} className="font-medium hover:underline">
                    {role.name}
                  </Link>
                  {role.isSystem ? (
                    <Badge variant="secondary" className="ml-2">
                      {t('roles.system')}
                    </Badge>
                  ) : null}
                  {role.description ? (
                    <div className="text-xs text-muted-foreground">{role.description}</div>
                  ) : null}
                </TableCell>
                <TableCell className="font-mono text-xs">{role.key}</TableCell>
                <TableCell>{role.permissions.length}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
