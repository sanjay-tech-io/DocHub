// The sample creator dashboard: one lazy download, hard-coded data, nothing sent or stored.
import { BookingsScreen } from './BookingsScreen.js';
import { DashboardShell } from './DashboardShell.js';
import { HomeScreen } from './HomeScreen.js';
import { NewProductScreen } from './NewProductScreen.js';
import { PaymentsScreen } from './PaymentsScreen.js';
import { ProductsScreen } from './ProductsScreen.js';
import { StoreScreen } from './StoreScreen.js';
import { DashboardProvider } from './store.js';

const BASE = '#/sample/dashboard';

function screen(route: string) {
  if (route === `${BASE}/products`) return <ProductsScreen />;
  if (route === `${BASE}/bookings`) return <BookingsScreen />;
  if (route === `${BASE}/payments`) return <PaymentsScreen />;
  if (route === `${BASE}/store`) return <StoreScreen />;
  return <HomeScreen />;
}

export default function DashboardApp({ route }: { route: string }) {
  return (
    <DashboardProvider>
      {route === `${BASE}/products/new` ? (
        <NewProductScreen />
      ) : (
        <DashboardShell route={route}>{screen(route)}</DashboardShell>
      )}
    </DashboardProvider>
  );
}
