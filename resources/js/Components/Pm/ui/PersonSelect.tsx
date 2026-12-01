import { useEffect, useMemo, useState } from 'react';
import { useEmployees } from '../Projects/ui';

type PersonSelectProps = {
  value: string;
  onChange: (name: string) => void;
  extra?: string[];
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
  required?: boolean;
};

/** Select a Taskmandu staff name or keep a dashboard-only custom name. Never writes to Taskmandu. */
export default function PersonSelect({
  value,
  onChange,
  extra = [],
  placeholder = 'Choose a person…',
  className = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm',
  ariaLabel,
  required = false,
}: PersonSelectProps) {
  const { employees } = useEmployees();
  const staff = useMemo(() => {
    const unique = new Map<string, string>();
    employees.forEach((employee) => {
      const name = employee.name.trim();
      if (name && !unique.has(name.toLocaleLowerCase())) unique.set(name.toLocaleLowerCase(), name);
    });
    return [...unique.values()].sort((a, b) => a.localeCompare(b));
  }, [employees]);
  const otherNames = useMemo(() => {
    const staffNames = new Set(staff.map((name) => name.toLocaleLowerCase()));
    const unique = new Map<string, string>();
    extra.forEach((raw) => {
      const name = raw.trim();
      const key = name.toLocaleLowerCase();
      if (name && !staffNames.has(key) && !unique.has(key)) unique.set(key, name);
    });
    return [...unique.values()].sort((a, b) => a.localeCompare(b));
  }, [extra, staff]);
  const known = [...staff, ...otherNames].some((name) => name === value);
  const [typing, setTyping] = useState(Boolean(value && !known));
  useEffect(() => {
    if (value && known) setTyping(false);
  }, [value, known]);

  if (typing) {
    return (
      <div className="flex items-center gap-2">
        <input
          aria-label={ariaLabel}
          className={className}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Type a name (not added to Taskmandu)"
          required={required}
        />
        <button
          type="button"
          className="shrink-0 text-xs font-medium text-indigo-700 hover:underline"
          onClick={() => {
            if (![...staff, ...otherNames].includes(value)) onChange('');
            setTyping(false);
          }}
        >
          Pick from staff
        </button>
      </div>
    );
  }

  return (
    <select
      aria-label={ariaLabel}
      className={className}
      value={known ? value : ''}
      required={required}
      onChange={(event) => {
        if (event.target.value === '__someone_else__') { onChange(''); setTyping(true); }
        else onChange(event.target.value);
      }}
    >
      <option value="">{placeholder}</option>
      {staff.length > 0 && (
        <optgroup label="Taskmandu staff">
          {staff.map((name) => <option key={name} value={name}>{name}</option>)}
        </optgroup>
      )}
      {otherNames.length > 0 && (
        <optgroup label="Other names">
          {otherNames.map((name) => <option key={name} value={name}>{name}</option>)}
        </optgroup>
      )}
      <option value="__someone_else__">Someone else…</option>
    </select>
  );
}
