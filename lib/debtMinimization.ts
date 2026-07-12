import { PersonResult, SettlementTransaction } from '@/types';

/**
 * Minimize debts using the greedy creditor-debtor matching algorithm.
 * - Computes each person's net balance relative to the group average.
 * - Matches debtors to creditors, settling largest amounts first.
 *   This minimizes the total number of transactions.
 */
export function minimizeDebts(personResults: PersonResult[]): SettlementTransaction[] {
  const settlements: SettlementTransaction[] = [];

  const totalAmount = personResults.reduce((sum, p) => sum + p.totalCents, 0);
  const averageAmount = Math.round(totalAmount / personResults.length);

  // balance > 0 = creditor (paid more than average), balance < 0 = debtor
  const balances = personResults.map(p => ({
    personId: p.personId,
    name: p.name,
    color: p.color,
    balance: averageAmount - p.totalCents,
  }));

  const creditors = balances.filter(b => b.balance > 0).sort((a, b) => b.balance - a.balance);
  const debtors = balances.filter(b => b.balance < 0).sort((a, b) => a.balance - b.balance);

  let i = 0, j = 0;

  while (i < creditors.length && j < debtors.length) {
    const creditor = creditors[i];
    const debtor = debtors[j];
    const amount = Math.min(creditor.balance, -debtor.balance);

    if (amount > 0) {
      settlements.push({
        fromPersonId: debtor.personId,
        fromName: debtor.name,
        fromColor: debtor.color,
        toPersonId: creditor.personId,
        toName: creditor.name,
        toColor: creditor.color,
        amountCents: amount,
      });

      creditor.balance -= amount;
      debtor.balance += amount;

      if (creditor.balance === 0) i++;
      if (debtor.balance === 0) j++;
    }
  }

  return settlements;
}