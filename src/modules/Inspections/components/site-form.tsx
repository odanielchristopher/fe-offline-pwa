import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';

import { useCreateSite } from '../hooks/site-mutations';

const siteSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Informe um nome com pelo menos 2 caracteres.'),
  address: z.string().trim().min(5, 'Informe o endereço.'),
});

type SiteFormValues = z.infer<typeof siteSchema>;

const fields = [
  { name: 'name', label: 'Nome', placeholder: 'Ex.: Creche Jardim das Dunas' },
  { name: 'address', label: 'Endereço', placeholder: 'Rua, número e cidade' },
] as const;

/** Creates a site on this device, with or without connection. */
export function SiteForm({ onClose }: { onClose: () => void }) {
  const createSite = useCreateSite();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SiteFormValues>({
    resolver: zodResolver(siteSchema),
    defaultValues: { name: '', address: '' },
  });

  const save = handleSubmit((values) =>
    createSite.mutate(
      { id: crypto.randomUUID(), ...values },
      { onSuccess: onClose },
    ),
  );

  return (
    <form className="space-y-4" onSubmit={(event) => void save(event)}>
      {fields.map(({ name, label, placeholder }) => (
        <div key={name} className="space-y-2">
          <label htmlFor={`site-${name}`} className="text-sm font-medium">
            {label}
          </label>
          <Input
            id={`site-${name}`}
            placeholder={placeholder}
            aria-invalid={Boolean(errors[name])}
            {...register(name)}
          />
          {errors[name] && (
            <p className="text-xs text-destructive">{errors[name].message}</p>
          )}
        </div>
      ))}
      {createSite.isError && (
        <p role="alert" className="text-sm text-destructive">
          Não foi possível guardar o local. Tente novamente.
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancelar
        </Button>
        <Button type="submit" disabled={createSite.isPending}>
          Salvar local
        </Button>
      </div>
    </form>
  );
}
