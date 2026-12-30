"use client";
import { useId, useMemo, useState } from "react";
import { suggestZones } from "@/lib/zone-suggest";
import { suggestKey } from "@/lib/suggest-keys";

// Campo de búsqueda de zonas con sugerencias a partir de 3 letras.
// Flechas para moverse, Enter elige la marcada (la primera de entrada) y Escape cierra la lista.
export function ZoneSuggest({ value, onChange, onPick, names, placeholder, autoFocus, name, className }: {
  value: string;
  onChange: (v: string) => void;
  onPick: (zoneName: string) => void;
  names: readonly string[];
  placeholder: string;
  autoFocus?: boolean;
  name?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const listId = useId();
  const suggestions = useMemo(() => suggestZones(value, names), [value, names]);
  const show = open && suggestions.length > 0;
  return (
    <div className="relative" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <input
        type="search"
        role="combobox"
        name={name}
        value={value}
        autoFocus={autoFocus}
        placeholder={placeholder}
        aria-label={placeholder}
        aria-autocomplete="list"
        aria-controls={listId}
        aria-expanded={show}
        aria-activedescendant={show ? `${listId}-${hi}` : undefined}
        autoComplete="off"
        onChange={(e) => { onChange(e.target.value); setOpen(true); setHi(0); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          const r = suggestKey(e.key, { open: show, count: suggestions.length, index: hi });
          if (!r.handled) return;
          e.preventDefault(); e.stopPropagation();
          if (r.index != null) setHi(r.index);
          if (r.pick != null) onPick(suggestions[r.pick]);
          if (r.open === false) setOpen(false);
        }}
        className={className ?? "w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-base text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"}
      />
      {show && (
        <ul id={listId} role="listbox" className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-xl">
          {suggestions.map((n, i) => (
            <li key={n} id={`${listId}-${i}`} role="option" aria-selected={i === hi}>
              <button type="button" tabIndex={-1} onMouseEnter={() => setHi(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => { onPick(n); setOpen(false); }}
                className={`block w-full px-3 py-2 text-left text-sm ${i === hi ? "bg-slate-800 text-white" : "text-slate-200"}`}>
                {n}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
