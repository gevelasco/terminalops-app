export type ReportsBalanceSummary = {
  from: string;
  to: string;
  collectedInPeriod: number;
  receivableOpen: number;
  accruedRevenue: number;
  expenses: number;
  expensesCount: number;
  realExpenses: number;
  provisions: number;
  cashMargin: number;
  accruedMargin: number;
  marginPercent: number | null;
  tollsSpendInPeriod: number;
  operatorSpendInPeriod: number;
  maintenanceSpendInPeriod: number;
};

export type ReportsBalanceCompositionSlice = {
  key: string;
  label: string;
  amount: number;
};

export type ReportsBalanceCreditByClient = {
  clientName: string;
  amount: number;
  tripCount: number;
  nextDueDate: string | null;
};

export type ReportsBalanceIncomeByClient = {
  clientName: string;
  amount: number;
  tripCount: number;
};

export type ReportsBalanceMarginByClient = {
  clientName: string;
  revenue: number;
  cost: number;
  margin: number;
  marginPercent: number | null;
  tripCount: number;
};

export type ReportsBalanceProfitability = {
  revenue: number;
  directCost: number;
  tripExpenses: number;
  totalCost: number;
  margin: number;
  marginPercent: number | null;
};

export type ReportsBalanceExpenseRubro = {
  rubro: string;
  label: string;
  amount: number;
  count: number;
};

export type ReportsBalanceDailyActivityEvent = {
  kind: 'income' | 'expense' | 'receivable' | 'payable';
  label: string;
  amount: number;
  incomeSubtype?: 'installment' | 'settlement';
};

export type ReportsBalanceDailyActivityDay = {
  date: string;
  incomeCount: number;
  expenseCount: number;
  receivableCount: number;
  payableCount: number;
  events: ReportsBalanceDailyActivityEvent[];
};

export type ReportsBalancePayableItem = {
  description: string;
  amount: number;
  beneficiary: string | null;
  installmentLabel: string;
  dueDate: string;
  status: 'pending' | 'overdue';
};

export type ReportsBalanceInsights = {
  composition: ReportsBalanceCompositionSlice[];
  creditByClient: ReportsBalanceCreditByClient[];
  incomeByClient: ReportsBalanceIncomeByClient[];
  marginByClient: ReportsBalanceMarginByClient[];
  profitability: ReportsBalanceProfitability;
  expensesByRubro: ReportsBalanceExpenseRubro[];
  dailyActivity: ReportsBalanceDailyActivityDay[];
  payableItems: ReportsBalancePayableItem[];
};

export type ReportsBalanceData = {
  summary: ReportsBalanceSummary;
  insights: ReportsBalanceInsights;
};

function num(raw: unknown): number {
  return Number(raw ?? 0) || 0;
}

function mapSummary(raw: Record<string, unknown>): ReportsBalanceSummary {
  const marginPercent = raw['marginPercent'];
  return {
    from: String(raw['from'] ?? ''),
    to: String(raw['to'] ?? ''),
    collectedInPeriod: num(raw['collectedInPeriod']),
    receivableOpen: num(raw['receivableOpen']),
    accruedRevenue: num(raw['accruedRevenue']),
    expenses: num(raw['expenses']),
    expensesCount: num(raw['expensesCount']),
    realExpenses: num(raw['realExpenses']),
    provisions: num(raw['provisions']),
    cashMargin: num(raw['cashMargin']),
    accruedMargin: num(raw['accruedMargin']),
    marginPercent: marginPercent == null ? null : num(marginPercent),
    tollsSpendInPeriod: num(raw['tollsSpendInPeriod']),
    operatorSpendInPeriod: num(raw['operatorSpendInPeriod']),
    maintenanceSpendInPeriod: num(raw['maintenanceSpendInPeriod']),
  };
}

function mapDailyActivityEvent(
  event: Record<string, unknown>,
): ReportsBalanceDailyActivityEvent {
  const rawKind = String(event['kind'] ?? '');
  const kind: ReportsBalanceDailyActivityEvent['kind'] =
    rawKind === 'expense'
      ? 'expense'
      : rawKind === 'receivable'
        ? 'receivable'
        : rawKind === 'payable'
          ? 'payable'
          : 'income';
  const incomeSubtypeRaw = String(event['incomeSubtype'] ?? '');
  const incomeSubtype: ReportsBalanceDailyActivityEvent['incomeSubtype'] =
    incomeSubtypeRaw === 'installment' || incomeSubtypeRaw === 'settlement'
      ? incomeSubtypeRaw
      : undefined;
  return {
    kind,
    label: String(event['label'] ?? ''),
    amount: num(event['amount']),
    ...(incomeSubtype ? { incomeSubtype } : {}),
  };
}

