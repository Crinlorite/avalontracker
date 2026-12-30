"use client";
import { useEffect, useId, useState } from "react";
import { suggestKey } from "@/lib/suggest-keys";
import { useZoneSearch, type ZoneSuggestion } from "@/hooks/useZoneSearch";
import { ZoneBadges } from "./ZoneBadges";
import { useLanguage } from "@/contexts/LanguageContext";

// Lo escrito es siempre el valor, se elija o no una sugerencia: se guarda lo que se ve, y
// si no es una zona el servidor lo dice.
export function ZoneAutocomplete({
  value, onChange, placeholder, disabled, label,
}: { value: string; onChange: (v: string) => void; placeholder?: string; disabled?: boolean; /** Nombre del campo para el lector de pantalla. */ label?: string }) {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const listId = useId();

  const { t } = useLanguage();
  const { suggestions } = useZoneSearch(value, open && value.length > 0);
  const show = open && suggestions.length > 0;
  const active = Math.min(hi, suggestions.length - 1);

  // La lista es más larga que su hueco: la elegida con las flechas tiene que verse.
  useEffect(() => { if (show) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" }); }, [show, active, listId]);

  function select(s: ZoneSuggestion) {
    onChange(s.name);
    setOpen(false);
  }

  return (
    <div className="relative" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <input
        value={value}
        disabled={disabled}
        placeholder={placeholder ?? t("routeForm.zonePlaceholder")}
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-controls={listId}
        aria-expanded={show}
        aria-activedescendant={show ? `${listId}-${active}` : undefined}
        autoComplete="off"
        onChange={(e) => { onChange(e.target.value); setOpen(true); setHi(0); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          const r = suggestKey(e.key, { open: show, count: suggestions.length, index: active });
          if (!r.handled) return;
          e.preventDefault(); e.stopPropagation();
          if (r.index != null) setHi(r.index);
          if (r.pick != null) select(suggestions[r.pick]);
          else if (r.open === false) setOpen(false);
        }}
        className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-white"
      />
      {show && (
        <div id={listId} role="listbox" className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded border border-slate-700 bg-slate-900 shadow-xl">
          {suggestions.map((s, i) => (
            <button
              key={s.id}
              id={`${listId}-${i}`}
              type="button"
              role="option"
              aria-selected={i === active}
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setHi(i)}
              onClick={() => select(s)}
              className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm ${i === active ? "bg-indigo-800" : "hover:bg-slate-800"}`}
            >
              <span className="text-white">{s.name}</span>
              <ZoneBadges zone={s} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
