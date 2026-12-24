/**
 * The facts the dashboard screens share, in memory only. The provider sits at the dashboard's root,
 * so they survive moving between screens and reset on a reload or on leaving the dashboard.
 */
import { createContext, use, useReducer, type Dispatch, type ReactNode } from 'react';
import {
  CHECKLIST_DONE,
  ORDERS,
  PRODUCTS,
  REFUND_ORDER,
  SESSION_TYPES,
  WEEK,
  type Order,
  type ProductStatus,
} from './sampleDashboard.js';

export interface DashboardState {
  refunded: boolean;
  checklist: boolean[];
  activeSessions: Record<string, boolean>;
  openDays: boolean[];
  productStatus: Record<string, ProductStatus>;
}

export type Action =
  | { type: 'refund' }
  | { type: 'step'; index: number }
  | { type: 'session'; id: string }
  | { type: 'day'; index: number };

const initial = (): DashboardState => ({
  refunded: false,
  checklist: [...CHECKLIST_DONE],
  activeSessions: Object.fromEntries(SESSION_TYPES.map((s) => [s.id, s.active])),
  openDays: WEEK.map((d) => d.open),
  productStatus: Object.fromEntries(PRODUCTS.map((p) => [p.id, p.status])),
});

const flip = (list: boolean[], index: number) => list.map((v, i) => (i === index ? !v : v));

function reducer(state: DashboardState, action: Action): DashboardState {
  switch (action.type) {
    case 'refund':
      return { ...state, refunded: true };
    case 'step':
      return { ...state, checklist: flip(state.checklist, action.index) };
    case 'session':
      return {
        ...state,
        activeSessions: { ...state.activeSessions, [action.id]: !state.activeSessions[action.id] },
      };
    case 'day':
      return { ...state, openDays: flip(state.openDays, action.index) };
  }
}

const Context = createContext<[DashboardState, Dispatch<Action>] | null>(null);

export function DashboardProvider({ children }: { children: ReactNode }) {
  const value = useReducer(reducer, undefined, initial);
  return <Context value={value}>{children}</Context>;
}

export function useDashboard(): [DashboardState, Dispatch<Action>] {
  const value = use(Context);
  if (!value) throw new Error('useDashboard needs DashboardProvider');
  return value;
}

/** An order's status as it is now: the refund may have been marked on any screen. */
export const orderStatus = (order: Order, state: DashboardState): Order['status'] =>
  order.id === REFUND_ORDER && state.refunded ? 'Refunded' : order.status;

export const ordersNow = (state: DashboardState): Order[] =>
  ORDERS.map((order) => ({ ...order, status: orderStatus(order, state) }));
