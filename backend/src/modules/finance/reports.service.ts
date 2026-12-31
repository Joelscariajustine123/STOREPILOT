import { Prisma } from '@prisma/client';
import type { Database } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { resolveOptionalBranch } from '../../common/branch-scope.js';
import { timestampWindow, toDateOnly } from '../../common/validation/dates.js';
import type { AuthPrincipal } from '../auth/auth.types.js';

const D = Prisma.Decimal;

interface Range {
  from: string;
  to: string;
}

/**
 * Read-only reports. Money is returned as two-decimal strings.
 * Days are UTC calendar days: the business time zone is not stored yet.
 * Reports read what the server holds. Sales reach the server through sync (Phase 10),
 * so sales figures are complete only once that data has synced.
 */
export class ReportsService {
  constructor(private readonly db: Database) {}

  /** Completed sales per UTC day, net of refunds dated that day. */
  async salesByDay(actor: AuthPrincipal, range: Range, requestedBranch?: string) {
    const branchId = await resolveOptionalBranch(this.db, actor, requestedBranch);
    const { start, end } = timestampWindow(range);
    const branchSql = branchId ? Prisma.sql`AND s."branchId" = ${branchId}::uuid` : Prisma.empty;
    const refundBranchSql = branchId ? Prisma.sql`AND r."branchId" = ${branchId}::uuid` : Prisma.empty;

    const sales = await this.db.$queryRaw<
      { day: string; bills: number; subtotal: string; discount: string; tax: string; grand: string }[]
    >`
      SELECT to_char(s."createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
             COUNT(*)::int AS bills,
             COALESCE(SUM(s."subtotal"), 0)::text AS subtotal,
             COALESCE(SUM(s."discountTotal"), 0)::text AS discount,
             COALESCE(SUM(s."taxTotal"), 0)::text AS tax,
             COALESCE(SUM(s."grandTotal"), 0)::text AS grand
      FROM "Sale" s
      WHERE s."businessId" = ${actor.businessId}::uuid
        AND s."status" = 'COMPLETED'
        AND s."createdAt" >= ${start} AND s."createdAt" < ${end}
        ${branchSql}
      GROUP BY 1 ORDER BY 1`;

    const refunds = await this.db.$queryRaw<{ day: string; refund: string }[]>`
      SELECT to_char(r."createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
             COALESCE(SUM(r."refundAmount"), 0)::text AS refund
      FROM "SalesReturn" r
      JOIN "Sale" s ON s."id" = r."saleId"
      WHERE s."businessId" = ${actor.businessId}::uuid
        AND r."createdAt" >= ${start} AND r."createdAt" < ${end}
        ${refundBranchSql}
      GROUP BY 1`;

    const refundByDay = new Map(refunds.map((r) => [r.day, new D(r.refund)]));
    const rows = sales.map((s) => {
      const refund = refundByDay.get(s.day) ?? new D(0);
      refundByDay.delete(s.day);
      return { day: s.day, bills: s.bills, subtotal: money(s.subtotal), discount: money(s.discount), tax: money(s.tax), grandTotal: money(s.grand), refunds: refund.toFixed(2), net: new D(s.grand).minus(refund).toFixed(2) };
    });
    // Days that only had refunds still appear.
    for (const [day, refund] of refundByDay) {
      rows.push({ day, bills: 0, subtotal: '0.00', discount: '0.00', tax: '0.00', grandTotal: '0.00', refunds: refund.toFixed(2), net: refund.negated().toFixed(2) });
    }
    rows.sort((a, b) => (a.day < b.day ? -1 : 1));

    const totals = rows.reduce(
      (acc, r) => ({
        bills: acc.bills + r.bills,
        grandTotal: acc.grandTotal.plus(r.grandTotal),
        refunds: acc.refunds.plus(r.refunds),
        net: acc.net.plus(r.net),
      }),
      { bills: 0, grandTotal: new D(0), refunds: new D(0), net: new D(0) },
    );
    return {
      range,
      branchId: branchId ?? null,
      days: rows,
      totals: { bills: totals.bills, grandTotal: totals.grandTotal.toFixed(2), refunds: totals.refunds.toFixed(2), net: totals.net.toFixed(2) },
    };
  }

