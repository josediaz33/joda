import { lazy, Suspense } from "react";
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Button } from "@joda/ui/primitives/button";
import type { PermissionCode } from "@joda/contracts";
import { Can } from "./Can";
import { useLogout, useSession } from "./session";

const Login = lazy(() => import("./routes/Login"));
const Enroll = lazy(() => import("./routes/Enroll"));
const Verify = lazy(() => import("./routes/Verify"));
const Home = lazy(() => import("./routes/Home"));
const CatalogPreview = lazy(() => import("./routes/CatalogPreview"));
const Categories = lazy(() => import("./routes/Categories"));
const Accounting = lazy(() => import("./routes/Accounting"));
const CashBox = lazy(() => import("./routes/CashBox"));
const Sourcing = lazy(() => import("./routes/Sourcing"));
const Decants = lazy(() => import("./routes/Decants"));
const Inventory = lazy(() => import("./routes/Inventory"));
const InventoryLot = lazy(() => import("./routes/InventoryLot"));
const ReturnedSerials = lazy(() => import("./routes/ReturnedSerials"));
const Sales = lazy(() => import("./routes/Sales"));
const SaleNew = lazy(() => import("./routes/SaleNew"));
const SaleDetail = lazy(() => import("./routes/SaleDetail"));
const SalesUndelivered = lazy(() => import("./routes/SalesUndelivered"));
const PurchaseOrders = lazy(() => import("./routes/PurchaseOrders"));
const PurchaseOrderDetail = lazy(() => import("./routes/PurchaseOrderDetail"));
const GoodsReceipt = lazy(() => import("./routes/GoodsReceipt"));
const Receiving = lazy(() => import("./routes/Receiving"));
const Users = lazy(() => import("./routes/Users"));
const Roles = lazy(() => import("./routes/Roles"));

function Loading() {
  return <main className="p-8 text-text-secondary">Cargando…</main>;
}

function SessionBoundary() {
  const session = useSession();
  const location = useLocation();
  const logout = useLogout();

  if (session.isPending) return <Loading />;
  if (session.isError && !session.isUnauthenticated) {
    return (
      <main className="mx-auto max-w-lg p-8">
        <h1 className="font-display text-heading-md">No se pudo cargar la sesión</h1>
        <p className="mb-4 text-text-secondary">Comprobá la conexión e intentá de nuevo.</p>
        <Button onClick={() => void session.refetch()}>Reintentar</Button>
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
    <div className="min-h-screen bg-surface text-text">
      <header className="border-b border-border-subtle bg-surface-elevated">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <Link to="/" className="font-display text-heading-sm uppercase tracking-tight">
            JODA / Admin
          </Link>
          <nav aria-label="Principal" className="flex flex-wrap items-center gap-5 text-sm">
            <Link to="/">Inicio</Link>
            <Can perform="catalog.product:read">
              <Link to="/vista-catalogo">Catálogo</Link>
              <Link to="/categorias">Categorías</Link>
            </Can>
            <Can perform="inventory.stock:read">
              <Link to="/inventario">Inventario</Link>
              <Link to="/fraccionamiento">Fraccionamiento</Link>
            </Can>
            {/* La inspección de relojes devueltos es de quien puede liberarlos (WP-E08b). */}
            <Can perform="inventory.stock:adjust">
              <Link to="/inventario/devueltos">Devueltos</Link>
            </Can>
            <Can perform="sales.order:read">
              <Link to="/ventas">Ventas</Link>
            </Can>
            {/* El depósito no ve pedidos: llega a las cobradas sin entrega desde acá. */}
            <Can perform="inventory.decant:plan">
              <Link to="/ventas/sin-entrega">Sin entrega</Link>
            </Can>
            <Can perform="accounting.journal:read">
              <Link to="/contabilidad">Contabilidad</Link>
            </Can>
            {/* Caja y arqueo (WP-E10, parte de caja): dueño y encargado. El vendedor no ve caja. */}
            <Can perform="accounting.cashbox:read">
              <Link to="/caja">Caja</Link>
            </Can>
            <Can perform="market.purchase_order:read">
              <Link to="/compras">Compras</Link>
            </Can>
            {/* El depósito recibe sin leer órdenes ni precios (WP-C15). */}
            <Can perform="market.purchase_order:receive">
              <Link to="/recepcion">Recepción</Link>
            </Can>
            <Can perform="market.sourcing:read">
              <Link to="/sourcing">Sourcing</Link>
            </Can>
            {/* Usuarios y roles (WP-C24): los ve quien lee la administración; cambiarlos es del dueño. */}
            <Can perform="settings.user:read">
              <Link to="/usuarios">Usuarios</Link>
              <Link to="/roles">Roles</Link>
            </Can>
          </nav>
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden text-text-secondary sm:inline">
              {session.data.profile.fullName}
            </span>
            {logout.isError && (
              <span role="alert" className="text-error">
                No se pudo cerrar la sesión.
              </span>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={logout.isPending}
              onClick={() => logout.mutate()}
            >
              Salir
            </Button>
          </div>
        </div>
      </header>
      <Suspense fallback={<Loading />}>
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
    </div>
  );
}

function Guard({ perform, children }: { perform: PermissionCode; children: React.ReactNode }) {
  return (
    <Can perform={perform} fallback={<Navigate to="/" replace />}>
      {children}
    </Can>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<Loading />}>
        <SessionBoundary />
      </Suspense>
    </BrowserRouter>
  );
}
