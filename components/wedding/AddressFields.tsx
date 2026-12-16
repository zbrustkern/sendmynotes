"use client";
import { useEffect, useState } from "react";
import { getSupplierCountry } from "@/lib/mailing-destinations";
import { blankAddress, type Address } from "./client";
type Destination = {
  countryCode: string;
  countryName: string;
  available: boolean;
  regionRequired?: boolean;
  postalCodeRequired?: boolean;
  regions?: { code: string; name: string }[];
};
export function regionForCountry(value: Address, country: string, options: Destination[]) {
  const entered = value.state?.trim() || "";
  const regions = options.find(d => d.countryCode === country)?.regions;
  const normalized = entered.toLowerCase();
  const match = regions?.find(r => r.code.toLowerCase() === normalized || r.name.toLowerCase() === normalized);
  if (match) return match.code;
  // The first country choice may follow free text. Never silently lose it.
  return !value.country || !country || value.country === country ? entered : "";
}

export function AddressFields({
  value = blankAddress,
  onChange,
  domestic = false,
  issues = [],
}: {
  value: Address;
  onChange: (v: Address) => void;
  domestic?: boolean;
  issues?: string[];
}) {
  const [options, setOptions] = useState<Destination[]>([]);
  useEffect(() => {
    if (domestic) return;
    const ac = new AbortController();
    fetch("/api/mailing-options", { signal: ac.signal })
      .then((r) => r.json())
      .then((d) => setOptions(d.destinations || []))
      .catch(() => {});
    return () => ac.abort();
  }, [domestic]);
  const set = (k: keyof Address, v: string) => onChange({ ...value, [k]: v });
  const dest = value.country === "US" && !domestic ? getSupplierCountry("US") : options.find((d) => d.countryCode === value.country);
  const fieldError=(pattern:RegExp)=>{
    const message=issues.find(issue=>pattern.test(issue));
    return message ? <small className="wed-field-error">{message}</small> : null;
  };
  const effectiveCountry = domestic || !value.country ? "US" : value.country;
  return (
    <>
      {domestic ? (
        <p className="wed-meta">US return address</p>
      ) : (
        <label>
          Mailing country
          <select
            aria-invalid={issues.some(issue=>/country|destination is/i.test(issue))}
            value={value.country}
            onChange={(e) =>
              onChange({ ...value, country: e.target.value, state: regionForCountry(value, e.target.value, options) })
            }
          >
            <option value="">Choose country</option>
            <option value="US">United States</option>
            {value.country && value.country !== "US" && !dest && (
              <option value={value.country}>
                {value.country} · check availability
              </option>
            )}
            {options
              .filter((d) => d.available)
              .map((d) => (
                <option key={d.countryCode} value={d.countryCode}>
                  {d.countryName}
                </option>
              ))}
          </select>
          {fieldError(/country|destination is/i)}
        </label>
      )}
      {!domestic && value.country && value.country !== "US" && (
        <p className="wed-meta">
          +$5.00 international mailing per card. Delivery varies by country and
          local postal service.
        </p>
      )}
      <label>
        Street address
        <input
          aria-invalid={issues.some(issue=>/street/i.test(issue))}
          value={value.address1 || ""}
          onChange={(e) => set("address1", e.target.value)}
          autoComplete="off"
        />
        {fieldError(/street/i)}
      </label>
      <label>
        Apartment, unit or additional line
        <input
          value={value.address2 || ""}
          onChange={(e) => set("address2", e.target.value)}
        />
      </label>
      <label>
        City or locality
        <input
          aria-invalid={issues.some(issue=>/city/i.test(issue))}
          value={value.city || ""}
          onChange={(e) => set("city", e.target.value)}
        />
        {fieldError(/city/i)}
      </label>
      <div className="wed-mini-grid">
        <label>
          {effectiveCountry === "US"
            ? "State"
            : effectiveCountry === "CA"
              ? "Province"
              : "Region"}
          {dest?.regions?.length ? (
            <select
              aria-invalid={issues.some(issue=>/region/i.test(issue))}
              value={value.state || ""}
              onChange={(e) => set("state", e.target.value)}
            >
              <option value="">Choose region</option>
              {value.state && !dest.regions.some(r => r.code === value.state) && (
                <option value={value.state}>{value.state} · check region</option>
              )}
              {dest.regions.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.name}
                </option>
              ))}
            </select>
          ) : (
            <input
              aria-invalid={issues.some(issue=>/region/i.test(issue))}
              value={value.state || ""}
              onChange={(e) => set("state", e.target.value)}
            />
          )}
          {fieldError(/region/i)}
        </label>
        <label>
          {effectiveCountry === "US" ? "ZIP code" : "Postal code"}
          <input
            aria-invalid={issues.some(issue=>/postal|ZIP/i.test(issue))}
            value={value.zip || ""}
            onChange={(e) => set("zip", e.target.value)}
          />
          {fieldError(/postal|ZIP/i)}
        </label>
      </div>
    </>
  );
}
