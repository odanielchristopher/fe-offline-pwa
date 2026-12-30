import { MapPinIcon } from '@phosphor-icons/react';

import { ListLoading } from '@shared/components/app/list-feedback';
import { Button } from '@shared/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@shared/components/ui/sheet';

import type { ISite } from '../types';

type SitePickerSheetProps = {
  title: string;
  description: string;
  open: boolean;
  sites: readonly ISite[] | undefined;
  isLoading: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (site: ISite) => void;
};

/** Picks a site, to start an inspection or to correct one. */
export function SitePickerSheet({
  title,
  description,
  open,
  sites,
  isLoading,
  onOpenChange,
  onSelect,
}: SitePickerSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        <div className="overflow-y-auto px-4 pb-4">
          {isLoading && <ListLoading />}
          {!isLoading && !sites && (
            <p className="text-sm text-destructive">
              Os locais ainda não foram baixados. Conecte-se e tente de novo.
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
                  <span>
                    <span className="block font-medium">{site.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {site.address}
                    </span>
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        </div>
      </SheetContent>
    </Sheet>
  );
}
