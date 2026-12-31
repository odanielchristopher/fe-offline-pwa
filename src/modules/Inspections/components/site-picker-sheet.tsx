import { MapPinIcon, PlusIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { ListLoading } from '@shared/components/app/list-feedback';
import { Badge } from '@shared/components/ui/badge';
import { Button } from '@shared/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@shared/components/ui/sheet';

import type { SiteView } from '../types';

import { SiteForm } from './site-form';

type SitePickerSheetProps = {
  title: string;
  description: string;
  open: boolean;
  sites: readonly SiteView[] | undefined;
  isLoading: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (site: SiteView) => void;
};

/**
 * Picks a site, to start an inspection or to correct one. A site that is not
 * listed can be created here, also offline.
 */
export function SitePickerSheet({
  title,
  description,
  open,
  sites,
  isLoading,
  onOpenChange,
  onSelect,
}: SitePickerSheetProps) {
  const [isAdding, setIsAdding] = useState(false);

  function changeOpen(next: boolean) {
    setIsAdding(false);
    onOpenChange(next);
  }

  return (
    <Sheet open={open} onOpenChange={changeOpen}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        <div className="overflow-y-auto px-4 pb-4">
          {isAdding ? (
            <SiteForm onClose={() => setIsAdding(false)} />
          ) : (
            <>
              {isLoading && <ListLoading />}
              {!isLoading && !sites && (
                <p className="mb-3 text-sm text-destructive">
                  Os locais ainda não foram baixados. Conecte-se e tente de
                  novo.
                </p>
              )}
              <ul className="grid gap-2">
                {sites?.map((site) => (
                  <li key={site.id}>
                    <Button
                      variant="outline"
                      className="h-auto w-full items-start justify-start gap-3 py-3 text-left whitespace-normal"
                      onClick={() => onSelect(site)}
                    >
                      <MapPinIcon className="mt-0.5 size-4" />
                      <span className="space-y-1">
                        <span className="block font-medium">{site.name}</span>
                        <span className="block text-xs text-muted-foreground">
                          {site.address}
                        </span>
                        {site.sync && (
                          <Badge>
                            {site.sync === 'failed'
                              ? 'Falha no envio'
                              : 'Ainda não enviado'}
                          </Badge>
                        )}
                      </span>
                    </Button>
                  </li>
                ))}
              </ul>
              <Button
                variant="ghost"
                className="mt-3 w-full"
                onClick={() => setIsAdding(true)}
              >
                <PlusIcon />
                Cadastrar local
              </Button>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
