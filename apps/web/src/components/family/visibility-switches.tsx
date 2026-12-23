'use client';

import { FAMILY_VISIBILITY_FIELDS, type FamilyVisibility } from '@bookself/shared';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

interface VisibilitySwitchesProps {
  idPrefix: string;
  value: FamilyVisibility;
  onChange: (next: FamilyVisibility) => void;
  disabled?: boolean;
}

export function VisibilitySwitches({
  idPrefix,
  value,
  onChange,
  disabled = false,
}: VisibilitySwitchesProps) {
  return (
    <div className="divide-y divide-border rounded-xl border border-border bg-background">
      {FAMILY_VISIBILITY_FIELDS.map((field) => {
        const switchId = `${idPrefix}-${field.key}`;
        return (
          <div key={field.key} className="flex items-start justify-between gap-4 px-3.5 py-3">
            <div className="min-w-0 flex-1 space-y-0.5">
              <Label htmlFor={switchId} className="text-sm font-medium text-foreground">
                {field.label}
              </Label>
              <p className="text-xs leading-relaxed text-muted-foreground">{field.description}</p>
            </div>
            <Switch
              id={switchId}
              checked={value[field.key]}
              disabled={disabled}
              onCheckedChange={(checked) => onChange({ ...value, [field.key]: checked })}
              ariaLabel={field.label}
            />
          </div>
        );
      })}
    </div>
  );
}
