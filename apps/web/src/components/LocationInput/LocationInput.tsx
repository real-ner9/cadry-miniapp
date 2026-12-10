import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { countries } from "@/data/countries";
import { apiFetch } from "@/lib/api";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import styles from "./LocationInput.module.scss";

interface City {
  name: string;
  nameRu: string;
  country: string;
}

interface Suggestion {
  key: string;
  /** What is shown in bold: the city, or the country when the row is a country */
  title: string;
  /** The city's country */
  note: string;
  /** What lands in the field */
  value: string;
}

interface LocationInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** What a picked city puts in the field: "Berlin, Germany" (default) or just "Berlin" for a filter */
  fill?: "full" | "city";
  /** Open the list above the field: for a field at the bottom of a sheet */
  dropUp?: boolean;
  /** Replaces the field's own look, for a page that styles its inputs differently */
  inputClassName?: string;
  "aria-label"?: string;
  maxLength?: number;
}

const fold = (s: string) => s.toLowerCase().replace(/ё/g, "е");

/**
 * A location field that suggests cities of the world as you type, in the
 * interface language (the list lives in the API, GET /geo/cities), and
 * countries after them. Anything else can still be typed in by hand.
 */
export function LocationInput({
  value,
  onChange,
  placeholder,
  fill = "full",
  dropUp,
  inputClassName,
  "aria-label": ariaLabel,
  maxLength = 80,
}: LocationInputProps) {
  const { t, i18n } = useTranslation();
  const russian = i18n.language.startsWith("ru");
  const [open, setOpen] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(-1);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  // Only the city part is looked up, so "Berlin, Ger" keeps suggesting Berlin
  const typed = value.split(",")[0].trim();
  const query = useDebouncedValue(typed, 150);
  const { data: cities = [] } = useQuery({
    queryKey: ["geo", "cities", query.toLowerCase()],
    queryFn: () => apiFetch<{ data: { cities: City[] } }>(`/geo/cities?q=${encodeURIComponent(query)}`).then((r) => r.data.cities),
    enabled: open && query.length >= 2,
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });

  const regionName = useMemo(() => {
    try {
      const names = new Intl.DisplayNames([i18n.language], { type: "region" });
      return (code: string) => names.of(code) ?? code;
    } catch {
      return (code: string) => countries.find((c) => c.code === code)?.name ?? code;
    }
  }, [i18n.language]);

  const suggestions = useMemo<Suggestion[]>(() => {
    if (typed.length < 2) return [];
    const q = fold(typed);
    const list: Suggestion[] = cities.map((c) => {
      const city = (russian && c.nameRu) || c.name;
      const country = regionName(c.country);
      return { key: `${c.name}|${c.country}`, title: city, note: country, value: fill === "city" ? city : `${city}, ${country}` };
    });
    for (const c of countries) {
      const name = regionName(c.code);
      if (list.length < 10 && (fold(name).startsWith(q) || fold(c.name).startsWith(q))) {
        list.push({ key: c.code, title: name, note: "", value: name });
      }
    }
    return list;
  }, [cities, typed, russian, regionName, fill]);
  const showDropdown = open && suggestions.length > 0;

  const select = useCallback(
    (suggestion: Suggestion) => {
      onChange(suggestion.value);
      setOpen(false);
      setHighlightIndex(-1);
    },
    [onChange],
  );

  // Close on a tap outside
  useEffect(() => {
    const handler = (e: PointerEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", handler);
    return () => document.removeEventListener("pointerdown", handler);
  }, []);

  // Scroll the highlighted row into view
  useEffect(() => {
    if (highlightIndex >= 0 && listRef.current) {
      (listRef.current.children[highlightIndex] as HTMLElement | undefined)?.scrollIntoView({ block: "nearest" });
    }
  }, [highlightIndex]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!showDropdown) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightIndex((prev) => (prev < suggestions.length - 1 ? prev + 1 : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIndex((prev) => (prev > 0 ? prev - 1 : suggestions.length - 1));
    } else if (e.key === "Enter" && highlightIndex >= 0) {
      e.preventDefault();
      select(suggestions[highlightIndex]);
    } else if (e.key === "Escape") {
      e.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <div className={styles.wrapper} ref={wrapperRef}>
      <input
        className={inputClassName ?? styles.input}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setHighlightIndex(-1);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder ?? t("edit.locationPlaceholder")}
        aria-label={ariaLabel}
        aria-autocomplete="list"
        aria-expanded={showDropdown}
        role="combobox"
        aria-controls={showDropdown ? "location-suggestions" : undefined}
        autoComplete="off"
        enterKeyHint="done"
        maxLength={maxLength}
      />
      {showDropdown && (
        <ul id="location-suggestions" role="listbox" className={`${styles.dropdown} ${dropUp ? styles.dropUp : ""}`} ref={listRef}>
          {suggestions.map((s, i) => (
            <li
              key={s.key}
              role="option"
              aria-selected={i === highlightIndex}
              className={`${styles.option} ${i === highlightIndex ? styles.optionHighlight : ""}`}
              // Before the field loses focus, so the keyboard stays and the tap is not lost
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => select(s)}
              onMouseEnter={() => setHighlightIndex(i)}
            >
              <span className={styles.optionTitle}>{s.title}</span>
              {s.note && <span className={styles.optionNote}>{s.note}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