  /** GST summary: output tax on completed sales, input tax on received purchases, by rate. */
  async gst(actor: AuthPrincipal, range: Range, requestedBranch?: string) {
    const branchId = await resolveOptionalBranch(this.db, actor, requestedBranch);
    const { start, end } = timestampWindow(range);
    const saleBranch = branchId ? Prisma.sql`AND s."branchId" = ${branchId}::uuid` : Prisma.empty;
    const purchaseBranch = branchId ? Prisma.sql`AND p."branchId" = ${branchId}::uuid` : Prisma.empty;

    const output = await this.db.$queryRaw<{ rate: string; taxable: string; tax: string }[]>`
      SELECT si."gstRate"::text AS rate,
             COALESCE(SUM(si."lineTotal" - si."taxAmount"), 0)::text AS taxable,
             COALESCE(SUM(si."taxAmount"), 0)::text AS tax
      FROM "SaleItem" si
      JOIN "Sale" s ON s."id" = si."saleId"
      WHERE s."businessId" = ${actor.businessId}::uuid
        AND s."status" = 'COMPLETED'
        AND s."createdAt" >= ${start} AND s."createdAt" < ${end}
        ${saleBranch}
      GROUP BY si."gstRate"`;

    const input = await this.db.$queryRaw<{ rate: string; taxable: string; tax: string }[]>`
      SELECT pi."gstRate"::text AS rate,
             COALESCE(SUM(pi."lineTotal" - pi."taxAmount"), 0)::text AS taxable,
             COALESCE(SUM(pi."taxAmount"), 0)::text AS tax
      FROM "PurchaseItem" pi
      JOIN "Purchase" p ON p."id" = pi."purchaseId"
      WHERE p."businessId" = ${actor.businessId}::uuid
        AND p."status" = 'RECEIVED'
        AND p."invoiceDate" >= ${range.from}::date AND p."invoiceDate" <= ${range.to}::date
        ${purchaseBranch}
      GROUP BY pi."gstRate"`;

    const byRate = new Map<string, { rate: string; outputTaxable: Prisma.Decimal; outputTax: Prisma.Decimal; inputTaxable: Prisma.Decimal; inputTax: Prisma.Decimal }>();
    const slot = (rate: string) => {
      const key = new D(rate).toFixed(2);
      let entry = byRate.get(key);
      if (!entry) {
        entry = { rate: key, outputTaxable: new D(0), outputTax: new D(0), inputTaxable: new D(0), inputTax: new D(0) };
        byRate.set(key, entry);
      }
      return entry;
    };
    for (const o of output) {
      const e = slot(o.rate);
      e.outputTaxable = e.outputTaxable.plus(o.taxable);
      e.outputTax = e.outputTax.plus(o.tax);
    }
    for (const i of input) {
      const e = slot(i.rate);
      e.inputTaxable = e.inputTaxable.plus(i.taxable);
      e.inputTax = e.inputTax.plus(i.tax);
    }

    const rows = [...byRate.values()]
      .sort((a, b) => new D(a.rate).comparedTo(b.rate))
      .map((e) => ({
        rate: e.rate,
        outputTaxable: e.outputTaxable.toFixed(2),
        outputTax: e.outputTax.toFixed(2),
        inputTaxable: e.inputTaxable.toFixed(2),
        inputTax: e.inputTax.toFixed(2),
        netTax: e.outputTax.minus(e.inputTax).toFixed(2),
      }));
    const totalOutput = rows.reduce((s, r) => s.plus(r.outputTax), new D(0));
    const totalInput = rows.reduce((s, r) => s.plus(r.inputTax), new D(0));
    return {
      range,
      branchId: branchId ?? null,
      rows,
      totals: { outputTax: totalOutput.toFixed(2), inputTax: totalInput.toFixed(2), netPayable: totalOutput.minus(totalInput).toFixed(2) },
      note: 'Sales returns are not yet deducted from output tax; this lands with the GST return export.',
    };
  }

  /**
   * Profit and loss for a period. Cost of goods is an ESTIMATE: quantity sold x the product's
   * current purchase price (batch-level cost is not stored on sale lines yet).
   */
  async profitAndLoss(actor: AuthPrincipal, range: Range, requestedBranch?: string) {
    const branchId = await resolveOptionalBranch(this.db, actor, requestedBranch);
    const { start, end } = timestampWindow(range);

    const sales = await this.db.sale.aggregate({
      where: {
        businessId: actor.businessId,
        status: 'COMPLETED',
        createdAt: { gte: start, lt: end },
        ...(branchId ? { branchId } : {}),
      },
      _sum: { grandTotal: true, taxTotal: true },
    });
    const refunds = await this.db.salesReturn.aggregate({
      where: { sale: { businessId: actor.businessId }, createdAt: { gte: start, lt: end }, ...(branchId ? { branchId } : {}) },
      _sum: { refundAmount: true },
    });
    const cogs = await this.db.$queryRaw<{ cost: string }[]>`
      SELECT COALESCE(SUM(si."quantity" * p."purchasePrice"), 0)::text AS cost
      FROM "SaleItem" si
      JOIN "Sale" s ON s."id" = si."saleId"
      JOIN "Product" p ON p."id" = si."productId"
      WHERE s."businessId" = ${actor.businessId}::uuid
        AND s."status" = 'COMPLETED'
        AND s."createdAt" >= ${start} AND s."createdAt" < ${end}
        ${branchId ? Prisma.sql`AND s."branchId" = ${branchId}::uuid` : Prisma.empty}`;
    const expenses = await this.db.expense.aggregate({
      where: {
        businessId: actor.businessId,
        paidAt: { gte: toDateOnly(range.from), lte: toDateOnly(range.to) },
        ...(branchId ? { branchId } : {}),
      },
      _sum: { amount: true },
    });

    const grand = sales._sum.grandTotal ?? new D(0);
    const tax = sales._sum.taxTotal ?? new D(0);
    const refund = refunds._sum.refundAmount ?? new D(0);
    const netSales = grand.minus(tax).minus(refund);
    const cost = new D(cogs[0]?.cost ?? 0);
    const grossProfit = netSales.minus(cost);
    const expenseTotal = expenses._sum.amount ?? new D(0);
    return {
      range,
      branchId: branchId ?? null,
      netSales: netSales.toFixed(2),
      costOfGoodsEstimated: cost.toFixed(2),
      grossProfit: grossProfit.toFixed(2),
      expenses: expenseTotal.toFixed(2),
      netProfit: grossProfit.minus(expenseTotal).toFixed(2),
      basis: {
        netSales: 'Completed sales excluding GST, less refunds dated in the period',
        costOfGoods: 'Estimated: quantity sold x current product purchase price',
      },
    };
  }

