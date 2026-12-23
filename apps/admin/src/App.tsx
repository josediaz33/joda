import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { ErrorNotice, PageLoading } from "./components/feedback/QueryStatus";
import type { PermissionCode } from "@joda/contracts";
import { Can } from "./Can";
import { AppLayout } from "./components/layout/AppLayout";
import { useSession } from "./session";

const Login = lazy(() => import("./routes/Login"));
const Enroll = lazy(() => import("./routes/Enroll"));
const Verify = lazy(() => import("./routes/Verify"));
const Home = lazy(() => import("./routes/Home"));
const CatalogPreview = lazy(() => import("./routes/CatalogPreview"));
const Categories = lazy(() => import("./routes/Categories"));
const Accounting = lazy(() => import("./routes/Accounting"));
const CashBox = lazy(() => import("./routes/CashBox"));
const Accounts = lazy(() => import("./routes/Accounts"));
const AccountMovements = lazy(() => import("./routes/AccountMovements"));
const MovementCategories = lazy(() => import("./routes/MovementCategories"));
const Sourcing = lazy(() => import("./routes/Sourcing"));
const Decants = lazy(() => import("./routes/Decants"));
const Inventory = lazy(() => import("./routes/Inventory"));
const InventoryLot = lazy(() => import("./routes/InventoryLot"));
const ReturnedSerials = lazy(() => import("./routes/ReturnedSerials"));
const Sales = lazy(() => import("./routes/Sales"));
const SaleNew = lazy(() => import("./routes/SaleNew"));
const QuickSale = lazy(() => import("./routes/QuickSale"));
const SaleDetail = lazy(() => import("./routes/SaleDetail"));
const SalesUndelivered = lazy(() => import("./routes/SalesUndelivered"));
const PurchaseOrders = lazy(() => import("./routes/PurchaseOrders"));
const PurchaseOrderDetail = lazy(() => import("./routes/PurchaseOrderDetail"));
const GoodsReceipt = lazy(() => import("./routes/GoodsReceipt"));
const Receiving = lazy(() => import("./routes/Receiving"));
const Users = lazy(() => import("./routes/Users"));
const Roles = lazy(() => import("./routes/Roles"));

