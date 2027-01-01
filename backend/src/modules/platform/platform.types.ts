/** The signed-in platform operator. Never carries tenant permissions. */
export interface PlatformPrincipal {
  adminId: string;
  email: string;
  name: string;
}

/** Transaction amounts for one business, as decimal strings (2 dp). */
export interface BusinessTotals {
  bills: number;
  grossAmount: string;
  refundAmount: string;
  netAmount: string;
  lastSaleAt: string | null;
}