  /** Stock on hand valued at product purchase price, as of now. */
  async stockValuation(actor: AuthPrincipal, requestedBranch?: string) {
    const branchId = await resolveOptionalBranch(this.db, actor, requestedBranch);
    const rows = await this.db.inventory.findMany({
      where: { branch: { businessId: actor.businessId }, ...(branchId ? { branchId } : {}), quantity: { gt: 0 } },
      select: {
        quantity: true,
        branch: { select: { id: true, code: true } },
        product: { select: { id: true, sku: true, name: true, purchasePrice: true } },
      },
      orderBy: [{ branch: { code: 'asc' } }, { product: { name: 'asc' } }],
    });
    let total = new D(0);
    const items = rows.map((r) => {
      const value = r.quantity.mul(r.product.purchasePrice);
      total = total.plus(value);
      return {
        branchId: r.branch.id,
        branchCode: r.branch.code,
        productId: r.product.id,
        sku: r.product.sku,
        name: r.product.name,
        quantity: r.quantity.toFixed(3),
        unitCost: r.product.purchasePrice.toFixed(2),
        value: value.toFixed(2),
      };
    });
    return { branchId: branchId ?? null, items, totalValue: total.toFixed(2) };
  }

  /** Money customers owe the business, from the latest ledger balance per customer. Unscoped accounts only. */
  async receivables(actor: AuthPrincipal) {
    this.requireUnscoped(actor);
    const rows = await this.db.$queryRaw<{ id: string; name: string; balance: string }[]>`
      SELECT c."id", c."name", l."balanceAfter"::text AS balance
      FROM "Customer" c
      JOIN LATERAL (
        SELECT "balanceAfter" FROM "CustomerLedger"
        WHERE "customerId" = c."id"
        ORDER BY "createdAt" DESC, "id" DESC
        LIMIT 1
      ) l ON TRUE
      WHERE c."businessId" = ${actor.businessId}::uuid AND l."balanceAfter" > 0
      ORDER BY l."balanceAfter" DESC`;
    const total = rows.reduce((s, r) => s.plus(r.balance), new D(0));
    return {
      items: rows.map((r) => ({ customerId: r.id, name: r.name, outstanding: money(r.balance) })),
      totalOutstanding: total.toFixed(2),
    };
  }

  /** Amount payable to suppliers: opening balance + received invoices - payments. Unscoped accounts only. */
  async payables(actor: AuthPrincipal) {
    this.requireUnscoped(actor);
    const rows = await this.db.$queryRaw<{ id: string; name: string; opening: string; bills: string; paid: string }[]>`
      SELECT s."id", s."name",
             s."openingBalance"::text AS opening,
             COALESCE((SELECT SUM(p."grandTotal") FROM "Purchase" p WHERE p."supplierId" = s."id" AND p."status" = 'RECEIVED'), 0)::text AS bills,
             COALESCE((SELECT SUM(sp."amount") FROM "SupplierPayment" sp WHERE sp."supplierId" = s."id"), 0)::text AS paid
      FROM "Supplier" s
      WHERE s."businessId" = ${actor.businessId}::uuid`;
    const items = rows
      .map((r) => ({ supplierId: r.id, name: r.name, payable: new D(r.opening).plus(r.bills).minus(r.paid) }))
      .filter((r) => r.payable.gt(0))
      .sort((a, b) => b.payable.comparedTo(a.payable))
      .map((r) => ({ supplierId: r.supplierId, name: r.name, payable: r.payable.toFixed(2) }));
    const total = items.reduce((s, r) => s.plus(r.payable), new D(0));
    return { items, totalPayable: total.toFixed(2) };
  }

  private requireUnscoped(actor: AuthPrincipal): void {
    if (actor.branchId) throw AppError.forbidden();
  }
}

function money(value: string): string {
  return new D(value).toFixed(2);
}