function SessionBoundary() {
  const session = useSession();
  const location = useLocation();

  if (session.isPending) return <PageLoading what="la sesión" />;
  if (session.isError && !session.isUnauthenticated) {
    return (
      <main className="mx-auto max-w-lg p-8">
        <h1 className="font-display text-heading-md">No se pudo cargar la sesión</h1>
        <ErrorNotice
          className="mt-2"
          message="Comprobá la conexión e intentá de nuevo."
          error={session.error}
          onRetry={() => void session.refetch()}
        />
      </main>
    );
  }
  if (!session.data) {
    return (
      <Routes>
        <Route path="/ingresar" element={<Login />} />
        <Route path="*" element={<Navigate to="/ingresar" state={{ from: location }} replace />} />
      </Routes>
    );
  }

  if (session.data.profile.mfaStatus === "pending_enrollment") {
    return (
      <Routes>
        <Route path="/inscribir-mfa" element={<Enroll />} />
        <Route path="*" element={<Navigate to="/inscribir-mfa" replace />} />
      </Routes>
    );
  }
  if (session.data.profile.mfaStatus === "pending_verification") {
    return (
      <Routes>
        <Route path="/verificar-mfa" element={<Verify />} />
        <Route path="*" element={<Navigate to="/verificar-mfa" replace />} />
      </Routes>
    );
  }

  return (
    <AppLayout>
      <Suspense fallback={<PageLoading />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route
            path="/vista-catalogo"
            element={
              <Guard perform="catalog.product:read">
                <CatalogPreview />
              </Guard>
            }
          />
          <Route
            path="/categorias"
            element={
              <Guard perform="catalog.product:read">
                <Categories />
              </Guard>
            }
          />
          <Route
            path="/inventario"
            element={
              <Guard perform="inventory.stock:read">
                <Inventory />
              </Guard>
            }
          />
          <Route
            path="/inventario/devueltos"
            element={
              <Guard perform="inventory.stock:adjust">
                <ReturnedSerials />
              </Guard>
            }
          />
          <Route
            path="/inventario/lotes/:lotId"
            element={
              <Guard perform="inventory.stock:read">
                <InventoryLot />
              </Guard>
            }
          />
          <Route
            path="/fraccionamiento"
            element={
              <Guard perform="inventory.stock:read">
                <Decants />
              </Guard>
            }
          />
          <Route
            path="/ventas"
            element={
              <Guard perform="sales.order:read">
                <Sales />
              </Guard>
            }
          />
          <Route
            path="/ventas/rapida"
            element={
              <Guard
                perform="sales.order:write"
                also={["sales.order:read", "catalog.product:read"]}
              >
                <QuickSale />
              </Guard>
            }
          />
          <Route
            path="/ventas/nueva"
            element={
              <Guard perform="sales.order:write">
                <SaleNew />
              </Guard>
            }
          />
          <Route
            path="/ventas/sin-entrega"
            element={
              <Guard perform="inventory.decant:plan">
                <SalesUndelivered />
              </Guard>
            }
          />
          <Route
            path="/ventas/:id"
            element={
              <Guard perform="sales.order:read">
                <SaleDetail />
              </Guard>
            }
          />
          <Route
            path="/contabilidad"
            element={
              <Guard perform="accounting.journal:read">
                <Accounting />
              </Guard>
            }
          />
          <Route
            path="/caja"
            element={
              <Guard perform="accounting.cashbox:read">
                <CashBox />
              </Guard>
            }
          />
          <Route
            path="/cuentas"
            element={
              <Guard perform="accounting.account:read">
                <Accounts />
              </Guard>
            }
          />
          <Route
            path="/cuentas/movimientos"
            element={
              <Guard perform="accounting.account:read">
                <AccountMovements />
              </Guard>
            }
          />
          <Route
            path="/cuentas/categorias"
            element={
              <Guard perform="accounting.account:write" also={["accounting.account:read"]}>
                <MovementCategories />
              </Guard>
            }
          />
          <Route
            path="/sourcing"
            element={
              <Guard perform="market.sourcing:read">
                <Sourcing />
              </Guard>
            }
          />
          <Route
            path="/compras"
            element={
              <Guard perform="market.purchase_order:read">
                <PurchaseOrders />
              </Guard>
            }
          />
          <Route
            path="/compras/recepciones/:id"
            element={
              <Guard perform="market.purchase_order:read">
                <GoodsReceipt />
              </Guard>
            }
          />
          <Route
            path="/compras/:id"
            element={
              <Guard perform="market.purchase_order:read">
                <PurchaseOrderDetail />
              </Guard>
            }
          />
          <Route
            path="/recepcion"
            element={
              <Guard perform="market.purchase_order:receive">
                <Receiving />
              </Guard>
            }
          />
          <Route
            path="/usuarios"
            element={
              <Guard perform="settings.user:read">
                <Users />
              </Guard>
            }
          />
          <Route
            path="/roles"
            element={
              <Guard perform="settings.user:read">
                <Roles />
              </Guard>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </AppLayout>
  );
}

function Guard({
  perform,
  also = [],
  children,
}: {
  perform: PermissionCode;
  also?: readonly PermissionCode[];
  children: React.ReactNode;
}) {
  const denied = <Navigate to="/" replace />;
  return [perform, ...also].reduceRight<React.ReactNode>(
    (inner, code) => (
      <Can perform={code} fallback={denied}>
        {inner}
      </Can>
    ),
    children,
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<PageLoading />}>
        <SessionBoundary />
      </Suspense>
    </BrowserRouter>
  );
}
