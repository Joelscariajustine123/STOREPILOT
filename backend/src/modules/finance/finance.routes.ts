import { Router, type Request, type RequestHandler } from 'express';
import { AppError } from '../../common/errors/app-error.js';
import { requirePermissions } from '../../common/middleware/authorization.js';
import type { CashRegistersService } from './cash-registers.service.js';
import type { ExpensesService } from './expenses.service.js';
import type { ReportsService } from './reports.service.js';
import {
  branchOnlyQuery,
  closeRegisterSchema,
  expenseCreateSchema,
  listExpensesQuery,
  listRegistersQuery,
  openRegisterSchema,
  reportQuery,
} from './finance.schemas.js';

function actorOf(req: Request) {
  if (!req.auth) throw AppError.unauthorized();
  return req.auth;
}

interface FinanceServices {
  cash: CashRegistersService;
  expenses: ExpensesService;
  reports: ReportsService;
}

/** Cash registers (cash:manage), expenses (expense:write) and reports (reports:read). */
export function createFinanceRouter(services: FinanceServices, authenticate: RequestHandler): Router {
  const router = Router();
  for (const path of ['/cash-registers', '/expenses', '/reports']) router.use(path, authenticate);

  /**
   * @openapi
   * /api/v1/cash-registers/open:
   *   post:
   *     summary: Open a cash register for the signed-in cashier
   *     tags: [Finance]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       201: { description: Register opened }
   *       409: { description: The cashier already has an open register }
   */
  router.post('/cash-registers/open', requirePermissions('cash:manage'), async (req, res) => {
    const register = await services.cash.open(actorOf(req), openRegisterSchema.parse(req.body), req.ip);
    res.status(201).json({ register });
  });

  /**
   * @openapi
   * /api/v1/cash-registers/{id}/close:
   *   post:
   *     summary: Close a register with counted cash; returns expected cash and the difference
   *     tags: [Finance]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Register closed }
   *       409: { description: Already closed }
   */
  router.post('/cash-registers/:id/close', requirePermissions('cash:manage'), async (req, res) => {
    const register = await services.cash.close(
      actorOf(req),
      String(req.params['id'] ?? ''),
      closeRegisterSchema.parse(req.body),
      req.ip,
    );
    res.json({ register });
  });

  /**
   * @openapi
   * /api/v1/cash-registers:
   *   get:
   *     summary: List cash registers
   *     tags: [Finance]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Paged registers }
   */
  router.get('/cash-registers', requirePermissions('cash:manage'), async (req, res) => {
    res.json(await services.cash.list(actorOf(req), listRegistersQuery.parse(req.query)));
  });

  /**
   * @openapi
   * /api/v1/expenses:
   *   post:
   *     summary: Record an expense
   *     tags: [Finance]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       201: { description: Expense recorded }
   */
  router.post('/expenses', requirePermissions('expense:write'), async (req, res) => {
    const expense = await services.expenses.create(actorOf(req), expenseCreateSchema.parse(req.body), req.ip);
    res.status(201).json({ expense });
  });

  /**
   * @openapi
   * /api/v1/expenses:
   *   get:
   *     summary: List expenses with a period total
   *     tags: [Finance]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Paged expenses }
   */
  router.get('/expenses', requirePermissions('expense:write'), async (req, res) => {
    res.json(await services.expenses.list(actorOf(req), listExpensesQuery.parse(req.query)));
  });

  /**
   * @openapi
   * /api/v1/reports/sales:
   *   get:
   *     summary: Sales by day for a date range (UTC days)
   *     tags: [Reports]
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - { in: query, name: from, required: true, schema: { type: string, format: date } }
   *       - { in: query, name: to, required: true, schema: { type: string, format: date } }
   *     responses:
   *       200: { description: Daily sales and totals }
   */
  router.get('/reports/sales', requirePermissions('reports:read'), async (req, res) => {
    const q = reportQuery.parse(req.query);
    res.json(await services.reports.salesByDay(actorOf(req), { from: q.from, to: q.to }, q.branchId));
  });

  /**
   * @openapi
   * /api/v1/reports/gst:
   *   get:
   *     summary: Output tax on sales and input tax on purchases, by GST rate
   *     tags: [Reports]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: GST summary }
   */
  router.get('/reports/gst', requirePermissions('reports:read'), async (req, res) => {
    const q = reportQuery.parse(req.query);
    res.json(await services.reports.gst(actorOf(req), { from: q.from, to: q.to }, q.branchId));
  });

  /**
   * @openapi
   * /api/v1/reports/profit-loss:
   *   get:
   *     summary: Profit and loss for a period (cost of goods is estimated)
   *     tags: [Reports]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Profit and loss }
   */
  router.get('/reports/profit-loss', requirePermissions('reports:read'), async (req, res) => {
    const q = reportQuery.parse(req.query);
    res.json(await services.reports.profitAndLoss(actorOf(req), { from: q.from, to: q.to }, q.branchId));
  });

  /**
   * @openapi
   * /api/v1/reports/stock-valuation:
   *   get:
   *     summary: Stock on hand valued at purchase price, now
   *     tags: [Reports]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Valuation }
   */
  router.get('/reports/stock-valuation', requirePermissions('reports:read'), async (req, res) => {
    const q = branchOnlyQuery.parse(req.query);
    res.json(await services.reports.stockValuation(actorOf(req), q.branchId));
  });

  /**
   * @openapi
   * /api/v1/reports/receivables:
   *   get:
   *     summary: Amounts customers owe (unscoped accounts only)
   *     tags: [Reports]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Receivables }
   *       403: { description: Branch-scoped account }
   */
  router.get('/reports/receivables', requirePermissions('reports:read'), async (req, res) => {
    res.json(await services.reports.receivables(actorOf(req)));
  });

  /**
   * @openapi
   * /api/v1/reports/payables:
   *   get:
   *     summary: Amounts owed to suppliers (unscoped accounts only)
   *     tags: [Reports]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Payables }
   *       403: { description: Branch-scoped account }
   */
  router.get('/reports/payables', requirePermissions('reports:read'), async (req, res) => {
    res.json(await services.reports.payables(actorOf(req)));
  });

  return router;
}
