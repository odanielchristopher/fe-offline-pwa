import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import type { ICompany } from '@modules/Companies/types';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@shared/components/ui/sheet';

import type { IUser, UserPayload } from '../types';

const userSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Informe um nome com pelo menos 2 caracteres.'),
  email: z.email('Informe um e-mail válido.'),
  companyId: z.string().min(1, 'Selecione uma empresa.'),
});

interface UserFormSheetProps {
  open: boolean;
  user?: IUser;
  companies: ICompany[];
  isLoadingCompanies: boolean;
  isSubmitting: boolean;
  isQueued: boolean;
  submitDisabled?: boolean;
  error?: string;
  onOpenChange: (open: boolean) => void;
  onSubmit: (payload: UserPayload) => Promise<void>;
}

export function UserFormSheet({
  open,
  user,
  companies,
  isLoadingCompanies,
  isSubmitting,
  isQueued,
  submitDisabled,
  error,
  onOpenChange,
  onSubmit,
}: UserFormSheetProps) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<UserPayload>({
    resolver: zodResolver(userSchema),
    defaultValues: { name: '', email: '', companyId: '' },
  });

  useEffect(() => {
    if (open) {
      reset({
        name: user?.name ?? '',
        email: user?.email ?? '',
        companyId: user?.companyId ?? '',
      });
    }
  }, [open, reset, user]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-md">
        <SheetHeader className="border-b p-6">
          <SheetTitle>{user ? 'Editar usuário' : 'Novo usuário'}</SheetTitle>
          <SheetDescription>
            {user
              ? 'Atualize os dados cadastrais do usuário.'
              : 'Preencha os dados para adicionar um usuário.'}
          </SheetDescription>
        </SheetHeader>

        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => void handleSubmit(onSubmit)(event)}
        >
          <div className="flex-1 space-y-5 overflow-y-auto p-6">
            <div className="space-y-2">
              <label htmlFor="user-name" className="text-sm font-medium">
                Nome
              </label>
              <Input
                id="user-name"
                placeholder="Ex.: Ana Beatriz Lima"
                aria-invalid={Boolean(errors.name)}
                {...register('name')}
              />
              {errors.name && (
                <p className="text-xs text-destructive">
                  {errors.name.message}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <label htmlFor="user-email" className="text-sm font-medium">
                E-mail
              </label>
              <Input
                id="user-email"
                type="email"
                placeholder="ana@empresa.com.br"
                aria-invalid={Boolean(errors.email)}
                {...register('email')}
              />
              {errors.email && (
                <p className="text-xs text-destructive">
                  {errors.email.message}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <label htmlFor="user-company" className="text-sm font-medium">
                Empresa
              </label>
              <select
                id="user-company"
                className="h-8 w-full rounded-lg border border-input bg-background px-2.5 py-1 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive"
                aria-invalid={Boolean(errors.companyId)}
                disabled={isLoadingCompanies || companies.length === 0}
                {...register('companyId')}
              >
                <option value="">
                  {isLoadingCompanies
                    ? 'Carregando empresas...'
                    : 'Selecione uma empresa'}
                </option>
                {companies.map((company) => (
                  <option key={company.id} value={company.id}>
                    {company.name}
                  </option>
                ))}
              </select>
              {errors.companyId && (
                <p className="text-xs text-destructive">
                  {errors.companyId.message}
                </p>
              )}
              {!isLoadingCompanies && companies.length === 0 && (
                <p className="text-xs text-destructive">
                  Nenhuma empresa está disponível neste dispositivo.
                </p>
              )}
            </div>

            {isQueued && (
              <p className="rounded-lg border border-amber-600/20 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300">
                Alteração guardada neste dispositivo. Você pode fechar este
                formulário; ela será sincronizada quando você solicitar.
              </p>
            )}

            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>

          <SheetFooter className="flex-row justify-end border-t p-6">
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting && !isQueued}
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={
                submitDisabled || isSubmitting || companies.length === 0
              }
            >
              {isQueued
                ? 'Aguardando sincronização'
                : isSubmitting
                  ? 'Salvando...'
                  : 'Salvar usuário'}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
