export type ExcessLabelHistoryTransaction = {
  id: number;
  created_at: string;
  change_qty: number;
  source?: string | null;
  reason?: string | null;
};

export type ExcessLabelHistoryOrder = {
  id: number;
  product_name: string | null;
  lot_number: string | null;
  quantity: number | null;
  order_datetime: string | null;
  created_by: string | null;
  created_by_department: string | null;
  production_date: string | null;
  expiry_date: string | null;
};

export type DescribedOrderDetail =
  | { kind: "found"; order: ExcessLabelHistoryOrder }
  | { kind: "missing"; message: string };

export type DescribedTransaction = {
  title: string;
  orderDetail: DescribedOrderDetail | null;
};

export function describeTransaction(
  transaction: Pick<ExcessLabelHistoryTransaction, "source" | "reason"> & {
    order_id?: number | null;
  },
  ordersById: ReadonlyMap<number, ExcessLabelHistoryOrder>,
): DescribedTransaction {
  if (transaction.source === "manual") {
    return { title: `ปรับยอด: ${transaction.reason || "-"}`, orderDetail: null };
  }
  if (transaction.source === "delete") {
    return { title: `ลบล็อต เหตุผล: ${transaction.reason || "-"}`, orderDetail: null };
  }
  const orderId = transaction.order_id;
  const order = orderId == null ? null : ordersById.get(orderId);
  const prefix =
    transaction.source === "reconcile_in"
      ? "ได้จากการตัดสต็อคงาน"
      : transaction.source === "reconcile_out"
        ? "ใช้กับงาน"
        : "ยกเลิก/แก้ไขรายการของงาน";
  if (!order) {
    return {
      title: prefix,
      orderDetail:
        orderId == null
          ? null
          : {
              kind: "missing",
              message: `ไม่พบข้อมูลออเดอร์ (#${orderId})`,
            },
    };
  }
  return {
    title: prefix,
    orderDetail: { kind: "found", order },
  };
}

export function countLinkedOrders(
  transactions: readonly {
    source: string | null;
    reversed_at: string | null;
    order_id: number | null;
  }[],
): number {
  const orderIds = new Set<number>();
  for (const transaction of transactions) {
    if (
      (transaction.source === "reconcile_in" ||
        transaction.source === "reconcile_out") &&
      transaction.reversed_at === null &&
      transaction.order_id !== null
    ) {
      orderIds.add(transaction.order_id);
    }
  }
  return orderIds.size;
}

export function computeBalancesAfter<T extends ExcessLabelHistoryTransaction>(
  transactions: readonly T[],
): Array<T & { remainingAfter: number }> {
  let balance = 0;
  const oldestToNewest = [...transactions]
    .sort(
      (a, b) =>
        a.created_at.localeCompare(b.created_at) || a.id - b.id,
    )
    .map((transaction) => {
      balance += Number(transaction.change_qty) || 0;
      return { ...transaction, remainingAfter: balance };
    });

  return oldestToNewest.reverse();
}
