export type CountryCode = string;
export type Institution = {
  id: string; name: string; provider?: 'plaid' | 'mono' | 'saltedge' | 'tink' | 'truelayer'; countryCodes: CountryCode[];
  products?: string[]; connectionAvailable?: boolean; logo?: string | null;
  logos?: Record<string,string|null>; providers?: Array<{id:string;institutionId:string;connectable:boolean;availability:string;capabilities:string[]}>; connectableProviders?: string[];
};
export type CoverageResult = {
  country: CountryCode; provider: 'plaid'; mode: 'sandbox' | 'development' | 'production';
  institutions: Institution[]; updatedAt: string; readOnlyProducts: ['transactions'];
};

// Plaid's published institution endpoint currently documents these country codes.
// Sandbox may return test institutions outside production-approved coverage.
export const PLAID_COUNTRIES = new Set(['US','GB','ES','NL','FR','IE','CA','DE','IT','PL','DK','NO','SE','EE','LT','LV','PT','BE','AT','FI']);

export function normalizePlaidInstitution(value: any): Institution {
  return {
    id: String(value.institution_id), name: String(value.name), provider: 'plaid',
    countryCodes: Array.isArray(value.country_codes) ? value.country_codes : [],
    products: Array.isArray(value.products) ? value.products.filter((p: unknown) => typeof p === 'string') : [],
    connectionAvailable: value.connection_availability === 'SUPPORTED', logo: value.logo ?? null
  };
}

export function filterConnectable(institutions: Institution[], country: CountryCode): Institution[] {
  return institutions.filter(i => (i.connectionAvailable || i.connectableProviders?.length) && i.countryCodes.includes(country) && (i.products?.includes('transactions') || i.providers?.some(p => p.capabilities.includes('transactions'))));
}
