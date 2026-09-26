import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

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

import type { CompanyPayload, ICompany } from '../types';

const companySchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Informe um nome com pelo menos 2 caracteres.'),
  address: z
    .string()
    .trim()
    .min(5, 'Informe um endereço com pelo menos 5 caracteres.'),
});

interface CompanyFormSheetProps {
  open: boolean;
  company?: ICompany;
  isSubmitting: boolean;
  isQueued: boolean;
  error?: string;
  onOpenChange: (open: boolean) => void;
  onSubmit: (payload: CompanyPayload) => Promise<void>;
}

export function CompanyFormSheet({
  open,
  company,
  isSubmitting,
  isQueued,
  error,
  onOpenChange,
  onSubmit,
}: CompanyFormSheetProps) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CompanyPayload>({
    resolver: zodResolver(companySchema),
    defaultValues: { name: '', address: '' },
  });

  useEffect(() => {
    if (open) {
      reset({ name: company?.name ?? '', address: company?.address ?? '' });
    }
  }, [company, open, reset]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-md">
        <SheetHeader className="border-b p-6">
          <SheetTitle>{company ? 'Editar empresa' : 'Nova empresa'}</SheetTitle>
          <SheetDescription>
            {company
              ? 'Atualize os dados cadastrais da empresa.'
              : 'Preencha os dados para adicionar uma empresa.'}
          </SheetDescription>
        </SheetHeader>

        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => void handleSubmit(onSubmit)(event)}
        >
          <div className="flex-1 space-y-5 overflow-y-auto p-6">
            <div className="space-y-2">
              <label htmlFor="company-name" className="text-sm font-medium">
                Nome
              </label>
              <Input
                id="company-name"
                placeholder="Ex.: Aurora Tecnologia"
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
              <label htmlFor="company-address" className="text-sm font-medium">
                Endereço
              </label>
              <Input
                id="company-address"
                placeholder="Rua, número — Cidade, UF"
                aria-invalid={Boolean(errors.address)}
                {...register('address')}
              />
              {errors.address && (
                <p className="text-xs text-destructive">
                  {errors.address.message}
                </p>
              )}
            </div>

            {isQueued && (
              <p className="rounded-lg border border-amber-600/20 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300">
                Alteração guardada neste dispositivo. Você pode fechar este
                formulário; ela será sincronizada quando houver conexão.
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
            <Button type="submit" disabled={isSubmitting}>
              {isQueued
                ? 'Aguardando conexão'
                : isSubmitting
                  ? 'Salvando...'
                  : 'Salvar empresa'}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
