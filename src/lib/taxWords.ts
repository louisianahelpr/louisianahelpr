/**
 * FTU-1340 (fix queue 12-03 Q3-20): who handles sales tax, said ONE way in every tax export.
 *
 * The payouts CSV said "Sales tax is the Helpr's responsibility." while the earnings CSV and PDF said Helpr collects
 * and remits it, and Legal (CommunitySection.tsx, "Marketplace facilitator") gives a third, conditional version. A
 * Helpr filing taxes could not tell whether they owed it. These words follow the Legal paragraph, so the three
 * downloads and Legal now agree. Guard: src/test/fixQueue1203/q3-20.test.tsx.
 */
export const SALES_TAX_NOTE =
  "Above $100,000 in Louisiana sales, Louisiana Helpr collects and pays sales tax as the marketplace facilitator. Most jobs are not taxed: Louisiana taxes only the services listed in La. R.S. 47:301.3.";