export function mapApiReportsBalanceDailyActivityDays(
  rawDays: unknown,
): ReportsBalanceDailyActivityDay[] {
  return ((rawDays ?? []) as Record<string, unknown>[]).map((row) => ({
    date: String(row['date'] ?? ''),
    incomeCount: num(row['incomeCount']),
    expenseCount: num(row['expenseCount']),
    receivableCount: num(row['receivableCount']),
    payableCount: num(row['payableCount']),
    events: ((row['events'] ?? []) as Record<string, unknown>[]).map(
      mapDailyActivityEvent,
    ),
  }));
}

export function mapApiReportsBalanceCollectionActivity(
  raw: Record<string, unknown>,
): ReportsBalanceDailyActivityDay[] {
  return mapApiReportsBalanceDailyActivityDays(raw['dailyActivity']);
}

function mapProfitability(raw: Record<string, unknown>): ReportsBalanceProfitability {
  const marginPercent = raw['marginPercent'];
  return {
    revenue: num(raw['revenue']),
    directCost: num(raw['directCost']),
    tripExpenses: num(raw['tripExpenses']),
    totalCost: num(raw['totalCost']),
    margin: num(raw['margin']),
    marginPercent: marginPercent == null ? null : num(marginPercent),
  };
}

export function mapApiReportsBalance(raw: Record<string, unknown>): ReportsBalanceData {
  const insightsRaw = (raw['insights'] ?? {}) as Record<string, unknown>;

  const composition = ((insightsRaw['composition'] ?? []) as Record<string, unknown>[]).map(
    (row) => ({
      key: String(row['key'] ?? ''),
      label: String(row['label'] ?? ''),
      amount: num(row['amount']),
    }),
  );

  const creditByClient = ((insightsRaw['creditByClient'] ?? []) as Record<string, unknown>[]).map(
    (row) => ({
      clientName: String(row['clientName'] ?? 'Sin cliente'),
      amount: num(row['amount']),
      tripCount: num(row['tripCount']),
      nextDueDate: row['nextDueDate'] ? String(row['nextDueDate']) : null,
    }),
  );

  const incomeByClient = ((insightsRaw['incomeByClient'] ?? []) as Record<string, unknown>[]).map(
    (row) => ({
      clientName: String(row['clientName'] ?? 'Sin cliente'),
      amount: num(row['amount']),
      tripCount: num(row['tripCount']),
    }),
  );

  const marginByClient = ((insightsRaw['marginByClient'] ?? []) as Record<string, unknown>[]).map(
    (row) => ({
      clientName: String(row['clientName'] ?? 'Sin cliente'),
      revenue: num(row['revenue']),
      cost: num(row['cost']),
      margin: num(row['margin']),
      marginPercent: row['marginPercent'] == null ? null : num(row['marginPercent']),
      tripCount: num(row['tripCount']),
    }),
  );

  const expensesByRubro = ((insightsRaw['expensesByRubro'] ?? []) as Record<string, unknown>[]).map(
    (row) => ({
      rubro: String(row['rubro'] ?? ''),
      label: String(row['label'] ?? ''),
      amount: num(row['amount']),
      count: num(row['count']),
    }),
  );

  const dailyActivity = mapApiReportsBalanceDailyActivityDays(
    insightsRaw['dailyActivity'] ?? [],
  );

  const payableItems = ((insightsRaw['payableItems'] ?? []) as Record<string, unknown>[]).map(
    (row) => ({
      description: String(row['description'] ?? ''),
      amount: num(row['amount']),
      beneficiary: row['beneficiary'] ? String(row['beneficiary']) : null,
      installmentLabel: String(row['installmentLabel'] ?? '1/1'),
      dueDate: String(row['dueDate'] ?? ''),
      status: String(row['status'] ?? 'pending') === 'overdue'
        ? ('overdue' as const)
        : ('pending' as const),
    }),
  );

  return {
    summary: mapSummary((raw['summary'] ?? {}) as Record<string, unknown>),
    insights: {
      composition,
      creditByClient,
      incomeByClient,
      marginByClient,
      profitability: mapProfitability(
        (insightsRaw['profitability'] ?? {}) as Record<string, unknown>,
      ),
      expensesByRubro,
      dailyActivity,
      payableItems,
    },
  };
}
